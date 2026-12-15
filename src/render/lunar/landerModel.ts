import * as THREE from 'three';
import { LANDER, type LegState } from '../../lunar/landerSim';

/**
 * Procedural model of the Selene spacecraft as it lands: gold-foil descent stage on four
 * legs, crew cabin above, a single throttleable engine bell. Built in the simulation's
 * body frame (+Y = engine thrust axis / up when landed, origin at the centre of mass),
 * so the renderer only needs the body→render rotation and position.
 *
 * The hatch, window and ladder face body +X; the surface simulation's ship yaw is the
 * heading of that axis.
 */
export interface LegVisual {
  strut: THREE.Mesh;
  brace: THREE.Mesh;
  foot: THREE.Mesh;
  angle: number;
}

export class LanderModel {
  readonly group = new THREE.Group();
  readonly legs: LegVisual[] = [];
  /** Nozzle exit point and direction (body frame). */
  readonly nozzleExit = new THREE.Vector3(0, LANDER.nozzleY, 0);
  private readonly rcs: THREE.Mesh[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly nozzleMat: THREE.MeshStandardMaterial;
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(shadows: boolean) {
    const L = LANDER;
    const foil = this.mat(new THREE.MeshStandardMaterial({ color: 0xc99a35, metalness: 0.85, roughness: 0.32, flatShading: true }));
    const white = this.mat(new THREE.MeshStandardMaterial({ color: 0xe9e9e4, metalness: 0.2, roughness: 0.55 }));
    const grey = this.mat(new THREE.MeshStandardMaterial({ color: 0x9a9da2, metalness: 0.6, roughness: 0.4 }));
    const dark = this.mat(new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.5, roughness: 0.5 }));
    const glass = this.mat(new THREE.MeshStandardMaterial({ color: 0x0b1420, metalness: 0.9, roughness: 0.08, emissive: 0x081018 }));
    this.nozzleMat = this.mat(new THREE.MeshStandardMaterial({ color: 0x4a4440, metalness: 0.7, roughness: 0.45, emissive: 0x000000 })) as THREE.MeshStandardMaterial;

    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      this.group.add(mesh);
      return mesh;
    };

    // Descent stage: octagonal foil-wrapped box with tank bulges.
    add(new THREE.CylinderGeometry(L.hullRadius, L.hullRadius, 3.0, 8), foil, 0, L.bottomY + 1.5, 0).rotation.y = Math.PI / 8;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      add(new THREE.SphereGeometry(0.75, 12, 8), foil, Math.cos(a) * 1.55, L.bottomY + 1.6, Math.sin(a) * 1.55);
    }
    // Cabin: cylinder, shoulder cone, docking tunnel.
    add(new THREE.CylinderGeometry(1.6, 1.7, 4.2, 20), white, 0, 1.7, 0);
    add(new THREE.CylinderGeometry(0.9, 1.6, 1.6, 20), white, 0, 4.6, 0);
    add(new THREE.CylinderGeometry(0.55, 0.6, 1.2, 14), grey, 0, 6.0, 0);
    add(new THREE.CylinderGeometry(0.62, 0.62, 0.25, 14), dark, 0, 6.6, 0);
    // Radiator panels and an antenna mast toward the top extent of the hull.
    add(new THREE.BoxGeometry(0.06, 2.2, 1.2), white, -1.72, 2.0, 0);
    add(new THREE.BoxGeometry(1.2, 2.2, 0.06), white, 0, 2.0, -1.72);
    const mast = add(new THREE.CylinderGeometry(0.04, 0.04, 2.0, 6), grey, -0.9, 7.6, 0.4);
    mast.rotation.z = 0.15;
    const dish = add(new THREE.SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, Math.PI / 3), white, -1.05, 8.5, 0.4);
    dish.rotation.z = Math.PI * 0.9;
    // Hatch, window and ladder on +X.
    add(new THREE.BoxGeometry(0.08, 1.1, 0.8), grey, 1.66, 0.6, 0);
    add(new THREE.BoxGeometry(0.08, 0.55, 0.9), glass, 1.62, 2.6, 0);
    const rail = new THREE.CylinderGeometry(0.025, 0.025, 3.6, 6);
    add(rail, grey, 2.05, -2.0, 0.25).rotation.z = 0.22;
    add(rail, grey, 2.05, -2.0, -0.25).rotation.z = 0.22;
    for (let k = 0; k < 9; k++) {
      const y = -3.6 + k * 0.4;
      const x = 2.05 - (y + 2.0) * Math.tan(0.22);
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5), grey, x, y, 0).rotation.x = Math.PI / 2;
    }
    // RCS quads.
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const q = add(new THREE.BoxGeometry(0.3, 0.3, 0.3), grey, Math.cos(a) * 1.75, 3.4, Math.sin(a) * 1.75);
      this.rcs.push(q);
    }
    // Engine bell.
    const bell = new THREE.CylinderGeometry(0.35, 0.78, 1.25, 24, 1, true);
    add(bell, this.nozzleMat, 0, L.nozzleY + 0.62, 0).material = this.nozzleMat;
    this.nozzleMat.side = THREE.DoubleSide;

    // Legs.
    const strutGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 8);
    strutGeo.translate(0, 0.5, 0);
    const braceGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 6);
    braceGeo.translate(0, 0.5, 0);
    const footGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.12, 14);
    this.geometries.push(strutGeo, braceGeo, footGeo);
    for (const angle of L.footAngles) {
      const strut = new THREE.Mesh(strutGeo, foil);
      const brace = new THREE.Mesh(braceGeo, grey);
      const foot = new THREE.Mesh(footGeo, foil);
      for (const m of [strut, brace, foot]) {
        m.castShadow = shadows;
        m.receiveShadow = shadows;
        this.group.add(m);
      }
      this.legs.push({ strut, brace, foot, angle });
    }
    this.setLegs(0, [0, 1, 2, 3].map(() => ({ compression: 0, contact: false, bottomed: false })));
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /** Gear extension 0..1 and the per-leg stroke compression from the simulation. */
  setLegs(gear: number, legs: LegState[]): void {
    const L = LANDER;
    const rad = L.stowedRadius + (L.footRadius - L.stowedRadius) * gear;
    this.legs.forEach((v, i) => {
      const c = legs[i]?.compression ?? 0;
      const y = L.stowedY + (-L.cgHeight - L.stowedY) * gear + c;
      const foot = this.tmpA.set(Math.cos(v.angle) * rad, y, Math.sin(v.angle) * rad);
      v.foot.position.copy(foot).add(this.tmpB.set(0, 0.06, 0));
      // Primary strut from the upper attachment to the foot.
      const top = this.tmpB.set(Math.cos(v.angle) * L.legAttachRadius, L.legAttachY + 1.8, Math.sin(v.angle) * L.legAttachRadius);
      orient(v.strut, top, foot, this.yAxis);
      // Lower brace from the bottom of the stage to the strut's lower third.
      const mid = new THREE.Vector3().lerpVectors(top, foot, 0.62);
      const low = new THREE.Vector3(Math.cos(v.angle) * (L.legAttachRadius - 0.2), L.bottomY + 0.2, Math.sin(v.angle) * (L.legAttachRadius - 0.2));
      orient(v.brace, low, mid, this.yAxis);
    });
  }

  /** Engine glow (bell heats up with thrust) and RCS puffs (scale pulse). */
  setEngine(level: number, torque: { x: number; y: number; z: number }, time: number): void {
    this.nozzleMat.emissive.setRGB(0.5 * level, 0.18 * level, 0.04 * level);
    const act = Math.min(1, Math.abs(torque.x) + Math.abs(torque.y) + Math.abs(torque.z));
    this.rcs.forEach((q, i) => {
      const s = 1 + (act > 0.05 ? 0.12 * Math.max(0, Math.sin(time * 40 + i)) : 0);
      q.scale.setScalar(s);
    });
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}

/** Places a unit (+Y, length 1) cylinder mesh between two points. */
function orient(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, yAxis: THREE.Vector3): void {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(yAxis, d.multiplyScalar(1 / Math.max(1e-6, len)));
  m.scale.set(1, len, 1);
}
