import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { InteriorSim } from '../../interior/interiorSim';
import {
  COFFEE_NOZZLE,
  DECKS,
  DECK_HEIGHT,
  DOORS,
  FURNITURE,
  HALF,
  HULL_T,
  INTERACTIONS,
  PROP_SPECS,
  ROOMS,
  SHAFT,
  SURFACES,
  WINDOWS,
  deckFloor,
  doorBox,
  interaction,
  roomAt,
  type Box,
  type FurnitureKind,
  type PropKind,
  type V3,
} from '../../interior/layout';
import { CabinDisplay, type DisplayData, type DisplayKind } from './displays';

const SURFACE_COLORS: Record<string, number> = {
  hull: 0xd9dde2,
  wall: 0xe6e8ea,
  floor: 0x5d636b,
  ceiling: 0xc9ced4,
};

const FURNITURE_COLORS: Record<FurnitureKind, number> = {
  console: 0x3a4048,
  seat: 0x2c3a52,
  bed: 0x6d7f99,
  locker: 0xaab3bd,
  table: 0xb9b2a4,
  bench: 0x7a8794,
  counter: 0xc7c2b8,
  machine: 0x8d949c,
  tank: 0xc9d4dc,
  rack: 0x6f7780,
  crate: 0x9c8a62,
  pipe: 0xb07a3e,
  medbed: 0xe8eef0,
  screen: 0x0b1410,
  railing: 0xe0b52e,
  sofa: 0x4f6a8a,
};

const PROP_COLORS: Record<PropKind, number> = {
  cup: 0xf2f2f2,
  tray: 0x9aa7b4,
  wrench: 0xb8bcc2,
  tablet: 0x22262c,
  ball: 0xe2582c,
  box: 0xc2a066,
  medkit: 0xd8382e,
  book: 0x3c6ea8,
};

const MAX_DROPS = 48;

function boxGeometry(b: Box, color: THREE.Color): THREE.BufferGeometry {
  const sx = b.max[0] - b.min[0];
  const sy = b.max[1] - b.min[1];
  const sz = b.max[2] - b.min[2];
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = color.r;
    col[i * 3 + 1] = color.g;
    col[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function centre(b: Box): V3 {
  return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
}

/** Tints a base colour toward the colour of the room the box sits in. */
function tinted(base: number, at: V3, amount: number): THREE.Color {
  const c = new THREE.Color(base);
  const room = ROOMS.find((r) => at[0] >= r.box.min[0] - 0.2 && at[0] <= r.box.max[0] + 0.2 && at[1] >= r.box.min[1] && at[1] <= r.box.max[1] && at[2] >= r.box.min[2] - 0.2 && at[2] <= r.box.max[2] + 0.2);
  if (room) c.lerp(new THREE.Color(room.tint), amount);
  return c;
}

/**
 * Renders the crew compartment from the first-person camera. Static structure is merged
 * into a handful of vertex-coloured meshes (few draw calls for mobile); doors, objects,
 * the coffee stream and cabin displays are updated from the InteriorSim each frame.
 * The far layer (Earth, Moon, Sun, stars) is drawn first by FlightScene; window openings
 * are real holes in the geometry with a faint glass pane, so space shows through them.
 */
export class InteriorScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly doorMeshes = new Map<string, THREE.Mesh>();
  private readonly props = new Map<PropKind, THREE.InstancedMesh>();
  private readonly liquid: THREE.InstancedMesh;
  private readonly marker: THREE.Mesh;
  private readonly drops: THREE.Points;
  private readonly dropPos = new Float32Array(MAX_DROPS * 3);
  private readonly dropVel = new Float32Array(MAX_DROPS * 3);
  private readonly dropLife = new Float32Array(MAX_DROPS);
  private dropCursor = 0;
  private dropSpawn = 0;
  private readonly displays: CabinDisplay[] = [];
  private displayTimer = 0;
  private readonly alarmLights: THREE.MeshBasicMaterial;
  private time = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.04, 80);

    // ---------- lights (no shadows: interior is lit by the cabin panels)
    this.scene.add(new THREE.HemisphereLight(0xf4f6ff, 0x4a4f5a, 1.6));
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));

    // ---------- static structure
    const solid: THREE.BufferGeometry[] = [];
    for (const s of SURFACES) solid.push(boxGeometry(s.box, tinted(SURFACE_COLORS[s.kind]!, centre(s.box), s.kind === 'floor' ? 0.12 : 0.22)));
    for (const f of FURNITURE) solid.push(boxGeometry(f.box, tinted(FURNITURE_COLORS[f.kind], centre(f.box), f.kind === 'screen' ? 0 : 0.15)));
    // Ladder rails + rungs in the shaft.
    const top = deckFloor(DECKS - 1) + DECK_HEIGHT;
    const yellow = new THREE.Color(0xe0b52e);
    for (const z of [-0.3, 0.3]) solid.push(boxGeometry({ min: [SHAFT.x0 - 0.06, 0, z - 0.02], max: [SHAFT.x0 + 0.02, top, z + 0.02] }, yellow));
    for (const i of INTERACTIONS) {
      if (i.kind === 'handle') {
        const p = i.pos;
        if (i.id.startsWith('rung')) solid.push(boxGeometry({ min: [p[0] - 0.03, p[1] - 0.015, -0.3], max: [p[0] + 0.03, p[1] + 0.015, 0.3] }, yellow));
        else solid.push(boxGeometry({ min: [p[0] - 0.2, p[1] - 0.02, p[2] - 0.02], max: [p[0] + 0.2, p[1] + 0.02, p[2] + 0.02] }, yellow));
      } else if (i.kind === 'velcro') {
        const p = i.pos;
        solid.push(boxGeometry({ min: [p[0] - 0.08, p[1] - 0.005, p[2] - 0.08], max: [p[0] + 0.08, p[1] + 0.002, p[2] + 0.08] }, new THREE.Color(0x30343a)));
      } else if (i.kind !== 'door' && i.kind !== 'seat') {
        // Control buttons and panels.
        const p = i.pos;
        const col = new THREE.Color(i.kind === 'coolantPanel' ? 0x2b6fd6 : i.kind === 'systemsTest' ? 0x2fbf71 : i.kind === 'autopilot' ? 0xd6a12b : 0x9aa3ad);
        solid.push(boxGeometry({ min: [p[0] - 0.07, p[1] - 0.05, p[2] - 0.07], max: [p[0] + 0.07, p[1] + 0.05, p[2] + 0.07] }, col));
      }
    }
    const solidGeo = mergeGeometries(solid)!;
    solid.forEach((g) => g.dispose());
    const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.add(new THREE.Mesh(solidGeo, solidMat), solidGeo, solidMat);

    // Ceiling light panels in every room and the corridor.
    const lights: THREE.BufferGeometry[] = [];
    const white = new THREE.Color(1, 1, 1);
    for (const r of ROOMS) {
      const c = centre(r.box);
      const y = r.box.max[1] - 0.01;
      const hx = (r.box.max[0] - r.box.min[0]) * 0.28;
      const hz = (r.box.max[2] - r.box.min[2]) * 0.18;
      lights.push(boxGeometry({ min: [c[0] - hx, y - 0.02, c[2] - hz], max: [c[0] + hx, y, c[2] + hz] }, white));
    }
    for (let k = 0; k < DECKS; k++) {
      const y = deckFloor(k) + DECK_HEIGHT - 0.01;
      lights.push(boxGeometry({ min: [-2.0, y - 0.02, -0.15], max: [3.6, y, 0.15] }, white));
    }
    const lightGeo = mergeGeometries(lights)!;
    lights.forEach((g) => g.dispose());
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xf6f8ff });
    this.add(new THREE.Mesh(lightGeo, lightMat), lightGeo, lightMat);

    // Red alarm strips over every door (lit when a system alarm is active).
    const strips: THREE.BufferGeometry[] = [];
    for (const d of DOORS) {
      const z = d.side * 1.0;
      const y = deckFloor(d.deck) + 2.2;
      strips.push(boxGeometry({ min: [d.x - 0.4, y, z - 0.02], max: [d.x + 0.4, y + 0.05, z + 0.02] }, white));
    }
    const stripGeo = mergeGeometries(strips)!;
    strips.forEach((g) => g.dispose());
    this.alarmLights = new THREE.MeshBasicMaterial({ color: 0x401010 });
    this.add(new THREE.Mesh(stripGeo, this.alarmLights), stripGeo, this.alarmLights);

    // ---------- windows: glass panes + frames
    const glass: THREE.BufferGeometry[] = [];
    const frames: THREE.BufferGeometry[] = [];
    const frameCol = new THREE.Color(0x2a2e34);
    for (const w of WINDOWS) {
      const y0 = deckFloor(w.deck);
      let b: Box;
      if (w.face === 'x+' || w.face === 'x-') {
        const x = w.face === 'x+' ? HALF + HULL_T * 0.5 : -HALF - HULL_T * 0.5;
        b = { min: [x - 0.005, y0 + w.v0, w.u0], max: [x + 0.005, y0 + w.v1, w.u1] };
        const fx = w.face === 'x+' ? HALF : -HALF;
        for (const [a0, a1, c0, c1] of [
          [w.v0 - 0.05, w.v0, w.u0 - 0.05, w.u1 + 0.05],
          [w.v1, w.v1 + 0.05, w.u0 - 0.05, w.u1 + 0.05],
          [w.v0, w.v1, w.u0 - 0.05, w.u0],
          [w.v0, w.v1, w.u1, w.u1 + 0.05],
        ] as const) {
          frames.push(boxGeometry({ min: [fx - 0.03, y0 + a0, c0], max: [fx + 0.03, y0 + a1, c1] }, frameCol));
        }
      } else if (w.face === 'z+' || w.face === 'z-') {
        const z = w.face === 'z+' ? HALF + HULL_T * 0.5 : -HALF - HULL_T * 0.5;
        b = { min: [w.u0, y0 + w.v0, z - 0.005], max: [w.u1, y0 + w.v1, z + 0.005] };
      } else {
        const y = deckFloor(DECKS - 1) + DECK_HEIGHT + 0.15;
        b = { min: [w.u0, y - 0.005, w.v0], max: [w.u1, y + 0.005, w.v1] };
      }
      glass.push(boxGeometry(b, white));
    }
    const glassGeo = mergeGeometries(glass)!;
    glass.forEach((g) => g.dispose());
    const glassMat = new THREE.MeshBasicMaterial({ color: 0x9ec3e6, transparent: true, opacity: 0.07, depthWrite: false });
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.renderOrder = 10;
    this.add(glassMesh, glassGeo, glassMat);
    if (frames.length) {
      const frameGeo = mergeGeometries(frames)!;
      frames.forEach((g) => g.dispose());
      this.add(new THREE.Mesh(frameGeo, solidMat), frameGeo);
    }

    // ---------- doors
    const doorMat = new THREE.MeshLambertMaterial({ color: 0x9fa9b4 });
    const doorGeo = new THREE.BoxGeometry(1, 1, 1);
    this.materials.push(doorMat);
    this.geometries.push(doorGeo);
    for (const d of DOORS) {
      const mesh = new THREE.Mesh(doorGeo, doorMat);
      this.scene.add(mesh);
      this.doorMeshes.set(d.id, mesh);
    }

    // ---------- displays (canvas textures on the 'screen' furniture faces)
    const displayFor = (p: V3): DisplayKind => {
      const r = roomAt(p).id;
      if (r === 'cockpit') return 'flight';
      if (r === 'observatory' || r === 'commons') return 'nav';
      return 'systems';
    };
    const shared = new Map<DisplayKind, CabinDisplay>();
    for (const f of FURNITURE.filter((x) => x.kind === 'screen')) {
      const c = centre(f.box);
      const kind = displayFor(c);
      let disp = shared.get(kind);
      if (!disp) {
        disp = new CabinDisplay(kind);
        shared.set(kind, disp);
        this.displays.push(disp);
      }
      const sx = f.box.max[0] - f.box.min[0];
      const sy = f.box.max[1] - f.box.min[1];
      const sz = f.box.max[2] - f.box.min[2];
      const mat = new THREE.MeshBasicMaterial({ map: disp.texture, toneMapped: false });
      this.materials.push(mat);
      let geo: THREE.PlaneGeometry;
      const plane = new THREE.Mesh();
      if (sx < sz) {
        // Faces ±x toward the room centre.
        geo = new THREE.PlaneGeometry(sz * 0.94, sy * 0.9);
        const sign = c[0] > 0 ? -1 : 1;
        plane.rotation.y = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
        plane.position.set(sign > 0 ? f.box.max[0] + 0.004 : f.box.min[0] - 0.004, c[1], c[2]);
      } else {
        geo = new THREE.PlaneGeometry(sx * 0.94, sy * 0.9);
        const sign = c[2] > 0 ? -1 : 1;
        plane.rotation.y = sign > 0 ? 0 : Math.PI;
        plane.position.set(c[0], c[1], sign > 0 ? f.box.max[2] + 0.004 : f.box.min[2] - 0.004);
      }
      plane.geometry = geo;
      plane.material = mat;
      this.geometries.push(geo);
      this.scene.add(plane);
    }

    // ---------- props (one instanced mesh per kind)
    for (const kind of Object.keys(PROP_SPECS) as PropKind[]) {
      const h = PROP_SPECS[kind].half;
      const geo =
        kind === 'ball'
          ? new THREE.SphereGeometry(h[0], 16, 12)
          : kind === 'cup'
            ? new THREE.CylinderGeometry(h[0], h[0] * 0.8, h[1] * 2, 14, 1, true)
            : new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2);
      const mat = new THREE.MeshLambertMaterial({ color: PROP_COLORS[kind], side: kind === 'cup' ? THREE.DoubleSide : THREE.FrontSide });
      const mesh = new THREE.InstancedMesh(geo, mat, 40);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.add(mesh, geo, mat);
      this.props.set(kind, mesh);
    }
    const liqGeo = new THREE.CylinderGeometry(1, 0.8, 1, 14);
    liqGeo.translate(0, 0.5, 0);
    const liqMat = new THREE.MeshLambertMaterial({ color: 0x3b2112, emissive: 0x0a0402 });
    this.liquid = new THREE.InstancedMesh(liqGeo, liqMat, 40);
    this.liquid.count = 0;
    this.liquid.frustumCulled = false;
    this.add(this.liquid, liqGeo, liqMat);

    // ---------- coffee stream
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(this.dropPos, 3).setUsage(THREE.DynamicDrawUsage));
    const dm = new THREE.PointsMaterial({ color: 0x4a2a14, size: 0.018, sizeAttenuation: true });
    this.drops = new THREE.Points(dg, dm);
    this.drops.frustumCulled = false;
    this.add(this.drops, dg, dm);
    for (let i = 0; i < MAX_DROPS; i++) this.dropPos[i * 3 + 1] = -1000;

    // ---------- interaction marker
    const mg = new THREE.TorusGeometry(0.09, 0.008, 6, 24);
    const mm = new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.85, depthTest: false });
    this.marker = new THREE.Mesh(mg, mm);
    this.marker.renderOrder = 20;
    this.add(this.marker, mg, mm);
  }

  private add(obj: THREE.Object3D, geo?: THREE.BufferGeometry, mat?: THREE.Material): void {
    this.scene.add(obj);
    if (geo) this.geometries.push(geo);
    if (mat) this.materials.push(mat);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * @param gravity apparent gravity in the interior frame (m/s²), drives the coffee stream
   * @param alarm whether a system alarm is active (door strips flash)
   */
  update(dt: number, sim: InteriorSim, gravity: V3, alarm: boolean, display: DisplayData | null): void {
    this.time += dt;
    const pl = sim.player;
    const eye = pl.eye();
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.euler.set(pl.pitch, pl.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);
    this.camera.updateMatrixWorld();

    // Doors.
    for (const d of DOORS) {
      const mesh = this.doorMeshes.get(d.id)!;
      const b = doorBox(d, sim.doors[d.id] ?? 0);
      mesh.position.set(...centre(b));
      mesh.scale.set(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    }

    // Props.
    const counts = new Map<PropKind, number>();
    let liq = 0;
    for (const p of sim.props) {
      const mesh = this.props.get(p.kind)!;
      const i = counts.get(p.kind) ?? 0;
      if (i >= mesh.instanceMatrix.count) continue;
      this.q.set(p.q[0], p.q[1], p.q[2], p.q[3]);
      this.m.compose(this.v.set(p.p[0], p.p[1], p.p[2]), this.q, this.s.set(1, 1, 1));
      mesh.setMatrixAt(i, this.m);
      counts.set(p.kind, i + 1);
      if (p.kind === 'cup' && p.fill > 0.01) {
        const h = PROP_SPECS.cup.half;
        // Liquid column inside the cup (surface tension keeps it in place in free fall).
        this.m.compose(
          this.v.set(0, -h[1] + 0.006, 0).applyQuaternion(this.q).add(this.s.set(p.p[0], p.p[1], p.p[2])),
          this.q,
          this.s.set(h[0] * 0.9, h[1] * 1.85 * p.fill, h[0] * 0.9),
        );
        this.liquid.setMatrixAt(liq++, this.m);
      }
    }
    for (const [kind, mesh] of this.props) {
      mesh.count = counts.get(kind) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.liquid.count = liq;
    this.liquid.instanceMatrix.needsUpdate = true;

    this.updateDrops(dt, sim.coffee.state === 'brewing', gravity);

    // Interaction marker.
    const c = sim.currentCandidate();
    let target: V3 | null = null;
    if (c) {
      if (c.kind === 'prop') target = sim.props.find((p) => p.id === c.target)?.p ?? null;
      else target = interaction(c.target)?.pos ?? null;
    }
    this.marker.visible = target !== null;
    if (target) {
      this.marker.position.set(target[0], target[1], target[2]);
      this.marker.quaternion.copy(this.camera.quaternion);
      this.marker.scale.setScalar(1 + 0.15 * Math.sin(this.time * 6));
    }

    // Alarm strips.
    const on = alarm && Math.sin(this.time * 7) > 0;
    this.alarmLights.color.setHex(on ? 0xff2a1a : 0x401010);

    // Displays at ~5 Hz.
    this.displayTimer -= dt;
    if (display && this.displayTimer <= 0) {
      this.displayTimer = 0.2;
      for (const d of this.displays) d.draw(display, this.time);
    }
  }

  private updateDrops(dt: number, brewing: boolean, g: V3): void {
    if (brewing) {
      this.dropSpawn += dt * 40;
      while (this.dropSpawn >= 1) {
        this.dropSpawn -= 1;
        const i = this.dropCursor;
        this.dropCursor = (this.dropCursor + 1) % MAX_DROPS;
        this.dropPos[i * 3] = COFFEE_NOZZLE[0] + (Math.random() - 0.5) * 0.006;
        this.dropPos[i * 3 + 1] = COFFEE_NOZZLE[1];
        this.dropPos[i * 3 + 2] = COFFEE_NOZZLE[2] + (Math.random() - 0.5) * 0.006;
        // The machine injects the stream downward (works in free fall too).
        this.dropVel[i * 3] = 0;
        this.dropVel[i * 3 + 1] = -0.9;
        this.dropVel[i * 3 + 2] = 0;
        this.dropLife[i] = 0.5;
      }
    }
    for (let i = 0; i < MAX_DROPS; i++) {
      if (this.dropLife[i]! <= 0) continue;
      this.dropLife[i] = this.dropLife[i]! - dt;
      for (let k = 0; k < 3; k++) {
        this.dropVel[i * 3 + k] = this.dropVel[i * 3 + k]! + g[k]! * dt;
        this.dropPos[i * 3 + k] = this.dropPos[i * 3 + k]! + this.dropVel[i * 3 + k]! * dt;
      }
      // Absorbed by the cup below the nozzle.
      if (this.dropPos[i * 3 + 1]! < COFFEE_NOZZLE[1] - 0.3 || this.dropLife[i]! <= 0) {
        this.dropLife[i] = 0;
        this.dropPos[i * 3 + 1] = -1000;
      }
    }
    (this.drops.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.displays.forEach((d) => d.dispose());
  }
}
