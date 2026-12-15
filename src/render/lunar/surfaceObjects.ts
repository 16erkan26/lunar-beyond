import * as THREE from 'three';
import type { Terrain } from '../../lunar/terrain';
import type { EquipmentKind, Footprint, PlacedEquipment, SamplePoint } from '../../surface/surfaceSim';
import { localY } from './terrainChunks';

/** Arc (x east, z north, h) → render position relative to the floating origin. */
export function arcToLocal(out: THREE.Vector3, x: number, h: number, z: number, origin: { x: number; y: number; z: number }): THREE.Vector3 {
  return out.set(x - origin.x, localY(h, x, z, origin), -(z - origin.z));
}

function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    // Angular, faceted boulder: a few planar cuts plus noise.
    const n =
      1 +
      0.18 * Math.sin(x * 3.1 + y * 1.7) * Math.cos(z * 2.3) +
      0.1 * Math.sin(x * 7.3 - z * 5.1 + y * 4.0) -
      0.15 * Math.max(0, y * 0.8 + x * 0.4 - 0.6);
    p.setXYZ(i, x * n, y * n, z * n);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Boulders as one InstancedMesh. Rebuilt around the camera when it moves far enough;
 * the instance count is capped by the graphics profile.
 */
export class RockField {
  readonly mesh: THREE.InstancedMesh;
  private centre = { x: Infinity, z: Infinity };
  private rocks: { x: number; z: number; r: number; v: number; h: number }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly e = new THREE.Euler();

  constructor(
    private readonly terrain: Terrain,
    private readonly cap: number,
    shadows: boolean,
    /** View-distance multiplier for the far (large boulder) ring. */
    private readonly viewScale = 1,
  ) {
    const mat = new THREE.MeshLambertMaterial({ color: 0x8a8580 });
    this.mesh = new THREE.InstancedMesh(rockGeometry(), mat, cap);
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = shadows;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  }

  update(cam: { x: number; z: number; y: number }, origin: { x: number; y: number; z: number }, agl: number): void {
    if (agl > 1500) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    if (Math.hypot(cam.x - this.centre.x, cam.z - this.centre.z) > 25) this.refill(cam);
    for (let i = 0; i < this.rocks.length; i++) {
      const r = this.rocks[i]!;
      arcToLocal(this.p, r.x, r.h, r.z, origin);
      this.e.set(r.v * 2.1, r.v * 12.5, r.v * 1.3);
      this.q.setFromEuler(this.e);
      this.s.set(r.r * (0.9 + 0.3 * r.v), r.r * 0.78, r.r * (1.1 - 0.25 * r.v));
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = this.rocks.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private refill(cam: { x: number; z: number }): void {
    this.centre = { x: cam.x, z: cam.z };
    const near = 70;
    const far = 420 * this.viewScale;
    const small = this.terrain.rocksIn(cam.x - near, cam.z - near, cam.x + near, cam.z + near).filter((r) => r.r < 0.5);
    const big = this.terrain.rocksIn(cam.x - far, cam.z - far, cam.x + far, cam.z + far, 0.5);
    const all = big.concat(small);
    all.sort((a, b) => Math.hypot(a.x - cam.x, a.z - cam.z) / a.r - Math.hypot(b.x - cam.x, b.z - cam.z) / b.r);
    const n = Math.min(all.length, this.cap);
    const col = this.mesh.instanceColor!;
    this.rocks = [];
    for (let i = 0; i < n; i++) {
      const r = all[i]!;
      this.rocks.push({ ...r, h: this.terrain.height(r.x, r.z) - r.r * 0.12 });
      const g = 0.7 + 0.45 * r.v;
      col.setXYZ(i, g, g * 0.98, g * 0.95);
    }
    col.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Boot prints: dark, slightly sunken ovals, one instance per print (capped by the sim). */
export class FootprintDecals {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3(0.14, 1, 0.3);
  private readonly p = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly cap: number) {
    const g = new THREE.CircleGeometry(1, 14);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({
      color: 0x55524e,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  update(prints: Footprint[], terrain: Terrain, origin: { x: number; y: number; z: number }): void {
    const n = Math.min(prints.length, this.cap);
    const start = prints.length - n;
    for (let i = 0; i < n; i++) {
      const f = prints[start + i]!;
      const h = terrain.height(f.x, f.z, true) + 0.015;
      arcToLocal(this.p, f.x, h, f.z, origin);
      // Yaw 0 = north (render −z); the sim already offsets left/right feet.
      this.q.setFromAxisAngle(this.up, -f.yaw);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const SAMPLE_COLORS = { rock: 0xffb347, regolith: 0xd9d2c5, ice: 0x7fd8ff } as const;

/** Discovered, uncollected sample points: a pulsing ring and a thin beacon. */
export class SampleMarkers {
  readonly group = new THREE.Group();
  private readonly items = new Map<number, THREE.Group>();
  private time = 0;
  private readonly ringGeo = new THREE.RingGeometry(0.55, 0.7, 32);
  private readonly beamGeo = new THREE.CylinderGeometry(0.03, 0.03, 3, 6);

  update(dt: number, samples: SamplePoint[], terrain: Terrain, origin: { x: number; y: number; z: number }): void {
    this.time += dt;
    for (const s of samples) {
      const show = s.discovered && !s.collected;
      let g = this.items.get(s.id);
      if (!show) {
        if (g) {
          this.group.remove(g);
          g.children.forEach((c) => ((c as THREE.Mesh).material as THREE.Material).dispose());
          this.items.delete(s.id);
        }
        continue;
      }
      if (!g) {
        g = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: SAMPLE_COLORS[s.kind], transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(this.ringGeo, mat);
        ring.rotation.x = -Math.PI / 2;
        const beam = new THREE.Mesh(this.beamGeo, mat.clone());
        beam.position.y = 1.5;
        (beam.material as THREE.MeshBasicMaterial).opacity = 0.35;
        g.add(ring, beam);
        this.items.set(s.id, g);
        this.group.add(g);
      }
      arcToLocal(g.position, s.x, terrain.height(s.x, s.z, true) + 0.05, s.z, origin);
      const k = 1 + 0.15 * Math.sin(this.time * 3 + s.id);
      g.children[0]!.scale.set(k, k, k);
    }
  }

  dispose(): void {
    for (const g of this.items.values()) g.children.forEach((c) => ((c as THREE.Mesh).material as THREE.Material).dispose());
    this.ringGeo.dispose();
    this.beamGeo.dispose();
  }
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, shadows: boolean): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadows;
  m.receiveShadow = shadows;
  return m;
}

/** Flag, seismometer and laser retroreflector models. */
export function buildEquipment(kind: EquipmentKind, shadows: boolean): THREE.Group {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, metalness: 0.7, roughness: 0.35 });
  if (kind === 'flag') {
    const pole = mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.3, 8), metal, shadows);
    pole.position.y = 1.15;
    const bar = mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6), metal, shadows);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0.5, 2.25, 0);
    // A procedural, wrinkled cloth held out by the horizontal bar (there is no wind).
    const cloth = new THREE.PlaneGeometry(1.0, 0.62, 10, 4);
    const p = cloth.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.03 * Math.sin(p.getX(i) * 11) * (p.getY(i) + 0.31));
    cloth.computeVertexNormals();
    const tex = flagTexture();
    const flag = mesh(cloth, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }), shadows);
    flag.position.set(0.5, 1.94, 0);
    g.add(pole, bar, flag);
  } else if (kind === 'seismometer') {
    const foil = new THREE.MeshStandardMaterial({ color: 0xd8b25a, metalness: 0.9, roughness: 0.3 });
    const body = mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.4, 6), foil, shadows);
    body.position.y = 0.2;
    const skirt = mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.02, 6), new THREE.MeshStandardMaterial({ color: 0xe8e2d0, metalness: 0.5, roughness: 0.4 }), shadows);
    skirt.position.y = 0.01;
    const cable = mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.8, 5), new THREE.MeshLambertMaterial({ color: 0x222222 }), shadows);
    cable.rotation.z = Math.PI / 2;
    cable.position.set(1.0, 0.03, 0);
    g.add(body, skirt, cable);
  } else {
    const frame = mesh(new THREE.BoxGeometry(0.62, 0.05, 0.5), metal, shadows);
    frame.position.y = 0.55;
    frame.rotation.x = -0.45;
    const cubes = new THREE.MeshStandardMaterial({ color: 0x222833, metalness: 1, roughness: 0.05 });
    const array = mesh(new THREE.BoxGeometry(0.56, 0.02, 0.44), cubes, false);
    array.position.set(0, 0.035, 0);
    frame.add(array);
    const leg = new THREE.CylinderGeometry(0.02, 0.02, 0.6, 5);
    for (const [x, z] of [
      [-0.25, 0.18],
      [0.25, 0.18],
      [0, -0.2],
    ] as const) {
      const l = mesh(leg, metal, shadows);
      l.position.set(x, 0.3, z);
      g.add(l);
    }
    g.add(frame);
  }
  return g;
}

let flagTex: THREE.CanvasTexture | null = null;
function flagTexture(): THREE.CanvasTexture {
  if (flagTex) return flagTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 80;
  const x = c.getContext('2d')!;
  // Mission flag (generic design, no national symbol): deep blue, crescent and orbit line.
  x.fillStyle = '#123a7a';
  x.fillRect(0, 0, 128, 80);
  x.fillStyle = '#f4f4f4';
  x.beginPath();
  x.arc(48, 40, 22, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#123a7a';
  x.beginPath();
  x.arc(56, 36, 20, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = '#f2c14e';
  x.lineWidth = 3;
  x.beginPath();
  x.ellipse(64, 40, 52, 14, -0.25, 0, Math.PI * 2);
  x.stroke();
  flagTex = new THREE.CanvasTexture(c);
  flagTex.colorSpace = THREE.SRGBColorSpace;
  return flagTex;
}

/** Deployed equipment models (keyed by deployment order). */
export class EquipmentModels {
  readonly group = new THREE.Group();
  private readonly items: THREE.Group[] = [];

  constructor(private readonly shadows: boolean) {}

  update(placed: PlacedEquipment[], terrain: Terrain, origin: { x: number; y: number; z: number }, time: number): void {
    while (this.items.length < placed.length) {
      const e = placed[this.items.length]!;
      const g = buildEquipment(e.kind, this.shadows);
      this.items.push(g);
      this.group.add(g);
    }
    placed.forEach((e, i) => {
      const g = this.items[i]!;
      arcToLocal(g.position, e.x, terrain.height(e.x, e.z, false), e.z, origin);
      g.rotation.y = -e.yaw;
      // Seismometer status light blinks once data flows.
      if (e.kind === 'seismometer' && e.reported) g.children[0]!.scale.y = 1 + 0.02 * Math.sin(time * 20);
    });
  }

  dispose(): void {
    for (const g of this.items) {
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
  }
}
