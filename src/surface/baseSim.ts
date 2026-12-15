import type { Terrain } from '../lunar/terrain';
import {
  BASE_CAPACITY,
  BASE_GAME_MINUTES_PER_SECOND,
  BATTERY_KWH,
  CONSTRUCTION_POWER,
  CREW_O2_PER_MIN,
  CREW_WATER_PER_MIN,
  ELECTROLYSIS_WATER_PER_MIN,
  LIFE_SUPPORT_O2_CAPACITY,
  MODULES,
  O2_BASE_CAPACITY,
  O2_PER_WATER,
  SHIP_BATTERY_KWH,
  SHIP_POWER,
  STARTING_CARGO,
  STARTING_O2,
  STORAGE_CAPACITY,
  WATER_RECOVERY,
  WATER_TANK_CAPACITY,
  type ModuleKind,
  type ResourceKind,
} from './modules';

/**
 * Lunar base simulation (render-independent).
 *
 * A simple, consistent model:
 * - Power: production (ship 2 kW + solar when sunlit + generators) vs. demand (active
 *   modules + construction). A battery bank buffers the difference; when it is empty,
 *   loads are shed by priority (life support last).
 * - Dependencies: habitat needs active life support and O₂ in store; lab and dome need
 *   an active habitat; every consumer needs power; communications = a powered antenna.
 * - O₂/water cycle: the crew in the habitat uses O₂ and water, life support recovers
 *   85 % of the water, the O₂ plant electrolyses water into O₂ (16/18 by mass).
 * - Construction costs resources up front plus battery energy, then needs 2 kW while
 *   it progresses. Unpowered construction pauses.
 */
export type ModuleState = 'building' | 'active' | 'unpowered' | 'blocked' | 'idle';

export interface BaseModule {
  id: number;
  kind: ModuleKind;
  x: number;
  z: number;
  yaw: number;
  progress: number;
  state: ModuleState;
  /** Id of the module this one is connected to by tube/cable, −1 = the ship. */
  link: number;
}

export type ObjectiveId = 'habitat' | 'power' | 'lab' | 'comms';
export const OBJECTIVES: ObjectiveId[] = ['habitat', 'power', 'lab', 'comms'];

export type PlaceResult = { ok: true } | { ok: false; reason: 'slope' | 'overlap' | 'far' | 'disconnected' | 'resources' | 'energy' };

export type BaseWarning = 'powerDeficit' | 'o2Low' | 'waterLow' | 'habitatBlocked';

export type BaseEvent =
  | { type: 'base.placed'; kind: ModuleKind; id: number }
  | { type: 'base.built'; kind: ModuleKind; id: number }
  | { type: 'base.objective'; id: ObjectiveId }
  | { type: 'base.complete' }
  | { type: 'base.warning'; warning: BaseWarning }
  | { type: 'base.unpowered'; kind: ModuleKind };

export interface BaseSnapshot {
  modules: BaseModule[];
  resources: Record<ResourceKind, number>;
  o2: number;
  energy: number;
  nextId: number;
  objectives: Record<ObjectiveId, boolean>;
  powerOkTimer: number;
  labTime: number;
  complete: boolean;
  warnings: BaseWarning[];
}

export interface PowerBalance {
  production: number;
  demand: number;
  /** Demand that could not be served (kW). */
  shed: number;
  net: number;
  energy: number;
  energyCapacity: number;
}

export interface PlacementContext {
  terrain: Terrain;
  ship: { x: number; z: number; r: number };
  obstacles: { x: number; z: number; r: number }[];
}

const MAX_SLOPE = (12 * Math.PI) / 180;
const MAX_LINK = 25;
const MAX_RANGE = 300;
const POWER_OBJECTIVE_TIME = 20;
const LAB_OBJECTIVE_TIME = 30;

export class BaseSim {
  modules: BaseModule[] = [];
  resources: Record<ResourceKind, number> = { ...STARTING_CARGO };
  o2 = STARTING_O2;
  energy = SHIP_BATTERY_KWH;
  nextId = 1;
  sunlit = true;
  objectives: Record<ObjectiveId, boolean> = { habitat: false, power: false, lab: false, comms: false };
  powerOkTimer = 0;
  labTime = 0;
  complete = false;
  warnings: BaseWarning[] = [];
  private lastBalance: PowerBalance = { production: SHIP_POWER, demand: 0, shed: 0, net: SHIP_POWER, energy: this.energy, energyCapacity: SHIP_BATTERY_KWH };
  private events: BaseEvent[] = [];

  drainEvents(): BaseEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  private emit(e: BaseEvent): void {
    this.events.push(e);
  }

  count(kind: ModuleKind, builtOnly = true): number {
    return this.modules.filter((m) => m.kind === kind && (!builtOnly || m.progress >= 1)).length;
  }

  capacity(res: ResourceKind | 'o2' | 'energy'): number {
    switch (res) {
      case 'water':
        return BASE_CAPACITY + this.count('waterTank') * WATER_TANK_CAPACITY;
      case 'o2':
        return O2_BASE_CAPACITY + this.count('lifeSupport') * LIFE_SUPPORT_O2_CAPACITY;
      case 'energy':
        return SHIP_BATTERY_KWH + this.count('battery') * BATTERY_KWH;
      default:
        return BASE_CAPACITY + this.count('storage') * STORAGE_CAPACITY;
    }
  }

  /** Adds collected material (clamped to the storage capacity). Returns the amount stored. */
  addResource(res: ResourceKind, kg: number): number {
    const before = this.resources[res];
    this.resources[res] = Math.min(this.capacity(res), before + kg);
    return this.resources[res] - before;
  }

  /** Takes O₂ from the base store (suit refill). Returns the amount taken. */
  takeO2(kg: number): number {
    const t = Math.max(0, Math.min(kg, this.o2));
    this.o2 -= t;
    return t;
  }

  balance(): PowerBalance {
    return this.lastBalance;
  }

  isActive(kind: ModuleKind): boolean {
    return this.modules.some((m) => m.kind === kind && m.state === 'active');
  }

  commsEstablished(): boolean {
    return this.isActive('antenna');
  }

  // ------------------------------------------------------------------ placement

  canAfford(kind: ModuleKind): boolean {
    const d = MODULES[kind];
    return (Object.keys(d.cost) as ResourceKind[]).every((r) => this.resources[r] >= d.cost[r]);
  }

  canPlace(kind: ModuleKind, x: number, z: number, ctx: PlacementContext): PlaceResult {
    const d = MODULES[kind];
    // Slope over the footprint.
    const t = ctx.terrain;
    const hc = t.height(x, z);
    let maxSlope = 0;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const h = t.height(x + Math.cos(a) * d.radius, z + Math.sin(a) * d.radius, true);
      maxSlope = Math.max(maxSlope, Math.atan(Math.abs(h - hc) / d.radius));
    }
    if (maxSlope > MAX_SLOPE) return { ok: false, reason: 'slope' };
    const ds = Math.hypot(x - ctx.ship.x, z - ctx.ship.z);
    if (ds > MAX_RANGE) return { ok: false, reason: 'far' };
    if (ds < ctx.ship.r + d.radius + 1) return { ok: false, reason: 'overlap' };
    for (const m of this.modules) {
      if (Math.hypot(x - m.x, z - m.z) < MODULES[m.kind].radius + d.radius + 1) return { ok: false, reason: 'overlap' };
    }
    for (const o of ctx.obstacles) {
      if (Math.hypot(x - o.x, z - o.z) < o.r + d.radius + 0.5) return { ok: false, reason: 'overlap' };
    }
    if (this.linkFor(x, z, d.radius, ctx) === null) return { ok: false, reason: 'disconnected' };
    if (!this.canAfford(kind)) return { ok: false, reason: 'resources' };
    if (this.energy < d.energy) return { ok: false, reason: 'energy' };
    return { ok: true };
  }

  /** Nearest module (or −1 for the ship) within cable/tube reach, or null. */
  private linkFor(x: number, z: number, r: number, ctx: PlacementContext): number | null {
    let best: number | null = null;
    let bestD = Infinity;
    const dShip = Math.hypot(x - ctx.ship.x, z - ctx.ship.z) - ctx.ship.r - r;
    if (dShip <= MAX_LINK) {
      best = -1;
      bestD = dShip;
    }
    for (const m of this.modules) {
      const d = Math.hypot(x - m.x, z - m.z) - MODULES[m.kind].radius - r;
      if (d <= MAX_LINK && d < bestD) {
        best = m.id;
        bestD = d;
      }
    }
    return best;
  }

  place(kind: ModuleKind, x: number, z: number, yaw: number, ctx: PlacementContext): PlaceResult {
    const res = this.canPlace(kind, x, z, ctx);
    if (!res.ok) return res;
    const d = MODULES[kind];
    for (const r of Object.keys(d.cost) as ResourceKind[]) this.resources[r] -= d.cost[r];
    this.energy -= d.energy;
    const m: BaseModule = { id: this.nextId++, kind, x, z, yaw, progress: 0, state: 'building', link: this.linkFor(x, z, d.radius, ctx) ?? -1 };
    this.modules.push(m);
    this.emit({ type: 'base.placed', kind, id: m.id });
    return res;
  }

  // ------------------------------------------------------------------ update

  update(dt: number, sunlit: boolean): void {
    this.sunlit = sunlit;
    const minutes = dt * BASE_GAME_MINUTES_PER_SECOND;
    const hours = minutes / 60;

    // 1. Dependencies (resolved in order so chains work in one tick).
    const built = this.modules.filter((m) => m.progress >= 1);
    const wanting = new Set<BaseModule>();
    const order: ModuleKind[] = ['powerGen', 'solar', 'battery', 'storage', 'waterTank', 'lifeSupport', 'oxygen', 'antenna', 'habitat', 'lab', 'dome'];
    const prevActive = new Set(this.modules.filter((m) => m.state === 'active').map((m) => m.kind));
    const ok = new Set<ModuleKind>();
    for (const kind of order) {
      for (const m of built.filter((b) => b.kind === kind)) {
        const d = MODULES[kind];
        let blocked = d.requires.some((r) => !ok.has(r));
        if (kind === 'habitat' && this.o2 <= 0) blocked = true;
        if (blocked) {
          m.state = 'blocked';
        } else {
          wanting.add(m);
          ok.add(kind); // tentatively; power allocation may still shed it
        }
      }
    }

    // 2. Power allocation by priority.
    const solarKw = sunlit ? MODULES.solar.power : 0;
    let production = SHIP_POWER;
    for (const m of built) {
      if (m.kind === 'solar') production += solarKw;
      if (m.kind === 'powerGen') production += MODULES.powerGen.power;
    }
    type Load = { m: BaseModule; kw: number; prio: number };
    const loads: Load[] = [];
    for (const m of wanting) {
      const p = MODULES[m.kind].power;
      if (p < 0) loads.push({ m, kw: -p, prio: MODULES[m.kind].priority });
    }
    for (const m of this.modules) {
      if (m.progress < 1) loads.push({ m, kw: CONSTRUCTION_POWER, prio: 5 });
    }
    loads.sort((a, b) => b.prio - a.prio);
    const discharge = this.energy > 0.001 ? 40 : 0;
    let available = production + discharge;
    let demand = 0;
    let shed = 0;
    const served = new Set<BaseModule>();
    for (const l of loads) {
      if (l.kw <= available + 1e-9) {
        available -= l.kw;
        demand += l.kw;
        served.add(l.m);
      } else {
        shed += l.kw;
      }
    }
    for (const m of wanting) {
      const p = MODULES[m.kind].power;
      if (p >= 0 || served.has(m)) m.state = 'active';
      else {
        m.state = 'unpowered';
        if (prevActive.has(m.kind)) this.emit({ type: 'base.unpowered', kind: m.kind });
      }
    }
    // A consumer that depends on a shed module is blocked too (e.g. lab without habitat).
    for (const m of built) {
      if (m.state === 'active' && MODULES[m.kind].requires.some((r) => !this.isActive(r))) m.state = 'blocked';
    }
    const net = production - demand;
    this.energy = Math.max(0, Math.min(this.capacity('energy'), this.energy + net * hours));
    this.lastBalance = { production, demand: demand + shed, shed, net: production - demand - shed, energy: this.energy, energyCapacity: this.capacity('energy') };

    // 3. Construction.
    for (const m of this.modules) {
      if (m.progress >= 1) continue;
      m.state = 'building';
      if (served.has(m)) {
        m.progress = Math.min(1, m.progress + dt / MODULES[m.kind].buildTime);
        if (m.progress >= 1) {
          m.state = 'idle';
          this.emit({ type: 'base.built', kind: m.kind, id: m.id });
        }
      }
    }

    // 4. O₂ / water cycle.
    if (this.isActive('habitat')) {
      this.o2 = Math.max(0, this.o2 - CREW_O2_PER_MIN * minutes);
      const recovery = this.isActive('lifeSupport') ? WATER_RECOVERY : 0;
      this.resources.water = Math.max(0, this.resources.water - CREW_WATER_PER_MIN * (1 - recovery) * minutes);
    }
    const o2Cap = this.capacity('o2');
    for (const m of this.modules) {
      if (m.kind !== 'oxygen' || m.state !== 'active') continue;
      const w = Math.min(ELECTROLYSIS_WATER_PER_MIN * minutes, this.resources.water, Math.max(0, (o2Cap - this.o2) / O2_PER_WATER));
      this.resources.water -= w;
      this.o2 += w * O2_PER_WATER;
    }
    this.o2 = Math.min(this.o2, o2Cap);

    // 5. Objectives.
    const hab = this.isActive('habitat');
    if (!this.objectives.habitat && this.count('habitat') > 0) this.reach('habitat');
    const powerOk = hab && shed === 0 && (net >= 0 || this.energy > 0.2 * this.capacity('energy'));
    this.powerOkTimer = powerOk ? this.powerOkTimer + dt : 0;
    if (!this.objectives.power && this.powerOkTimer >= POWER_OBJECTIVE_TIME) this.reach('power');
    if (this.isActive('lab')) this.labTime += dt;
    if (!this.objectives.lab && this.labTime >= LAB_OBJECTIVE_TIME) this.reach('lab');
    if (!this.objectives.comms && this.commsEstablished()) this.reach('comms');
    if (!this.complete && OBJECTIVES.every((o) => this.objectives[o])) {
      this.complete = true;
      this.emit({ type: 'base.complete' });
    }

    // 6. Warnings (emitted when a condition starts).
    const now: BaseWarning[] = [];
    if (shed > 0 || (net < 0 && this.energy < 0.1 * this.capacity('energy'))) now.push('powerDeficit');
    if (this.count('habitat') > 0 && this.o2 < 0.2 * Math.min(o2Cap, 40)) now.push('o2Low');
    if (this.count('habitat') > 0 && this.resources.water < 15) now.push('waterLow');
    if (this.modules.some((m) => m.kind === 'habitat' && m.state === 'blocked')) now.push('habitatBlocked');
    for (const w of now) if (!this.warnings.includes(w)) this.emit({ type: 'base.warning', warning: w });
    this.warnings = now;
  }

  private reach(id: ObjectiveId): void {
    this.objectives[id] = true;
    this.emit({ type: 'base.objective', id });
  }

  snapshot(): BaseSnapshot {
    return {
      modules: this.modules.map((m) => ({ ...m })),
      resources: { ...this.resources },
      o2: this.o2,
      energy: this.energy,
      nextId: this.nextId,
      objectives: { ...this.objectives },
      powerOkTimer: this.powerOkTimer,
      labTime: this.labTime,
      complete: this.complete,
      warnings: [...this.warnings],
    };
  }

  static fromSnapshot(s: BaseSnapshot): BaseSim {
    const b = new BaseSim();
    b.modules = s.modules.map((m) => ({ ...m }));
    b.resources = { ...s.resources };
    b.o2 = s.o2;
    b.energy = s.energy;
    b.nextId = s.nextId;
    b.objectives = { ...s.objectives };
    b.powerOkTimer = s.powerOkTimer;
    b.labTime = s.labTime;
    b.complete = s.complete;
    b.warnings = [...s.warnings];
    return b;
  }
}
