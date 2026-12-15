import * as THREE from 'three';
import { CONFIG } from '../../core/config';
import type { StageDefinition, VehicleDefinition } from '../../rocket/definitions';
import { ribbedMetalTexture, rocketSkinTexture } from '../proceduralTextures';

export interface StageVisual {
  index: number;
  def: StageDefinition;
  /** Origin at the stage's nozzle exit plane; +Y along the vehicle axis. */
  group: THREE.Group;
  /** Nozzle exit centres in group space. */
  nozzles: THREE.Vector3[];
  nozzleMaterial: THREE.MeshStandardMaterial;
}

interface SharedMaterials {
  skins: THREE.MeshStandardMaterial[];
  band: THREE.MeshStandardMaterial;
  silver: THREE.MeshStandardMaterial;
  fairing: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
}

function makeMaterials(): SharedMaterials {
  const t1 = rocketSkinTexture('SELENE', true);
  const t2 = rocketSkinTexture('LUNAR', false);
  const t3 = rocketSkinTexture('BEYOND', false);
  const rib = ribbedMetalTexture();
  rib.repeat.set(4, 1);
  const mk = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.1 });
  return {
    skins: [mk(t1), mk(t2), mk(t3)],
    band: new THREE.MeshStandardMaterial({ map: rib, roughness: 0.6, metalness: 0.6 }),
    silver: new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.35, metalness: 0.85 }),
    fairing: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.45, metalness: 0.05 }),
    textures: [t1, t2, t3, rib],
  };
}

function bellGeometry(exitR: number, length: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const throat = exitR * 0.32;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    // Bell contour: rapid expansion near the throat, flattening toward the exit.
    const r = throat + (exitR - throat) * Math.pow(1 - t, 1.8);
    pts.push(new THREE.Vector2(r, t * length));
  }
  pts.push(new THREE.Vector2(throat * 1.4, length * 1.08));
  pts.push(new THREE.Vector2(throat * 1.4, length * 1.25));
  return new THREE.LatheGeometry(pts, 20);
}

function nozzleLayout(def: StageDefinition): THREE.Vector3[] {
  const n = def.engine.count;
  if (n === 1) return [new THREE.Vector3(0, 0, 0)];
  const out = [new THREE.Vector3(0, 0, 0)];
  const ring = def.diameter / 2 - def.engine.nozzleRadius - 0.15;
  for (let i = 0; i < n - 1; i++) {
    const a = (i / (n - 1)) * Math.PI * 2 + Math.PI / 4;
    out.push(new THREE.Vector3(Math.cos(a) * ring, 0, Math.sin(a) * ring));
  }
  return out;
}

function shadowed<T extends THREE.Object3D>(o: T, shadows: boolean): T {
  o.traverse((c) => {
    c.castShadow = shadows;
    c.receiveShadow = shadows;
  });
  return o;
}

/** Procedural vehicle stack assembled from the vehicle definition. */
export class RocketModel {
  /** Origin = nozzle exit plane of the active (lowest remaining) stage. */
  readonly group = new THREE.Group();
  stages: StageVisual[] = [];
  readonly payload = new THREE.Group();
  private readonly mats = makeMaterials();
  private readonly ownedStageMaterials: THREE.Material[] = [];

  constructor(
    readonly def: VehicleDefinition,
    remainingStages: number[],
    private readonly shadows: boolean,
  ) {
    for (const i of remainingStages) {
      const sd = def.stages[i];
      if (sd) this.stages.push(this.buildStage(i, sd));
    }
    this.buildPayload();
    this.stages.forEach((s) => this.group.add(s.group));
    this.group.add(this.payload);
    this.layout();
  }

  /** Builds a standalone visual for a stage (used for debris restored from a save). */
  buildStage(index: number, sd: StageDefinition): StageVisual {
    const g = new THREE.Group();
    const r = sd.diameter / 2;
    const L = sd.engine.nozzleLength;
    const skin = this.mats.skins[index % this.mats.skins.length]!;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, sd.length, 32, 1, true), skin);
    body.position.y = L + sd.length / 2;
    g.add(body);
    // Top band (interstage / adapter).
    const bandH = index === 0 ? 4.5 : 1.2;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.004, r * 1.004, bandH, 32, 1, true), this.mats.band);
    band.position.y = L + sd.length - bandH / 2;
    g.add(band);
    // Engine bay skirt.
    const skirtH = Math.min(2.6, sd.length * 0.15);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.07, skirtH, 32, 1, true), this.mats.band);
    skirt.position.y = L + skirtH / 2;
    g.add(skirt);
    // Bottom heat shield plate.
    const plate = new THREE.Mesh(new THREE.CircleGeometry(r * 1.07, 32), this.mats.band);
    plate.rotation.x = Math.PI / 2;
    plate.position.y = L;
    g.add(plate);

    const nozzleMaterial = new THREE.MeshStandardMaterial({
      color: 0x3a3532,
      roughness: 0.45,
      metalness: 0.8,
      emissive: new THREE.Color(1, 0.35, 0.1),
      emissiveIntensity: 0,
      side: THREE.DoubleSide,
    });
    this.ownedStageMaterials.push(nozzleMaterial);
    const bell = bellGeometry(sd.engine.nozzleRadius, L);
    const nozzles = nozzleLayout(sd);
    for (const n of nozzles) {
      const m = new THREE.Mesh(bell, nozzleMaterial);
      m.position.copy(n);
      g.add(m);
    }
    shadowed(g, this.shadows);
    return { index, def: sd, group: g, nozzles, nozzleMaterial };
  }

  private buildPayload(): void {
    const p = this.def.payload;
    const r = p.diameter / 2;
    const smH = p.length * 0.3;
    const sm = new THREE.Mesh(new THREE.CylinderGeometry(r, r, smH, 32, 1, true), this.mats.silver);
    sm.position.y = smH / 2;
    this.payload.add(sm);
    const fairH = p.length - smH;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      // Tangent ogive.
      const rr = r * Math.sqrt(Math.max(0, 1 - t * t)) * (1 - 0.04 * t);
      pts.push(new THREE.Vector2(Math.max(rr, 0.05), smH + t * fairH));
    }
    const fairing = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), this.mats.fairing);
    this.payload.add(fairing);
    shadowed(this.payload, this.shadows);
  }

  /** Recomputes stage offsets so that the group origin is the active stage's nozzle exit. */
  private layout(): void {
    let bodyBottom = 0;
    this.stages.forEach((s, i) => {
      const L = s.def.engine.nozzleLength;
      if (i === 0) {
        s.group.position.set(0, 0, 0);
        bodyBottom = L;
      } else {
        s.group.position.set(0, bodyBottom - L, 0);
      }
      bodyBottom += s.def.length;
    });
    this.payload.position.set(0, bodyBottom, 0);
  }

  /** Total stack length from the active nozzle exit to the nose. */
  length(): number {
    return this.payload.position.y + this.def.payload.length;
  }

  /** Distance from origin to the crew cabin (inside the payload section). */
  cabinHeight(): number {
    return this.payload.position.y + this.def.payload.length * 0.45;
  }

  /** Detaches the active stage; returns it with its own origin at its nozzle exit. */
  detachBottom(): StageVisual | undefined {
    const s = this.stages.shift();
    if (!s) return undefined;
    this.group.remove(s.group);
    s.group.position.set(0, 0, 0);
    s.group.rotation.set(0, 0, 0);
    this.layout();
    return s;
  }

  /** Nozzle glow from engine temperature. */
  setNozzleTemperature(stage: StageVisual, tempC: number): void {
    const amb = CONFIG.engine.ambientTempC;
    const t = Math.max(0, (tempC - amb - 350) / 700);
    stage.nozzleMaterial.emissiveIntensity = t * t * 2.5;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.mats.skins.forEach((m) => m.dispose());
    [this.mats.band, this.mats.silver, this.mats.fairing].forEach((m) => m.dispose());
    this.mats.textures.forEach((t) => t.dispose());
    this.ownedStageMaterials.forEach((m) => m.dispose());
  }
}
