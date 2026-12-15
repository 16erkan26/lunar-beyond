import { clamp } from '../core/math';
import { MOON_MU, MOON_RADIUS } from '../physics/constants';
import type { LandingSite } from '../lunar/landingSites';
import { Terrain } from '../lunar/terrain';
import { BaseSim, type BaseEvent, type BaseSnapshot, type PlacementContext, type PlaceResult } from './baseSim';
import { MODULES, YIELD, type ModuleKind, type ResourceKind } from './modules';

/**
 * Surface exploration (EVA) simulation, render- and input-independent.
 *
 * Coordinates: the landing site's arc frame (x east, z north, metres along the surface),
 * y = height above the mean lunar sphere. Within the few-km EVA range the surface
 * curvature (0.3 m per km) is handled by the renderer's exact site → render mapping.
 *
 * Game-scale values (README): the suit's O₂ lasts ~26 min idle, ~20 min walking and
 * ~14 min loping/jumping in real time; refills at the ship (its tanks) or at an active
 * habitat / life-support module (from the base store).
 */
export const LUNAR_G = MOON_MU / (MOON_RADIUS * MOON_RADIUS);
export const EYE_HEIGHT = 1.65;
export const SUIT_O2_KG = 1.2;
const O2_IDLE = 1 / (26 * 60);
const O2_WALK = 1 / (20 * 60);
const O2_LOPE = 1 / (14 * 60);
const WALK_SPEED = 1.5;
const LOPE_SPEED = 2.6;
const GROUND_ACCEL = 2.2;
const AIR_ACCEL = 0.15;
const JUMP_SPEED = 1.9;
const STEP_LENGTH = 0.75;
const MAX_FOOTPRINTS = 400;
const SHIP_RADIUS = 2.1;
export const SHIP_HEIGHT = 12;
const LADDER_OFFSET = 3.0;
const AIRLOCK_TIME = 8;
const EVA_RANGE = 2500;

export type SurfaceMode = 'inside' | 'airlockOut' | 'eva' | 'airlockIn';
export type SampleKind = 'rock' | 'regolith' | 'ice';
export type EquipmentKind = 'flag' | 'seismometer' | 'reflector';
export const EQUIPMENT: EquipmentKind[] = ['flag', 'seismometer', 'reflector'];

export interface SamplePoint {
  id: number;
  kind: SampleKind;
  x: number;
  z: number;
  discovered: boolean;
  collected: boolean;
}

export interface Footprint {
  x: number;
  z: number;
  yaw: number;
  side: 0 | 1;
}

export interface PlacedEquipment {
  kind: EquipmentKind;
  x: number;
  z: number;
  yaw: number;
  /** Seconds since deployment (science timers). */
  age: number;
  reported: boolean;
}

export type ActivityKind = 'sample' | 'boulder' | 'dig' | 'refill';

export interface Activity {
  kind: ActivityKind;
  target: number;
  t: number;
  duration: number;
}

export type Interaction =
  | { kind: 'airlock' }
  | { kind: 'refill'; source: 'ship' | 'base' }
  | { kind: 'sample'; id: number; sample: SampleKind }
  | { kind: 'boulder'; x: number; z: number }
  | { kind: 'dig' };

export type SurfaceEvent =
  | { type: 'airlock.depress' }
  | { type: 'airlock.open' }
  | { type: 'airlock.repress' }
  | { type: 'airlock.closed' }
  | { type: 'eva.footstep'; side: 0 | 1 }
  | { type: 'eva.jump' }
  | { type: 'eva.land'; speed: number }
  | { type: 'suit.o2'; level: 30 | 15 | 5 }
  | { type: 'suit.o2Depleted' }
  | { type: 'suit.refilled' }
  | { type: 'sample.discovered'; id: number; sample: SampleKind }
  | { type: 'sample.collected'; id: number; sample: SampleKind; kg: number; resource: ResourceKind }
  | { type: 'resource.gathered'; resource: ResourceKind; kg: number; source: 'dig' | 'boulder' }
  | { type: 'equipment.deployed'; kind: EquipmentKind }
  | { type: 'science.seismic' }
  | { type: 'science.reflector' }
  | { type: 'eva.shade'; shade: boolean }
  | { type: 'eva.rangeLimit' }
  | BaseEvent;

export interface SurfaceSnapshot {
  site: LandingSite;
  ship: { x: number; z: number; yaw: number };
  mode: SurfaceMode;
  airlockTimer: number;
  player: { x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; pitch: number; onGround: boolean };
  o2: number;
  o2Warn: number[];
  failed: 'o2' | null;
  samples: SamplePoint[];
  minedBoulders: string[];
  equipment: Record<EquipmentKind, number>;
  placed: PlacedEquipment[];
  footprints: Footprint[];
  inventory: Record<SampleKind, number>;
  stepAcc: number;
  stepSide: 0 | 1;
  activity: Activity | null;
  shade: boolean;
  base: BaseSnapshot;
  evaTime: number;
}

export interface SurfaceInput {
  moveX: number;
  moveY: number;
  lope: boolean;
  jump: boolean;
  lookX: number;
  lookY: number;
}

export interface SurfaceEnv {
  /** Unit sun direction in the site's local frame (x east, y up, z north). */
  sun: [number, number, number];
}

export class SurfaceSim {
  readonly terrain: Terrain;
  ship: { x: number; z: number; yaw: number };
  mode: SurfaceMode = 'inside';
  airlockTimer = 0;
  player = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: true };
  /** Suit O₂ fraction 0..1. */
  o2 = 1;
  o2Warn: number[] = [];
  failed: 'o2' | null = null;
  samples: SamplePoint[];
  minedBoulders = new Set<string>();
  equipment: Record<EquipmentKind, number> = { flag: 1, seismometer: 1, reflector: 1 };
  placed: PlacedEquipment[] = [];
  footprints: Footprint[] = [];
  inventory: Record<SampleKind, number> = { rock: 0, regolith: 0, ice: 0 };
  stepAcc = 0;
  stepSide: 0 | 1 = 0;
  activity: Activity | null = null;
  shade = false;
  temperature = 20;
  base = new BaseSim();
  evaTime = 0;
  /** Footprint count ever made (renderer uses it to detect new prints). */
  footprintSerial = 0;
  private events: SurfaceEvent[] = [];

  constructor(
    readonly site: LandingSite,
    ship: { x: number; z: number; yaw: number },
  ) {
    this.terrain = new Terrain(site.terrain);
    this.ship = { ...ship };
    this.samples = generateSamplePoints(this.terrain, ship.x, ship.z);
    this.placeAtLadder();
  }

  drainEvents(): SurfaceEvent[] {
    const e = this.events.concat(this.base.drainEvents());
    this.events = [];
    return e;
  }

  private emit(e: SurfaceEvent): void {
    this.events.push(e);
  }

  ladder(): { x: number; z: number } {
    return {
      x: this.ship.x + Math.sin(this.ship.yaw) * LADDER_OFFSET,
      z: this.ship.z + Math.cos(this.ship.yaw) * LADDER_OFFSET,
    };
  }

  private placeAtLadder(): void {
    const l = this.ladder();
    const p = this.player;
    p.x = l.x;
    p.z = l.z;
    p.y = this.terrain.height(l.x, l.z, true);
    p.vx = p.vy = p.vz = 0;
    p.yaw = this.ship.yaw;
    p.onGround = true;
  }

  groundHeight(x: number, z: number): number {
    return this.terrain.height(x, z, true);
  }

  distanceToShip(): number {
    return Math.hypot(this.player.x - this.ship.x, this.player.z - this.ship.z);
  }

  /** Compass heading of the view (deg, 0 = north, 90 = east). */
  heading(): number {
    return (((this.player.yaw * 180) / Math.PI) % 360 + 360) % 360;
  }

  // ------------------------------------------------------------------ airlock

  /** From the cabin: start the egress sequence (depressurise, open the hatch). */
  startEgress(): boolean {
    if (this.mode !== 'inside' || this.failed) return false;
    this.mode = 'airlockOut';
    this.airlockTimer = 0;
    this.emit({ type: 'airlock.depress' });
    return true;
  }

  private startIngress(): void {
    this.mode = 'airlockIn';
    this.airlockTimer = 0;
    this.activity = null;
    this.emit({ type: 'airlock.repress' });
  }

  airlockProgress(): number {
    return clamp(this.airlockTimer / AIRLOCK_TIME, 0, 1);
  }

  // ------------------------------------------------------------------ update

  update(dt: number, input: SurfaceInput, env: SurfaceEnv): void {
    this.base.update(dt, env.sun[1] > 0);
    for (const p of this.placed) this.updateEquipment(p, dt, env);
    if (this.failed) return;
    switch (this.mode) {
      case 'inside':
        this.o2 = Math.min(1, this.o2 + dt * 0.05);
        return;
      case 'airlockOut':
        this.airlockTimer += dt;
        if (this.airlockTimer >= AIRLOCK_TIME) {
          this.mode = 'eva';
          this.placeAtLadder();
          this.emit({ type: 'airlock.open' });
        }
        return;
      case 'airlockIn':
        this.airlockTimer += dt;
        if (this.airlockTimer >= AIRLOCK_TIME) {
          this.mode = 'inside';
          this.o2 = 1;
          this.o2Warn = [];
          this.emit({ type: 'airlock.closed' });
        }
        return;
      case 'eva':
        this.updateEva(dt, input, env);
    }
  }

  private updateEva(dt: number, input: SurfaceInput, env: SurfaceEnv): void {
    const p = this.player;
    this.evaTime += dt;
    p.yaw += input.lookX;
    p.pitch = clamp(p.pitch + input.lookY, -1.2, 1.2);

    // Movement: low traction on regolith, the suit limits the stride.
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const mx = clamp(input.moveX, -1, 1);
    const my = clamp(input.moveY, -1, 1);
    const mag = Math.min(1, Math.hypot(mx, my));
    const speed = input.lope ? LOPE_SPEED : WALK_SPEED;
    let tvx = (fx * my + fz * mx) * speed;
    let tvz = (fz * my - fx * mx) * speed;
    const tl = Math.hypot(tvx, tvz);
    if (tl > speed) {
      tvx *= speed / tl;
      tvz *= speed / tl;
    }
    if (this.activity && mag > 0.1) this.activity = null;
    if (p.onGround) {
      // Uphill is slower, steep slopes make you slide.
      const e = 0.4;
      const gx = (this.groundHeight(p.x + e, p.z) - this.groundHeight(p.x - e, p.z)) / (2 * e);
      const gz = (this.groundHeight(p.x, p.z + e) - this.groundHeight(p.x, p.z - e)) / (2 * e);
      const slope = Math.atan(Math.hypot(gx, gz));
      const climb = tvx * gx + tvz * gz;
      if (climb > 0) {
        const k = 1 / (1 + climb * 1.5);
        tvx *= k;
        tvz *= k;
      }
      if (slope > (28 * Math.PI) / 180) {
        tvx -= gx * LUNAR_G * 1.2;
        tvz -= gz * LUNAR_G * 1.2;
      }
      const dvx = tvx - p.vx;
      const dvz = tvz - p.vz;
      const dl = Math.hypot(dvx, dvz);
      const maxDv = GROUND_ACCEL * dt;
      const k = dl > maxDv ? maxDv / dl : 1;
      p.vx += dvx * k;
      p.vz += dvz * k;
      if (input.jump) {
        p.vy = JUMP_SPEED;
        p.onGround = false;
        this.emit({ type: 'eva.jump' });
      }
    } else {
      p.vx += clamp(tvx - p.vx, -AIR_ACCEL * dt, AIR_ACCEL * dt);
      p.vz += clamp(tvz - p.vz, -AIR_ACCEL * dt, AIR_ACCEL * dt);
    }
    p.vy -= LUNAR_G * dt;
    const ox = p.x;
    const oz = p.z;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.y += p.vy * dt;
    this.collide();
    // Range limit (radio / safety tether to the ship's beacon).
    const ds = Math.hypot(p.x - this.ship.x, p.z - this.ship.z);
    if (ds > EVA_RANGE) {
      const k = EVA_RANGE / ds;
      p.x = this.ship.x + (p.x - this.ship.x) * k;
      p.z = this.ship.z + (p.z - this.ship.z) * k;
      this.emit({ type: 'eva.rangeLimit' });
    }
    const g = this.groundHeight(p.x, p.z);
    if (p.y <= g) {
      if (!p.onGround) {
        this.emit({ type: 'eva.land', speed: -p.vy });
        this.addFootprint(0);
        this.addFootprint(1);
      }
      p.y = g;
      p.vy = 0;
      p.onGround = true;
    } else if (p.onGround && p.y - g < 0.25 && p.vy <= 0) {
      p.y = g; // follow the ground down small steps
    } else {
      p.onGround = false;
    }
    if (p.onGround) {
      this.stepAcc += Math.hypot(p.x - ox, p.z - oz);
      if (this.stepAcc >= STEP_LENGTH) {
        this.stepAcc = 0;
        this.stepSide = this.stepSide === 0 ? 1 : 0;
        this.addFootprint(this.stepSide);
        this.emit({ type: 'eva.footstep', side: this.stepSide });
      }
    }

    // Suit O₂.
    const hs = Math.hypot(p.vx, p.vz);
    const rate = !p.onGround || hs > WALK_SPEED * 1.1 ? O2_LOPE : hs > 0.2 ? O2_WALK : O2_IDLE;
    this.o2 = Math.max(0, this.o2 - rate * dt);
    for (const level of [30, 15, 5] as const) {
      if (this.o2 * 100 <= level && !this.o2Warn.includes(level)) {
        this.o2Warn.push(level);
        this.emit({ type: 'suit.o2', level });
      }
    }
    if (this.o2 <= 0) {
      this.failed = 'o2';
      this.activity = null;
      this.emit({ type: 'suit.o2Depleted' });
      return;
    }

    // Sun / shade and temperature.
    const shade = this.inShadow(p.x, p.y + 1.0, p.z, env.sun);
    if (shade !== this.shade) {
      this.shade = shade;
      this.emit({ type: 'eva.shade', shade });
    }
    const el = Math.asin(clamp(env.sun[1], -1, 1));
    this.temperature = shade || el <= 0 ? -150 + 25 * Math.max(0, Math.sin(el)) : -20 + 140 * Math.pow(Math.sin(el), 0.6);

    // Discovery: the suit scanner reveals sample points within 30 m.
    for (const s of this.samples) {
      if (!s.discovered && Math.hypot(s.x - p.x, s.z - p.z) < 30) {
        s.discovered = true;
        this.emit({ type: 'sample.discovered', id: s.id, sample: s.kind });
      }
    }

    this.updateActivity(dt);
  }

  private collide(): void {
    const p = this.player;
    const push = (cx: number, cz: number, r: number) => {
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      const min = r + 0.35;
      if (d < min && d > 1e-6) {
        p.x = cx + (dx / d) * min;
        p.z = cz + (dz / d) * min;
        const n = (p.vx * dx + p.vz * dz) / d;
        if (n < 0) {
          p.vx -= (n * dx) / d;
          p.vz -= (n * dz) / d;
        }
      }
    };
    push(this.ship.x, this.ship.z, SHIP_RADIUS);
    for (const m of this.base.modules) push(m.x, m.z, MODULES[m.kind].radius * (m.kind === 'solar' ? 0.35 : 1));
  }

  /** Ray-marches toward the Sun over the terrain, the ship and the base modules. */
  inShadow(x: number, y: number, z: number, sun: [number, number, number]): boolean {
    const [sx, sy, sz] = sun;
    if (sy <= 0) return true;
    const h = Math.hypot(sx, sz);
    if (h < 1e-6) return false;
    const ux = sx / h;
    const uz = sz / h;
    const tan = sy / h;
    for (const d of [1.5, 3, 6, 12, 24, 48, 96, 192, 384, 768]) {
      if (this.terrain.height(x + ux * d, z + uz * d) > y + d * tan) return true;
    }
    const occluders: { x: number; z: number; r: number; top: number }[] = [
      { x: this.ship.x, z: this.ship.z, r: 1.9, top: this.groundHeight(this.ship.x, this.ship.z) + SHIP_HEIGHT },
    ];
    for (const m of this.base.modules) {
      const d = MODULES[m.kind];
      occluders.push({ x: m.x, z: m.z, r: d.radius * 0.8, top: this.groundHeight(m.x, m.z) + d.height * Math.max(0.2, m.progress) });
    }
    for (const o of occluders) {
      // Closest approach of the horizontal ray to the occluder axis.
      const t = (o.x - x) * ux + (o.z - z) * uz;
      if (t <= 0) continue;
      const cx = x + ux * t - o.x;
      const cz = z + uz * t - o.z;
      if (Math.hypot(cx, cz) < o.r && y + t * tan < o.top) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ interaction

  /** Context-sensitive interaction available at the player's position. */
  interaction(): Interaction | null {
    if (this.mode !== 'eva' || this.failed) return null;
    const p = this.player;
    const l = this.ladder();
    const dl = Math.hypot(p.x - l.x, p.z - l.z);
    if (dl < 4 && this.o2 < 0.98) return { kind: 'refill', source: 'ship' };
    if (dl < 3) return { kind: 'airlock' };
    if (this.o2 < 0.98 && this.base.o2 > 0.05) {
      for (const m of this.base.modules) {
        if ((m.kind === 'habitat' || m.kind === 'lifeSupport') && m.state === 'active' && Math.hypot(p.x - m.x, p.z - m.z) < MODULES[m.kind].radius + 3) {
          return { kind: 'refill', source: 'base' };
        }
      }
    }
    let best: SamplePoint | null = null;
    for (const s of this.samples) {
      if (s.collected) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < 2.5 && (!best || d < Math.hypot(best.x - p.x, best.z - p.z))) best = s;
    }
    if (best) return { kind: 'sample', id: best.id, sample: best.kind };
    const b = this.nearestBoulder();
    if (b) return { kind: 'boulder', x: b.x, z: b.z };
    if (p.onGround) return { kind: 'dig' };
    return null;
  }

  private nearestBoulder(): { x: number; z: number } | null {
    const p = this.player;
    let best: { x: number; z: number } | null = null;
    let bd = Infinity;
    for (const r of this.terrain.rocksIn(p.x - 4, p.z - 4, p.x + 4, p.z + 4, 0.5)) {
      const d = Math.hypot(r.x - p.x, r.z - p.z) - r.r;
      if (d < 1.4 && d < bd && !this.minedBoulders.has(boulderKey(r.x, r.z))) {
        best = r;
        bd = d;
      }
    }
    return best;
  }

  /** Starts (or, for the airlock, performs) the current interaction. */
  interact(): Interaction | null {
    const it = this.interaction();
    if (!it) return null;
    switch (it.kind) {
      case 'airlock':
        this.startIngress();
        break;
      case 'refill':
        this.activity = { kind: 'refill', target: it.source === 'ship' ? 0 : 1, t: 0, duration: Math.max(1, (1 - this.o2) * 10) };
        break;
      case 'sample':
        this.activity = { kind: 'sample', target: it.id, t: 0, duration: 3 };
        break;
      case 'boulder':
        this.minedBoulderTarget = it;
        this.activity = { kind: 'boulder', target: 0, t: 0, duration: 2.5 };
        break;
      case 'dig':
        this.activity = { kind: 'dig', target: 0, t: 0, duration: 2 };
        break;
    }
    return it;
  }

  private minedBoulderTarget: { x: number; z: number } | null = null;

  private updateActivity(dt: number): void {
    const a = this.activity;
    if (!a) return;
    a.t += dt;
    if (a.kind === 'refill') {
      const want = dt * 0.1;
      if (a.target === 0) this.o2 = Math.min(1, this.o2 + want);
      else this.o2 = Math.min(1, this.o2 + this.base.takeO2(want * SUIT_O2_KG) / SUIT_O2_KG);
      if (this.o2 >= 1 || (a.target === 1 && this.base.o2 <= 0)) {
        this.activity = null;
        this.o2Warn = this.o2Warn.filter((l) => this.o2 * 100 <= l);
        this.emit({ type: 'suit.refilled' });
      }
      return;
    }
    if (a.t < a.duration) return;
    this.activity = null;
    if (a.kind === 'sample') {
      const s = this.samples.find((x) => x.id === a.target);
      if (!s || s.collected) return;
      s.collected = true;
      s.discovered = true;
      this.inventory[s.kind]++;
      const resource: ResourceKind = s.kind === 'rock' ? 'metal' : s.kind === 'ice' ? 'water' : 'regolith';
      const y = s.kind === 'rock' ? YIELD.rockSample : s.kind === 'ice' ? YIELD.iceSample : YIELD.regolithSample;
      const kg = this.base.addResource(resource, y);
      this.emit({ type: 'sample.collected', id: s.id, sample: s.kind, kg, resource });
    } else if (a.kind === 'boulder') {
      const t = this.minedBoulderTarget;
      if (t) this.minedBoulders.add(boulderKey(t.x, t.z));
      const kg = this.base.addResource('metal', YIELD.boulder);
      this.emit({ type: 'resource.gathered', resource: 'metal', kg, source: 'boulder' });
    } else if (a.kind === 'dig') {
      const kg = this.base.addResource('regolith', YIELD.dig);
      this.emit({ type: 'resource.gathered', resource: 'regolith', kg, source: 'dig' });
    }
  }

  cancelActivity(): void {
    this.activity = null;
  }

  private addFootprint(side: 0 | 1): void {
    const p = this.player;
    const off = side === 0 ? -0.12 : 0.12;
    this.footprints.push({ x: p.x + Math.cos(p.yaw) * off, z: p.z - Math.sin(p.yaw) * off, yaw: p.yaw, side });
    if (this.footprints.length > MAX_FOOTPRINTS) this.footprints.shift();
    this.footprintSerial++;
  }

  // ------------------------------------------------------------------ equipment & building

  /** Point a few metres in front of the player (build / deploy preview). */
  aimPoint(distance: number): { x: number; z: number } {
    const p = this.player;
    return { x: p.x + Math.sin(p.yaw) * distance, z: p.z + Math.cos(p.yaw) * distance };
  }

  canDeploy(kind: EquipmentKind): 'ok' | 'none' | 'tooClose' | 'slope' {
    if (this.equipment[kind] <= 0) return 'none';
    const a = this.aimPoint(1.6);
    if (Math.hypot(a.x - this.ship.x, a.z - this.ship.z) < 8) return 'tooClose';
    if (this.terrain.slopeAt(a.x, a.z, 0.6) > (20 * Math.PI) / 180) return 'slope';
    return 'ok';
  }

  deploy(kind: EquipmentKind): boolean {
    if (this.mode !== 'eva' || this.canDeploy(kind) !== 'ok') return false;
    const a = this.aimPoint(1.6);
    this.equipment[kind]--;
    this.placed.push({ kind, x: a.x, z: a.z, yaw: this.player.yaw, age: 0, reported: false });
    this.emit({ type: 'equipment.deployed', kind });
    return true;
  }

  private updateEquipment(p: PlacedEquipment, dt: number, env: SurfaceEnv): void {
    p.age += dt;
    if (p.reported) return;
    if (p.kind === 'seismometer' && p.age > 60) {
      p.reported = true;
      this.emit({ type: 'science.seismic' });
    }
    if (p.kind === 'reflector' && p.age > 45 && env.sun) {
      p.reported = true;
      this.emit({ type: 'science.reflector' });
    }
  }

  placementContext(): PlacementContext {
    return {
      terrain: this.terrain,
      ship: { x: this.ship.x, z: this.ship.z, r: 3.6 },
      obstacles: this.placed.map((e) => ({ x: e.x, z: e.z, r: 0.5 })),
    };
  }

  canBuild(kind: ModuleKind, x: number, z: number): PlaceResult {
    return this.base.canPlace(kind, x, z, this.placementContext());
  }

  build(kind: ModuleKind, x: number, z: number, yaw: number): PlaceResult {
    if (this.mode !== 'eva') return { ok: false, reason: 'far' };
    return this.base.place(kind, x, z, yaw, this.placementContext());
  }

  /** Exploration objectives (shown next to the base objectives). */
  explorationProgress(): { samples: number; equipment: number } {
    return { samples: this.samples.filter((s) => s.collected).length, equipment: this.placed.length };
  }

  // ------------------------------------------------------------------ persistence

  snapshot(): SurfaceSnapshot {
    const p = this.player;
    return {
      site: JSON.parse(JSON.stringify(this.site)) as LandingSite,
      ship: { ...this.ship },
      mode: this.mode,
      airlockTimer: this.airlockTimer,
      player: { ...p },
      o2: this.o2,
      o2Warn: [...this.o2Warn],
      failed: this.failed,
      samples: this.samples.map((s) => ({ ...s })),
      minedBoulders: [...this.minedBoulders],
      equipment: { ...this.equipment },
      placed: this.placed.map((e) => ({ ...e })),
      footprints: this.footprints.map((f) => ({ ...f })),
      inventory: { ...this.inventory },
      stepAcc: this.stepAcc,
      stepSide: this.stepSide,
      activity: this.activity ? { ...this.activity } : null,
      shade: this.shade,
      base: this.base.snapshot(),
      evaTime: this.evaTime,
    };
  }

  static fromSnapshot(s: SurfaceSnapshot): SurfaceSim {
    const sim = new SurfaceSim(s.site, s.ship);
    sim.mode = s.mode;
    sim.airlockTimer = s.airlockTimer;
    sim.player = { ...s.player };
    sim.o2 = s.o2;
    sim.o2Warn = [...s.o2Warn];
    sim.failed = s.failed;
    sim.samples = s.samples.map((x) => ({ ...x }));
    sim.minedBoulders = new Set(s.minedBoulders);
    sim.equipment = { ...s.equipment };
    sim.placed = s.placed.map((e) => ({ ...e }));
    sim.footprints = s.footprints.map((f) => ({ ...f }));
    sim.footprintSerial = sim.footprints.length;
    sim.inventory = { ...s.inventory };
    sim.stepAcc = s.stepAcc;
    sim.stepSide = s.stepSide;
    sim.activity = s.activity ? { ...s.activity } : null;
    sim.shade = s.shade;
    sim.base = BaseSim.fromSnapshot(s.base);
    sim.evaTime = s.evaTime;
    return sim;
  }
}

function boulderKey(x: number, z: number): string {
  return `${Math.round(x * 10)},${Math.round(z * 10)}`;
}

/** Deterministic sample points around the landing point: rocks, regolith and crater ice. */
export function generateSamplePoints(t: Terrain, sx: number, sz: number): SamplePoint[] {
  const out: SamplePoint[] = [];
  let id = 1;
  const ring = (x: number, z: number, r0: number, r1: number) => {
    const d = Math.hypot(x - sx, z - sz);
    return d >= r0 && d <= r1;
  };
  // Rocks: the biggest boulders 40–350 m away, spread out.
  const rocks = t
    .rocksIn(sx - 350, sz - 350, sx + 350, sz + 350, 0.8)
    .filter((r) => ring(r.x, r.z, 40, 350))
    .sort((a, b) => b.r - a.r);
  for (const r of rocks) {
    if (out.length >= 3) break;
    if (out.every((o) => Math.hypot(o.x - r.x, o.z - r.z) > 80)) {
      const a = Math.atan2(r.z - sz, r.x - sx);
      out.push({ id: id++, kind: 'rock', x: r.x - Math.cos(a) * (r.r + 0.8), z: r.z - Math.sin(a) * (r.r + 0.8), discovered: false, collected: false });
    }
  }
  // Fill missing rock samples on a deterministic spiral.
  for (let i = 0; out.length < 3; i++) {
    const a = i * 2.39996 + 0.5;
    out.push({ id: id++, kind: 'rock', x: sx + Math.cos(a) * (90 + i * 60), z: sz + Math.sin(a) * (90 + i * 60), discovered: false, collected: false });
  }
  // Regolith: bright patches on a spiral 60–300 m out.
  for (let i = 0; i < 3; i++) {
    const a = i * 2.09 + 1.1;
    const d = 60 + i * 90;
    out.push({ id: id++, kind: 'regolith', x: sx + Math.cos(a) * d, z: sz + Math.sin(a) * d, discovered: false, collected: false });
  }
  // Ice: floors of the two largest small craters 120–600 m away (cold, shadowed).
  const craters = [3, 2]
    .flatMap((k) => t.cratersIn(k, sx - 600, sz - 600, sx + 600, sz + 600))
    .filter((c) => ring(c.x, c.z, 120, 600) && c.r > 8)
    .sort((a, b) => b.r - a.r);
  for (const c of craters) {
    if (out.filter((o) => o.kind === 'ice').length >= 2) break;
    if (out.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 60)) out.push({ id: id++, kind: 'ice', x: c.x, z: c.z, discovered: false, collected: false });
  }
  for (let i = 0; out.filter((o) => o.kind === 'ice').length < 2; i++) {
    const a = i * 3.1 + 2.2;
    out.push({ id: id++, kind: 'ice', x: sx + Math.cos(a) * 260, z: sz + Math.sin(a) * 260, discovered: false, collected: false });
  }
  return out;
}
