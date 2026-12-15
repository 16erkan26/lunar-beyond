import { G0 } from '../physics/constants';

export interface EngineDefinition {
  /** Number of engines on the stage (visual + plume count). */
  count: number;
  /** Total vacuum thrust of all engines (N). */
  thrustVac: number;
  /** Vacuum specific impulse (s). */
  ispVac: number;
  /** Sea-level specific impulse (s). */
  ispSL: number;
  /** Throttle response (fraction of full thrust per second). */
  spoolRate: number;
  /** Nozzle exit radius (m) — visual and plume sizing. */
  nozzleRadius: number;
  /** Nozzle length (m). */
  nozzleLength: number;
}

export interface StageDefinition {
  id: string;
  /** i18n key for the stage name. */
  nameKey: 'stage.booster' | 'stage.second' | 'stage.third' | 'stage.service';
  dryMass: number;
  propellantMass: number;
  /** Body length including interstage, excluding nozzles (m). */
  length: number;
  diameter: number;
  engine: EngineDefinition;
}

export interface PayloadDefinition {
  nameKey: 'payload.spacecraft';
  mass: number;
  length: number;
  diameter: number;
}

export interface VehicleDefinition {
  id: string;
  /** Bottom → top. */
  stages: StageDefinition[];
  payload: PayloadDefinition;
  /** Axial drag coefficient of the stack. */
  dragCoefficient: number;
}

/** Mass flow at full throttle (kg/s), constant with ambient pressure. */
export function massFlowMax(e: EngineDefinition): number {
  return e.thrustVac / (e.ispVac * G0);
}

/** Thrust at full throttle for a given ambient pressure ratio (0 = vacuum, 1 = sea level). */
export function thrustAtPressure(e: EngineDefinition, pressureRatio: number): number {
  const mdot = massFlowMax(e);
  const isp = e.ispVac - (e.ispVac - e.ispSL) * pressureRatio;
  return mdot * isp * G0;
}

/** Visual length of a stage including its nozzles. */
export function stageTotalLength(s: StageDefinition): number {
  return s.length + s.engine.nozzleLength;
}

/**
 * "Selene-3": a generic three-stage heavy launcher carrying the Selene spacecraft.
 * Stage 3 performs the translunar injection (TLI). The spacecraft's service module is
 * modelled as a fourth, small "stage" (its own propellant and engine) used for course
 * corrections, lunar orbit insertion and (Phase 3) the powered descent: the whole
 * spacecraft lands on the service module's legs. It cannot be jettisoned.
 */
export const SELENE_3: VehicleDefinition = {
  id: 'selene-3',
  dragCoefficient: 0.42,
  stages: [
    {
      id: 's1',
      nameKey: 'stage.booster',
      dryMass: 24_000,
      propellantMass: 520_000,
      length: 40,
      diameter: 3.7,
      engine: {
        count: 5,
        thrustVac: 12_000_000,
        ispVac: 311,
        ispSL: 282,
        spoolRate: 0.6,
        nozzleRadius: 0.55,
        nozzleLength: 1.9,
      },
    },
    {
      id: 's2',
      nameKey: 'stage.second',
      dryMass: 5_200,
      propellantMass: 250_000,
      length: 14,
      diameter: 3.7,
      engine: {
        count: 1,
        thrustVac: 2_800_000,
        ispVac: 348,
        ispSL: 200,
        spoolRate: 0.8,
        nozzleRadius: 1.05,
        nozzleLength: 2.6,
      },
    },
    {
      id: 's3',
      nameKey: 'stage.third',
      dryMass: 3_900,
      propellantMass: 44_000,
      length: 9,
      diameter: 3.7,
      engine: {
        count: 1,
        thrustVac: 400_000,
        ispVac: 450,
        ispSL: 150,
        spoolRate: 1,
        nozzleRadius: 0.6,
        nozzleLength: 1.6,
      },
    },
    {
      id: 'sm',
      nameKey: 'stage.service',
      // Phase 3: service + descent module (LOX/LH2, throttleable, landing legs; boil-off
      // ignored). Δv ≈ 3.2 km/s with the capsule: corrections + LOI (~0.9) + descent
      // (~2.0) + margin.
      dryMass: 2_600,
      propellantMass: 7_700,
      length: 3.6,
      diameter: 3.7,
      engine: {
        count: 1,
        thrustVac: 45_000,
        ispVac: 450,
        ispSL: 120,
        spoolRate: 2,
        nozzleRadius: 0.5,
        nozzleLength: 1.2,
      },
    },
  ],
  payload: {
    nameKey: 'payload.spacecraft',
    mass: 4_500,
    length: 8.4,
    diameter: 3.7,
  },
};

const REGISTRY: Record<string, VehicleDefinition> = { [SELENE_3.id]: SELENE_3 };

export function getVehicleDefinition(id: string): VehicleDefinition | undefined {
  return REGISTRY[id];
}
