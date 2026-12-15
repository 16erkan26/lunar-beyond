import * as THREE from 'three';
import type { Terrain } from '../../lunar/terrain';
import type { BaseModule } from '../../surface/baseSim';
import { MODULES, type ModuleKind } from '../../surface/modules';
import { arcToLocal } from './surfaceObjects';

/**
 * Procedural models of the 11 base modules, construction visuals, connecting tubes/cables
 * and the placement ghost (green = valid, red = invalid).
 */
interface Mats {
  shell: THREE.Material;
  regolith: THREE.Material;
  metal: THREE.Material;
  dark: THREE.Material;
  panel: THREE.Material;
  glass: THREE.Material;
  foil: THREE.Material;
}

function makeMats(): Mats {
  return {
    shell: new THREE.MeshStandardMaterial({ color: 0xe6e4de, metalness: 0.15, roughness: 0.6 }),
    regolith: new THREE.MeshLambertMaterial({ color: 0x8f8a82 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xa8acb2, metalness: 0.7, roughness: 0.35 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.4, roughness: 0.5 }),
    panel: new THREE.MeshStandardMaterial({ color: 0x1b2a55, metalness: 0.6, roughness: 0.25, emissive: 0x02040a }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fc4e8, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.45 }),
    foil: new THREE.MeshStandardMaterial({ color: 0xc99a35, metalness: 0.85, roughness: 0.3 }),
  };
}

type Part = [THREE.BufferGeometry, keyof Mats, [number, number, number], [number, number, number]?];

/** Geometry recipe per module: list of (geometry, material, position, rotation). */
function recipe(kind: ModuleKind): Part[] {
  const cyl = (rt: number, rb: number, h: number, s = 20) => new THREE.CylinderGeometry(rt, rb, h, s);
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
  const half = (r: number) => new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  switch (kind) {
    case 'habitat':
      // Inflatable habitat with regolith shielding berm.
      return [
        [cyl(3.0, 3.2, 0.6), 'regolith', [0, 0.3, 0]],
        [cyl(2.7, 2.7, 1.6, 28), 'shell', [0, 1.4, 0]],
        [half(2.7), 'shell', [0, 2.2, 0]],
        [box(1.2, 1.6, 1.4), 'metal', [3.0, 1.0, 0]],
        [box(0.1, 0.4, 0.9), 'glass', [2.72, 1.7, 0]],
      ];
    case 'powerGen':
      // Compact fission power unit with radiator fins.
      return [
        [cyl(0.9, 1.1, 2.2, 12), 'metal', [0, 1.1, 0]],
        [box(0.05, 1.8, 3.2), 'shell', [0, 1.4, 0]],
        [box(3.2, 1.8, 0.05), 'shell', [0, 1.4, 0]],
        [cyl(0.5, 0.5, 0.4, 12), 'dark', [0, 2.4, 0]],
      ];
    case 'solar':
      return [
        [cyl(0.08, 0.08, 1.8, 6), 'metal', [0, 0.9, 0]],
        [box(4.4, 0.06, 2.2), 'panel', [0, 1.9, 0], [0.55, 0, 0]],
        [box(4.5, 0.03, 2.3), 'metal', [0, 1.87, 0], [0.55, 0, 0]],
      ];
    case 'battery':
      return [
        [box(2.0, 1.2, 1.4), 'dark', [0, 0.6, 0]],
        [box(2.1, 0.1, 1.5), 'metal', [0, 1.25, 0]],
      ];
    case 'lifeSupport':
      return [
        [box(2.6, 1.8, 2.0), 'shell', [0, 0.9, 0]],
        [cyl(0.45, 0.45, 2.0, 12), 'metal', [-0.6, 1.0, 1.2], [Math.PI / 2, 0, 0]],
        [cyl(0.45, 0.45, 2.0, 12), 'metal', [0.6, 1.0, 1.2], [Math.PI / 2, 0, 0]],
        [box(0.6, 0.6, 0.6), 'dark', [0, 2.1, 0]],
      ];
    case 'oxygen':
      // Regolith/ice electrolysis plant: hopper, reactor, O₂ sphere.
      return [
        [cyl(0.6, 0.2, 1.0, 10), 'metal', [-0.8, 1.6, 0]],
        [cyl(0.55, 0.55, 1.4, 14), 'foil', [0, 0.7, 0]],
        [new THREE.SphereGeometry(0.6, 16, 12), 'shell', [0.9, 0.6, 0]],
      ];
    case 'waterTank':
      return [
        [cyl(1.3, 1.3, 2.0, 20), 'shell', [0, 1.1, 0]],
        [half(1.3), 'shell', [0, 2.1, 0]],
        [cyl(1.35, 1.35, 0.15, 20), 'metal', [0, 0.1, 0]],
      ];
    case 'lab':
      return [
        [cyl(2.2, 2.4, 0.5), 'regolith', [0, 0.25, 0]],
        [cyl(2.0, 2.0, 2.2, 24), 'shell', [0, 1.6, 0], [0, 0, 0]],
        [box(1.0, 0.3, 4.6), 'metal', [0, 2.8, 0]],
        [box(0.1, 0.6, 1.6), 'glass', [2.0, 1.8, 0]],
      ];
    case 'antenna':
      return [
        [cyl(0.12, 0.18, 5.0, 8), 'metal', [0, 2.5, 0]],
        [new THREE.SphereGeometry(1.4, 20, 8, 0, Math.PI * 2, 0, Math.PI / 3.2), 'shell', [0, 5.4, 0.3], [-2.2, 0, 0]],
        [cyl(0.03, 0.03, 1.2, 5), 'metal', [0, 5.0, 0.9], [-0.6, 0, 0]],
        [box(1.0, 0.4, 1.0), 'dark', [0, 0.2, 0]],
      ];
    case 'storage':
      return [
        [box(3.0, 1.8, 2.4), 'metal', [0, 0.9, 0]],
        [box(3.1, 0.12, 2.5), 'dark', [0, 1.85, 0]],
        [box(0.9, 1.2, 0.06), 'dark', [0, 0.7, 1.23]],
      ];
    case 'dome':
      return [
        [cyl(2.3, 2.4, 0.4, 24), 'metal', [0, 0.2, 0]],
        [half(2.2), 'glass', [0, 0.4, 0]],
      ];
  }
}

function buildGroup(kind: ModuleKind, mats: Mats, shadows: boolean, geos: THREE.BufferGeometry[]): THREE.Group {
  const g = new THREE.Group();
  for (const [geo, m, p, r] of recipe(kind)) {
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, mats[m]);
    mesh.position.set(...p);
    if (r) mesh.rotation.set(...r);
    mesh.castShadow = shadows && m !== 'glass';
    mesh.receiveShadow = shadows;
    g.add(mesh);
  }
  return g;
}

interface ModuleVisual {
  id: number;
  kind: ModuleKind;
  root: THREE.Group;
  model: THREE.Group;
  scaffold: THREE.LineSegments;
  light: THREE.Mesh;
  tube: THREE.Mesh | null;
  tubeKey: string;
}

const STATE_COLORS = {
  active: 0x3cff7a,
  building: 0x4aa8ff,
  unpowered: 0xffa53c,
  blocked: 0xff4a3c,
  idle: 0x8a8a8a,
} as const;

export class BaseModels {
  readonly group = new THREE.Group();
  readonly ghost = new THREE.Group();
  private readonly mats = makeMats();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly visuals = new Map<number, ModuleVisual>();
  private readonly ghostMat = new THREE.MeshBasicMaterial({ color: 0x3cff7a, transparent: true, opacity: 0.4, depthWrite: false });
  private readonly ghostRing: THREE.Mesh;
  private ghostKind: ModuleKind | null = null;
  private ghostModel: THREE.Group | null = null;
  private readonly lightGeo = new THREE.SphereGeometry(0.12, 8, 6);
  private readonly tubeMat = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, metalness: 0.3, roughness: 0.6 });
  private readonly cableMat = new THREE.MeshLambertMaterial({ color: 0x1f1f22 });

  constructor(private readonly shadows: boolean) {
    const ring = new THREE.RingGeometry(0.96, 1, 48);
    ring.rotateX(-Math.PI / 2);
    this.geos.push(ring);
    this.ghostRing = new THREE.Mesh(ring, this.ghostMat);
    this.ghost.add(this.ghostRing);
    this.ghost.visible = false;
  }

  update(
    modules: BaseModule[],
    terrain: Terrain,
    origin: { x: number; y: number; z: number },
    ship: { x: number; z: number },
    time: number,
  ): void {
    const live = new Set<number>();
    for (const m of modules) {
      live.add(m.id);
      let v = this.visuals.get(m.id);
      if (!v) v = this.create(m);
      const h = terrain.height(m.x, m.z);
      arcToLocal(v.root.position, m.x, h, m.z, origin);
      v.root.rotation.y = -m.yaw;
      const building = m.state === 'building';
      const p = building ? Math.max(0.03, m.progress) : 1;
      v.model.scale.set(1, p, 1);
      v.scaffold.visible = building;
      (v.light.material as THREE.MeshBasicMaterial).color.setHex(STATE_COLORS[m.state]);
      v.light.visible = !building || Math.sin(time * 6) > 0;
      // Tube (habitable modules) or cable to the linked structure.
      const target = m.link === -1 ? ship : modules.find((o) => o.id === m.link);
      const key = target ? `${target.x.toFixed(1)}:${target.z.toFixed(1)}` : '';
      if (target && key !== v.tubeKey) {
        if (v.tube) {
          this.group.remove(v.tube);
          v.tube.geometry.dispose();
        }
        v.tube = this.buildLink(m, target, terrain);
        v.tubeKey = key;
        this.group.add(v.tube);
      }
      if (v.tube) {
        arcToLocal(v.tube.position, m.x, v.tube.userData.baseY as number, m.z, origin);
      }
    }
    for (const [id, v] of this.visuals) {
      if (live.has(id)) continue;
      this.group.remove(v.root);
      if (v.tube) {
        this.group.remove(v.tube);
        v.tube.geometry.dispose();
      }
      this.visuals.delete(id);
    }
  }

  private create(m: BaseModule): ModuleVisual {
    const root = new THREE.Group();
    const model = buildGroup(m.kind, this.mats, this.shadows, this.geos);
    root.add(model);
    const d = MODULES[m.kind];
    const cage = new THREE.EdgesGeometry(new THREE.CylinderGeometry(d.radius, d.radius, d.height, 8, 3, true));
    this.geos.push(cage);
    const scaffold = new THREE.LineSegments(cage, new THREE.LineBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.6 }));
    scaffold.position.y = d.height / 2;
    root.add(scaffold);
    const light = new THREE.Mesh(this.lightGeo, new THREE.MeshBasicMaterial({ color: 0x3cff7a }));
    light.position.set(d.radius * 0.7, d.height + 0.2, 0);
    root.add(light);
    this.group.add(root);
    const v: ModuleVisual = { id: m.id, kind: m.kind, root, model, scaffold, light, tube: null, tubeKey: '' };
    this.visuals.set(m.id, v);
    return v;
  }

  /** Tube (pressurised modules) or power cable lying on the ground between two footprints. */
  private buildLink(m: BaseModule, target: { x: number; z: number }, terrain: Terrain): THREE.Mesh {
    const pressurised = m.kind === 'habitat' || m.kind === 'lab' || m.kind === 'dome';
    const r = pressurised ? 0.45 : 0.05;
    const pts: THREE.Vector3[] = [];
    const n = 16;
    const baseH = terrain.height(m.x, m.z);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = m.x + (target.x - m.x) * t;
      const z = m.z + (target.z - m.z) * t;
      const h = terrain.height(x, z) - baseH + r + 0.05;
      // Local coordinates relative to the module (render z = −north).
      pts.push(new THREE.Vector3(x - m.x, h, -(z - m.z)));
    }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, r, pressurised ? 10 : 5, false);
    const mesh = new THREE.Mesh(geo, pressurised ? this.tubeMat : this.cableMat);
    mesh.castShadow = this.shadows && pressurised;
    mesh.receiveShadow = this.shadows;
    mesh.userData.baseY = baseH;
    return mesh;
  }

  /** Placement preview. `x, z` arc coordinates; hidden when `kind` is null. */
  setGhost(kind: ModuleKind | null, x: number, z: number, yaw: number, valid: boolean, terrain: Terrain, origin: { x: number; y: number; z: number }): void {
    if (!kind) {
      this.ghost.visible = false;
      return;
    }
    if (kind !== this.ghostKind) {
      if (this.ghostModel) this.ghost.remove(this.ghostModel);
      this.ghostModel = buildGroup(kind, this.mats, false, this.geos);
      this.ghostModel.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = this.ghostMat;
      });
      this.ghost.add(this.ghostModel);
      this.ghostKind = kind;
    }
    const d = MODULES[kind];
    this.ghostRing.scale.setScalar(d.radius);
    this.ghostMat.color.setHex(valid ? 0x3cff7a : 0xff4a3c);
    arcToLocal(this.ghost.position, x, terrain.height(x, z), z, origin);
    this.ghost.rotation.y = -yaw;
    this.ghost.visible = true;
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    Object.values(this.mats).forEach((m) => m.dispose());
    this.ghostMat.dispose();
    this.lightGeo.dispose();
    this.tubeMat.dispose();
    this.cableMat.dispose();
    for (const v of this.visuals.values()) {
      v.tube?.geometry.dispose();
      (v.light.material as THREE.Material).dispose();
      (v.scaffold.material as THREE.Material).dispose();
    }
  }
}
