/**
 * Base module catalogue (Phase 3). Costs, build times and flows are game-scale values,
 * chosen for a playable session; see the README ("Üs modeli").
 *
 * Units: resources in kg, power in kW, energy in kWh, times in real seconds.
 * Resource flows use BASE_GAME_MINUTES_PER_SECOND: one real second of play advances the
 * base economy by one game minute (energy, O₂ and water bookkeeping).
 */
export type ModuleKind =
  | 'habitat'
  | 'powerGen'
  | 'solar'
  | 'battery'
  | 'lifeSupport'
  | 'oxygen'
  | 'waterTank'
  | 'lab'
  | 'antenna'
  | 'storage'
  | 'dome';

export type ResourceKind = 'regolith' | 'metal' | 'water';

export interface ModuleDef {
  kind: ModuleKind;
  /** Footprint radius (m). */
  radius: number;
  height: number;
  cost: Record<ResourceKind, number>;
  /** Battery energy consumed to start construction (kWh). */
  energy: number;
  buildTime: number;
  /** Constant power: + production, − consumption (kW). Solar is scaled by sunlight. */
  power: number;
  /** Load-shedding priority when power runs short: higher survives longer. */
  priority: number;
  /** Modules that must be active for this one to work. */
  requires: ModuleKind[];
}

export const BASE_GAME_MINUTES_PER_SECOND = 1;

export const MODULES: Record<ModuleKind, ModuleDef> = {
  habitat: { kind: 'habitat', radius: 3.2, height: 3.4, cost: { regolith: 120, metal: 80, water: 0 }, energy: 4, buildTime: 40, power: -3, priority: 8, requires: ['lifeSupport'] },
  powerGen: { kind: 'powerGen', radius: 1.8, height: 2.6, cost: { regolith: 40, metal: 120, water: 0 }, energy: 2, buildTime: 45, power: 8, priority: 10, requires: [] },
  solar: { kind: 'solar', radius: 2.6, height: 2.4, cost: { regolith: 0, metal: 40, water: 0 }, energy: 0, buildTime: 20, power: 6, priority: 10, requires: [] },
  battery: { kind: 'battery', radius: 1.4, height: 1.6, cost: { regolith: 0, metal: 50, water: 0 }, energy: 0, buildTime: 15, power: 0, priority: 10, requires: [] },
  lifeSupport: { kind: 'lifeSupport', radius: 2.0, height: 2.4, cost: { regolith: 20, metal: 70, water: 20 }, energy: 2, buildTime: 30, power: -2, priority: 9, requires: [] },
  oxygen: { kind: 'oxygen', radius: 1.8, height: 2.2, cost: { regolith: 20, metal: 60, water: 0 }, energy: 2, buildTime: 30, power: -3, priority: 6, requires: [] },
  waterTank: { kind: 'waterTank', radius: 1.8, height: 2.6, cost: { regolith: 30, metal: 40, water: 0 }, energy: 0, buildTime: 20, power: 0, priority: 10, requires: [] },
  lab: { kind: 'lab', radius: 2.6, height: 3.0, cost: { regolith: 60, metal: 90, water: 10 }, energy: 3, buildTime: 45, power: -4, priority: 4, requires: ['habitat'] },
  antenna: { kind: 'antenna', radius: 1.5, height: 6.0, cost: { regolith: 0, metal: 60, water: 0 }, energy: 1, buildTime: 25, power: -1, priority: 7, requires: [] },
  storage: { kind: 'storage', radius: 2.2, height: 2.2, cost: { regolith: 60, metal: 30, water: 0 }, energy: 0, buildTime: 20, power: 0, priority: 10, requires: [] },
  dome: { kind: 'dome', radius: 2.4, height: 2.6, cost: { regolith: 80, metal: 50, water: 0 }, energy: 1, buildTime: 35, power: -1, priority: 3, requires: ['habitat'] },
};

export const MODULE_ORDER: ModuleKind[] = [
  'solar',
  'battery',
  'powerGen',
  'lifeSupport',
  'habitat',
  'oxygen',
  'waterTank',
  'lab',
  'antenna',
  'storage',
  'dome',
];

/** Power drawn by a module under construction (kW). */
export const CONSTRUCTION_POWER = 2;
/** Ship's own power supply available to the base (fuel cells / panels, kW). */
export const SHIP_POWER = 2;
/** Ship battery and cargo capacities. */
export const SHIP_BATTERY_KWH = 12;
export const BATTERY_KWH = 40;
export const BASE_CAPACITY = 400;
export const STORAGE_CAPACITY = 500;
export const WATER_TANK_CAPACITY = 300;
export const O2_BASE_CAPACITY = 20;
export const LIFE_SUPPORT_O2_CAPACITY = 120;

/** Crew metabolism inside the habitat (kg per game minute). */
export const CREW_O2_PER_MIN = 0.0006 * 60;
export const CREW_WATER_PER_MIN = 0.002 * 60;
/** Life support recovers this share of the water used. */
export const WATER_RECOVERY = 0.85;
/** Electrolysis: water in → O₂ out (kg per game minute, mass ratio 16/18). */
export const ELECTROLYSIS_WATER_PER_MIN = 0.006 * 60;
export const O2_PER_WATER = 16 / 18;

/** Starting cargo carried by the lander (kg). */
export const STARTING_CARGO: Record<ResourceKind, number> = { regolith: 40, metal: 320, water: 80 };
/** O₂ transferred from the ship to the base store at the start (kg). */
export const STARTING_O2 = 12;
/** Resource yields of surface work (kg). */
export const YIELD = { dig: 30, boulder: 25, rockSample: 40, regolithSample: 50, iceSample: 80 } as const;
