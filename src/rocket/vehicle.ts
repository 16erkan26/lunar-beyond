import { EARTH_RADIUS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import {
  massFlowMax,
  stageTotalLength,
  thrustAtPressure,
  type StageDefinition,
  type VehicleDefinition,
} from './definitions';
import { EngineState, type EngineSnapshot } from './engine';

export type GuidanceMode = 'program' | 'manual';

export interface StageRuntime {
  /** Index of the stage in the vehicle definition (0 = first stage). */
  index: number;
  def: StageDefinition;
  propellant: number;
  engine: EngineState;
}

export interface StageSnapshot {
  index: number;
  propellant: number;
  engine: EngineSnapshot;
}

export interface VehicleSnapshot {
  r: [number, number, number];
  v: [number, number, number];
  attitude: number;
  attitudeRate: number;
  guidance: GuidanceMode;
  throttle: number;
  pitchInput: number;
  clamped: boolean;
  onGround: boolean;
  destroyed: boolean;
  pendingIgnition: number | null;
  stages: StageSnapshot[];
}

/** Launch pad position: on the equator, Earth-centred frame with +Y up at the pad and +X downrange. */
export const PAD_POSITION = new Vec3(0, EARTH_RADIUS, 0);

/**
 * The flying vehicle. Its reference point `r` is the base (nozzle exit plane) of the
 * currently active (lowest) stage. Flight is restricted to the X–Y plane (the Moon's orbit lies in it too);
 * attitude is the inertial angle of the vehicle axis measured from +Y toward +X.
 */
export class Vehicle {
  stages: StageRuntime[];
  r: Vec3 = PAD_POSITION;
  v: Vec3 = Vec3.ZERO;
  /** Position at the start of the last fixed step, for render interpolation. */
  prevR: Vec3 = PAD_POSITION;
  attitude = 0;
  attitudeRate = 0;
  guidance: GuidanceMode = 'program';
  /** Commanded throttle 0..1. */
  throttle = 1;
  /** Continuous pitch input -1..1 (manual guidance). */
  pitchInput = 0;
  clamped = true;
  onGround = true;
  destroyed = false;
  /** Seconds until the next stage ignites after separation, or null. */
  pendingIgnition: number | null = null;
  /**
   * Specific force (non-gravitational acceleration: thrust, drag, ground/clamp reaction)
   * in the inertial frame, m/s². This is what the crew feels; zero in free fall.
   * Derived each step, not persisted.
   */
  specificForce: Vec3 = Vec3.ZERO;

  constructor(readonly def: VehicleDefinition) {
    this.stages = def.stages.map((s, i) => ({
      index: i,
      def: s,
      propellant: s.propellantMass,
      engine: new EngineState(),
    }));
  }

  get active(): StageRuntime | undefined {
    return this.stages[0];
  }

  mass(): number {
    let m = this.def.payload.mass;
    for (const s of this.stages) m += s.def.dryMass + s.propellant;
    return m;
  }

  /** Overall stack length from the active stage's nozzle exit to the nose. */
  length(): number {
    let l = this.def.payload.length;
    this.stages.forEach((s, i) => {
      l += i === 0 ? stageTotalLength(s.def) : s.def.length;
    });
    return l;
  }

  maxDiameter(): number {
    return Math.max(this.def.payload.diameter, ...this.stages.map((s) => s.def.diameter));
  }

  crossSection(): number {
    const d = this.maxDiameter();
    return Math.PI * (d / 2) * (d / 2);
  }

  altitude(): number {
    return this.r.length() - EARTH_RADIUS;
  }

  up(): Vec3 {
    return this.r.normalize();
  }

  /** Unit thrust axis in the inertial frame. */
  axis(): Vec3 {
    return new Vec3(Math.sin(this.attitude), Math.cos(this.attitude), 0);
  }

  /** Angle of the local vertical, measured like `attitude`. */
  localVerticalAngle(r: Vec3 = this.r): number {
    return Math.atan2(r.x, r.y);
  }

  /** Pitch from local vertical toward downrange (rad). */
  pitch(): number {
    return this.attitude - this.localVerticalAngle();
  }

  /** Current actual thrust (N). */
  thrust(pressureRatio: number): number {
    const s = this.active;
    if (!s || !s.engine.isBurning || s.propellant <= 0) return 0;
    return s.engine.level * thrustAtPressure(s.def.engine, pressureRatio);
  }

  /** Current propellant mass flow (kg/s). */
  massFlow(): number {
    const s = this.active;
    if (!s || !s.engine.isBurning || s.propellant <= 0) return 0;
    return s.engine.level * massFlowMax(s.def.engine);
  }

  snapshot(): VehicleSnapshot {
    return {
      r: this.r.toArray(),
      v: this.v.toArray(),
      attitude: this.attitude,
      attitudeRate: this.attitudeRate,
      guidance: this.guidance,
      throttle: this.throttle,
      pitchInput: this.pitchInput,
      clamped: this.clamped,
      onGround: this.onGround,
      destroyed: this.destroyed,
      pendingIgnition: this.pendingIgnition,
      stages: this.stages.map((s) => ({
        index: s.index,
        propellant: s.propellant,
        engine: s.engine.snapshot(),
      })),
    };
  }

  static fromSnapshot(def: VehicleDefinition, s: VehicleSnapshot): Vehicle {
    const v = new Vehicle(def);
    v.r = Vec3.fromArray(s.r);
    v.prevR = v.r;
    v.v = Vec3.fromArray(s.v);
    v.attitude = s.attitude;
    v.attitudeRate = s.attitudeRate;
    v.guidance = s.guidance;
    v.throttle = s.throttle;
    v.pitchInput = s.pitchInput;
    v.clamped = s.clamped;
    v.onGround = s.onGround;
    v.destroyed = s.destroyed;
    v.pendingIgnition = s.pendingIgnition;
    v.stages = s.stages.map((ss) => {
      const sd = def.stages[ss.index];
      if (!sd) throw new Error(`Unknown stage index ${ss.index}`);
      return {
        index: ss.index,
        def: sd,
        propellant: ss.propellant,
        engine: EngineState.fromSnapshot(ss.engine),
      };
    });
    return v;
  }
}
