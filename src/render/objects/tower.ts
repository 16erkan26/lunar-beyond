import * as THREE from 'three';
import { PAD } from './padLayout';

const UP = new THREE.Vector3(0, 1, 0);

/** Steel lattice umbilical tower with a crew access arm and an umbilical arm that swing away. */
export class LaunchTower {
  readonly group = new THREE.Group();
  /** Pivot of the crew access arm (rotates about Y while retracting). */
  readonly crewArm = new THREE.Group();
  readonly umbilicalArm = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private umbilicalRetraction = 0;

  constructor(shadows: boolean, crewArmHeight: number, umbilicalHeight: number) {
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b3a2a, roughness: 0.65, metalness: 0.35 });
    const grey = new THREE.MeshStandardMaterial({ color: 0x9a9da2, roughness: 0.6, metalness: 0.5 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.6 });
    this.materials.push(steel, grey, white);

    const half = PAD.towerHalf;
    const h = PAD.towerHeight;
    const cx = PAD.towerX;
    const y0 = PAD.deckY;
    const beams: { a: THREE.Vector3; b: THREE.Vector3; t: number }[] = [];
    const corners = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ] as const;
    for (const [x, z] of corners) {
      beams.push({ a: new THREE.Vector3(cx + x, y0, z), b: new THREE.Vector3(cx + x, y0 + h, z), t: 0.7 });
    }
    const levels = Math.floor(h / 6);
    for (let l = 0; l <= levels; l++) {
      const y = y0 + l * 6;
      for (let c = 0; c < 4; c++) {
        const [x1, z1] = corners[c]!;
        const [x2, z2] = corners[(c + 1) % 4]!;
        beams.push({ a: new THREE.Vector3(cx + x1, y, z1), b: new THREE.Vector3(cx + x2, y, z2), t: 0.4 });
        if (l < levels) {
          const flip = (l + c) % 2 === 0;
          beams.push({
            a: new THREE.Vector3(cx + (flip ? x1 : x2), y, flip ? z1 : z2),
            b: new THREE.Vector3(cx + (flip ? x2 : x1), y + 6, flip ? z2 : z1),
            t: 0.25,
          });
        }
      }
    }
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const inst = new THREE.InstancedMesh(geo, steel, beams.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    beams.forEach((bm, i) => {
      const d = bm.b.clone().sub(bm.a);
      const len = d.length();
      q.setFromUnitVectors(UP, d.normalize());
      s.set(bm.t, len, bm.t);
      p.copy(bm.a).add(bm.b).multiplyScalar(0.5);
      m.compose(p, q, s);
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = shadows;
    inst.receiveShadow = shadows;
    this.group.add(inst);

    // Floor platforms every 12 m and a crane at the top.
    for (let y = y0 + 12; y < y0 + h; y += 12) {
      const plat = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.3, half * 2), grey);
      plat.position.set(cx, y, 0);
      plat.receiveShadow = shadows;
      this.group.add(plat);
    }
    const crane = new THREE.Mesh(new THREE.BoxGeometry(14, 1.2, 1.2), steel);
    crane.position.set(cx + 3, y0 + h + 1.5, 0);
    crane.castShadow = shadows;
    this.group.add(crane);

    // Arms: pivot at the tower face, extend toward the rocket (+X).
    const face = cx + half;
    const reach = -1.9 - face; // to the rocket skin (radius 1.85)
    this.buildArm(this.crewArm, Math.abs(reach), 2.4, 1.8, white, grey, true, shadows);
    this.crewArm.position.set(face, crewArmHeight, 1.0);
    this.buildArm(this.umbilicalArm, Math.abs(reach), 1.0, 1.2, steel, grey, false, shadows);
    this.umbilicalArm.position.set(face, umbilicalHeight, -1.2);
    this.group.add(this.crewArm, this.umbilicalArm);
  }

  private buildArm(
    pivot: THREE.Group,
    length: number,
    height: number,
    width: number,
    mat: THREE.Material,
    trussMat: THREE.Material,
    whiteRoom: boolean,
    shadows: boolean,
  ): void {
    const body = new THREE.Mesh(new THREE.BoxGeometry(length, height, width), mat);
    body.position.set(length / 2, 0, -width / 2);
    body.castShadow = shadows;
    pivot.add(body);
    const truss = new THREE.Mesh(new THREE.BoxGeometry(length, 0.3, width * 1.1), trussMat);
    truss.position.set(length / 2, -height / 2 - 0.15, -width / 2);
    pivot.add(truss);
    if (whiteRoom) {
      const room = new THREE.Mesh(new THREE.BoxGeometry(2.2, height * 1.15, width * 1.6), mat);
      room.position.set(length - 1.1, 0, -width / 2);
      room.castShadow = shadows;
      pivot.add(room);
    }
  }

  /**
   * @param crewArmRetraction 0..1 from the simulation (prep sequence).
   * @param clampsReleased umbilicals swing away once the vehicle is released.
   */
  update(dt: number, crewArmRetraction: number, clampsReleased: boolean): void {
    this.crewArm.rotation.y = crewArmRetraction * (Math.PI / 2) * 0.95;
    const target = clampsReleased ? 1 : 0;
    this.umbilicalRetraction += Math.sign(target - this.umbilicalRetraction) * Math.min(Math.abs(target - this.umbilicalRetraction), dt * 0.8);
    this.umbilicalArm.rotation.y = -this.umbilicalRetraction * (Math.PI / 2) * 0.9;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.materials.forEach((m) => m.dispose());
  }
}
