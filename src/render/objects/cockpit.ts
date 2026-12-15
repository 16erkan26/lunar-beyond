import * as THREE from 'three';

export interface CockpitState {
  warning: boolean;
  engineRunning: boolean;
  throttle: number;
  time: number;
}

/**
 * Minimal first-person cabin: window frame, mullion and an instrument panel with live
 * indicator lamps. Parent it to the camera.
 */
export class Cockpit {
  readonly group = new THREE.Group();
  private readonly frameMat = new THREE.MeshStandardMaterial({ color: 0x1d1f24, roughness: 0.8, metalness: 0.3 });
  private readonly panelMat = new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.7, metalness: 0.2 });
  private readonly lamps: THREE.InstancedMesh;
  private readonly lampColors: THREE.Color[] = [];
  private readonly parts: THREE.Mesh[] = [];
  private readonly tmpColor = new THREE.Color();
  private static readonly LAMPS = 14;

  constructor() {
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(box, i === 4 ? this.panelMat : this.frameMat);
      this.parts.push(m);
      this.group.add(m);
    }
    this.lamps = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      Cockpit.LAMPS,
    );
    for (let i = 0; i < Cockpit.LAMPS; i++) this.lampColors.push(new THREE.Color());
    this.group.add(this.lamps);
    const light = new THREE.PointLight(0x9fb4ff, 0.6, 2, 2);
    light.position.set(0, -0.2, -0.3);
    this.group.add(light);
    this.layout(16 / 9, 70);
  }

  /** Places the frame around the visible edges for the camera's aspect and fov. */
  layout(aspect: number, fovDeg: number): void {
    const z = -0.5;
    const hh = Math.tan(((fovDeg / 2) * Math.PI) / 180) * Math.abs(z);
    const hw = hh * aspect;
    const set = (m: THREE.Mesh, x: number, y: number, w: number, h: number, d = 0.05) => {
      m.position.set(x, y, z);
      m.scale.set(w, h, d);
    };
    const [top, left, right, mullion, panel] = this.parts as [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
    set(top, 0, hh * 0.93, hw * 2.2, hh * 0.22);
    set(left, -hw * 0.95, 0, hw * 0.18, hh * 2.2);
    set(right, hw * 0.95, 0, hw * 0.18, hh * 2.2);
    set(mullion, 0, hh * 0.2, hw * 0.025, hh * 1.6);
    set(panel, 0, -hh * 0.82, hw * 1.9, hh * 0.42, 0.12);
    panel.rotation.x = -0.35;
    const m = new THREE.Matrix4();
    for (let i = 0; i < Cockpit.LAMPS; i++) {
      const col = i % 7;
      const row = Math.floor(i / 7);
      const x = (col - 3) * hw * 0.12;
      const y = -hh * 0.72 - row * hh * 0.1;
      m.compose(
        new THREE.Vector3(x, y, z + 0.08),
        new THREE.Quaternion(),
        new THREE.Vector3(hw * 0.05, hh * 0.045, 0.01),
      );
      this.lamps.setMatrixAt(i, m);
    }
    this.lamps.instanceMatrix.needsUpdate = true;
  }

  update(s: CockpitState): void {
    for (let i = 0; i < Cockpit.LAMPS; i++) {
      const c = this.lampColors[i]!;
      if (i === 0) {
        c.set(s.warning && Math.floor(s.time * 3) % 2 === 0 ? 0xff2a1a : 0x330807);
      } else if (i < 6) {
        c.set(s.engineRunning ? 0x36ff7a : 0x0b2a14);
      } else if (i < 11) {
        const lit = (i - 6) / 5 < s.throttle;
        c.set(lit ? 0xffb030 : 0x2a1a05);
      } else {
        const blink = Math.sin(s.time * (1.3 + i) + i) > 0.4;
        c.set(blink ? 0x6fb8ff : 0x0a1a2a);
      }
      this.lamps.setColorAt(i, this.tmpColor.copy(c));
    }
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.parts[0]?.geometry.dispose();
    this.lamps.geometry.dispose();
    (this.lamps.material as THREE.Material).dispose();
    this.frameMat.dispose();
    this.panelMat.dispose();
  }
}
