import * as THREE from 'three';
import { concreteTexture } from '../proceduralTextures';
import { PAD, delugeNozzles } from './padLayout';

function box(
  mat: THREE.Material,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  shadows: boolean,
): THREE.Mesh {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  const m = new THREE.Mesh(g, mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = shadows;
  m.receiveShadow = shadows;
  return m;
}

/** Raised concrete hardstand with an open flame trench, a flame deflector, hold-downs and service structures. */
export class LaunchPad {
  readonly group = new THREE.Group();
  private readonly disposables: { dispose(): void }[] = [];

  constructor(shadows: boolean) {
    const tex = concreteTexture();
    tex.repeat.set(6, 6);
    const concrete = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
    const darkConcrete = new THREE.MeshStandardMaterial({ color: 0x3e3b37, roughness: 1 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.7 });
    const paint = new THREE.MeshStandardMaterial({ color: 0xc9c4b8, roughness: 0.7 });
    this.disposables.push(tex, concrete, darkConcrete, steel, paint);

    const { groundY: G, deckY: D, bermHalf: B, trenchHalfWidth: W, holeHalf: H } = PAD;
    const parts: THREE.Mesh[] = [
      // Berm halves either side of the trench.
      box(concrete, -B, -W, G, D, -B, B, shadows),
      box(concrete, W, B, G, D, -B, B, shadows),
      // Behind the deflector.
      box(concrete, -W, W, G, D, -B, -6, shadows),
      // Deck plates around the exhaust hole (bridging the trench).
      box(concrete, -W, W, D - 1.2, D, H, 8, shadows),
      box(concrete, -W, -H, D - 1.2, D, -6, H, shadows),
      box(concrete, H, W, D - 1.2, D, -6, H, shadows),
      box(concrete, -W, W, D - 1.2, D, -6, -H, shadows),
      // Trench floor.
      box(darkConcrete, -W, W, G, G + 0.05, -6, B + 14, shadows),
    ];

    // Flame deflector wedge: slopes from under the deck down to the trench floor toward +Z.
    const shape = new THREE.Shape();
    shape.moveTo(-6, G);
    shape.lineTo(-6, D - 1.3);
    shape.lineTo(-3.2, D - 1.6);
    shape.lineTo(5, G);
    shape.closePath();
    const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: 2 * W - 0.2, bevelEnabled: false });
    wedgeGeo.rotateY(-Math.PI / 2);
    wedgeGeo.translate(W - 0.1, 0, 0);
    const wedge = new THREE.Mesh(wedgeGeo, steel);
    wedge.castShadow = wedge.receiveShadow = shadows;
    parts.push(wedge);

    // Hold-down posts with clamp heads.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push(box(paint, sx * 1.95 - 0.35, sx * 1.95 + 0.35, D, 1.9, sz * 1.95 - 0.35, sz * 1.95 + 0.35, shadows));
        parts.push(box(steel, sx * 1.95 - 0.45, sx * 1.95 + 0.45, 1.9, 2.3, sz * 1.95 - 0.45, sz * 1.95 + 0.45, shadows));
      }
    }

    // Deluge nozzle pipes (small stubs) so the water visibly comes from somewhere.
    for (const n of delugeNozzles()) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.8, 8), steel);
      pipe.position.copy(n.pos);
      pipe.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.dir);
      parts.push(pipe);
    }

    // Water tower feeding the deluge.
    const tower = new THREE.Group();
    for (const [lx, lz] of [
      [-4, -4],
      [4, -4],
      [-4, 4],
      [4, 4],
    ] as const) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 30, 6), steel);
      leg.position.set(lx, 15, lz);
      leg.castShadow = shadows;
      tower.add(leg);
    }
    const tank = new THREE.Mesh(new THREE.SphereGeometry(7, 24, 16), paint);
    tank.position.y = 34;
    tank.castShadow = shadows;
    tower.add(tank);
    tower.position.set(75, G, -55);
    this.group.add(tower);

    // Lightning protection masts.
    for (const [mx, mz] of [
      [-55, -48],
      [55, -48],
      [-75, 35],
    ] as const) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.1, 110, 8), paint);
      mast.position.set(mx, G + 55, mz);
      mast.castShadow = shadows;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.4, 6, 6), steel);
      tip.position.set(mx, G + 113, mz);
      this.group.add(mast, tip);
    }

    // Perimeter flood light poles.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 25, 6), steel);
      pole.position.set(Math.cos(a) * 90, G + 12.5, Math.sin(a) * 90);
      const head = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.2, 1), paint);
      head.position.set(Math.cos(a) * 90, G + 25.5, Math.sin(a) * 90);
      this.group.add(pole, head);
    }

    parts.forEach((p) => this.group.add(p));
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.disposables.forEach((d) => d.dispose());
  }
}
