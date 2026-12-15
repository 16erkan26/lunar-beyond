import * as THREE from 'three';

/** Procedural radial texture (canvas, generated at runtime — no image files). */
function radialTexture(size: number, stops: [number, string][]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ringTexture(size: number): THREE.CanvasTexture {
  return radialTexture(size, [
    [0, 'rgba(0,0,0,0)'],
    [0.72, 'rgba(0,0,0,0)'],
    [0.84, 'rgba(255,255,255,0.55)'],
    [0.9, 'rgba(255,255,255,0.15)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
}

export interface Occluder {
  centre: THREE.Vector3;
  radius: number;
}

/**
 * Fraction (0..1) of the Sun visible from `eye`: an analytic test of the view ray toward
 * the Sun against spherical bodies, softened over the solar disc / atmosphere width.
 * Works in any consistent unit.
 */
export function sunVisibility(eye: THREE.Vector3, sunDir: THREE.Vector3, bodies: Occluder[], soft = 0.004): number {
  let vis = 1;
  for (const b of bodies) {
    const ox = b.centre.x - eye.x;
    const oy = b.centre.y - eye.y;
    const oz = b.centre.z - eye.z;
    const along = ox * sunDir.x + oy * sunDir.y + oz * sunDir.z;
    if (along <= 0) continue; // body behind the eye relative to the Sun
    const d2 = ox * ox + oy * oy + oz * oz - along * along;
    const miss = Math.sqrt(Math.max(0, d2)) - b.radius;
    const w = Math.max(b.radius * 0.02, along * soft);
    vis = Math.min(vis, Math.min(1, Math.max(0, miss / w + 0.5)));
  }
  return vis;
}

/**
 * Controlled Sun glow: an additive sprite of fixed angular size placed far along the Sun
 * direction in the far layer. It is dimmed by `visibility` (Earth/Moon occlusion) so it
 * never shines through planets.
 */
export class SunGlow {
  readonly sprite: THREE.Sprite;
  private readonly core: THREE.Sprite;
  readonly group = new THREE.Group();

  constructor() {
    const halo = radialTexture(256, [
      [0, 'rgba(255,250,235,1)'],
      [0.06, 'rgba(255,240,210,0.9)'],
      [0.2, 'rgba(255,210,150,0.22)'],
      [0.5, 'rgba(255,180,120,0.05)'],
      [1, 'rgba(0,0,0,0)'],
    ]);
    const disc = radialTexture(64, [
      [0, 'rgba(255,255,250,1)'],
      [0.7, 'rgba(255,252,240,1)'],
      [1, 'rgba(255,240,220,0)'],
    ]);
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    this.core = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: disc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    this.group.add(this.sprite, this.core);
    this.group.renderOrder = 5;
  }

  /** @param distance distance from the camera at which the sprites are placed (scene units). */
  update(cam: THREE.Vector3, sunDir: THREE.Vector3, distance: number, visibility: number, skyBrightness: number): void {
    this.group.position.copy(cam).addScaledVector(sunDir, distance);
    // Angular sizes: disc ~0.53°, halo ~14° (less inside a bright sky, where it reads as haze).
    this.core.scale.setScalar(distance * 0.0093 * 1.4);
    this.sprite.scale.setScalar(distance * (0.25 - 0.08 * skyBrightness));
    (this.sprite.material as THREE.SpriteMaterial).opacity = visibility * (0.85 - 0.35 * skyBrightness);
    (this.core.material as THREE.SpriteMaterial).opacity = visibility;
    this.group.visible = visibility > 0.002;
  }

  dispose(): void {
    for (const s of [this.sprite, this.core]) {
      s.material.map?.dispose();
      s.material.dispose();
    }
  }
}

/**
 * Simple screen-space lens flare (high profile): ghosts along the line from the Sun's
 * screen position through the centre. Rendered last with an orthographic camera.
 * Exterior views only — a lens artefact makes no sense through a cabin window.
 */
export class LensFlare {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly ghosts: { s: THREE.Sprite; t: number; size: number; base: number }[] = [];
  private readonly ndc = new THREE.Vector3();

  constructor() {
    const soft = radialTexture(128, [
      [0, 'rgba(255,255,255,0.8)'],
      [0.5, 'rgba(255,255,255,0.25)'],
      [1, 'rgba(0,0,0,0)'],
    ]);
    const ring = ringTexture(128);
    const defs: [number, number, number, THREE.Texture, number][] = [
      // t along sun→centre line, size (ndc), opacity, texture, hue (rgb hex)
      [0.35, 0.05, 0.25, soft, 0xffd9a0],
      [0.62, 0.11, 0.16, soft, 0x9fd0ff],
      [0.95, 0.03, 0.3, soft, 0xc0ffd0],
      [1.25, 0.2, 0.12, ring, 0xffe0c0],
      [1.6, 0.08, 0.18, soft, 0xa0b0ff],
      [1.95, 0.14, 0.1, ring, 0xffc0a0],
    ];
    for (const [t, size, base, tex, hue] of defs) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, color: hue, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true }),
      );
      this.scene.add(s);
      this.ghosts.push({ s, t, size, base });
    }
  }

  /** Returns false when nothing needs to be drawn. */
  update(sunWorld: THREE.Vector3, camera: THREE.Camera, aspect: number, visibility: number): boolean {
    this.ndc.copy(sunWorld).project(camera);
    const inFront = this.ndc.z < 1 && this.ndc.z > -1;
    const edge = Math.max(Math.abs(this.ndc.x), Math.abs(this.ndc.y));
    const fade = inFront ? visibility * Math.max(0, 1 - Math.max(0, edge - 0.8) / 0.4) : 0;
    this.camera.left = -aspect;
    this.camera.right = aspect;
    this.camera.updateProjectionMatrix();
    if (fade <= 0.01) return false;
    const sx = this.ndc.x * aspect;
    const sy = this.ndc.y;
    for (const g of this.ghosts) {
      g.s.position.set(sx * (1 - g.t), sy * (1 - g.t), 0);
      g.s.scale.setScalar(g.size * 2);
      g.s.material.opacity = g.base * fade;
    }
    return true;
  }

  dispose(): void {
    for (const g of this.ghosts) {
      g.s.material.map?.dispose();
      g.s.material.dispose();
    }
  }
}
