import { EARTH_RADIUS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import type { StageDefinition, VehicleDefinition } from './definitions';

export interface DebrisSnapshot {
  id: number;
  stageIndex: number;
  propellant: number;
  r: [number, number, number];
  v: [number, number, number];
  attitude: number;
  spin: number;
  age: number;
}

/** A separated stage: an independent ballistic body with its own trajectory. */
export class Debris {
  prevR: Vec3;
  alive = true;

  constructor(
    readonly id: number,
    readonly stageIndex: number,
    readonly def: StageDefinition,
    public propellant: number,
    public r: Vec3,
    public v: Vec3,
    public attitude: number,
    /** Tumble rate (rad/s). */
    public spin: number,
    public age = 0,
  ) {
    this.prevR = r;
  }

  mass(): number {
    return this.def.dryMass + this.propellant;
  }

  altitude(): number {
    return this.r.length() - EARTH_RADIUS;
  }

  /** Tumbling body: use a broadside-ish drag area. */
  dragArea(): number {
    return this.def.diameter * this.def.length * 0.5;
  }

  snapshot(): DebrisSnapshot {
    return {
      id: this.id,
      stageIndex: this.stageIndex,
      propellant: this.propellant,
      r: this.r.toArray(),
      v: this.v.toArray(),
      attitude: this.attitude,
      spin: this.spin,
      age: this.age,
    };
  }

  static fromSnapshot(def: VehicleDefinition, s: DebrisSnapshot): Debris {
    const sd = def.stages[s.stageIndex];
    if (!sd) throw new Error(`Unknown stage index ${s.stageIndex}`);
    return new Debris(s.id, s.stageIndex, sd, s.propellant, Vec3.fromArray(s.r), Vec3.fromArray(s.v), s.attitude, s.spin, s.age);
  }
}
