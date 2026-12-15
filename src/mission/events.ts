import type { ApEvent } from '../lunar/landingAutopilot';
import type { LanderControl, LanderEvent } from '../lunar/landerSim';
import type { SystemsEvent } from './shipSystems';

export type LandingMethod = 'manual' | 'auto';

/** Everything noteworthy that the simulation reports. Consumed by copilot, audio, UI and autosave. */
export type SimEvent =
  | { type: 'prep.start' }
  | { type: 'prep.step'; step: 'systems' | 'armRetract' }
  | { type: 'prep.complete' }
  | { type: 'countdown.start' }
  | { type: 'countdown.tick'; t: number }
  | { type: 'countdown.abort' }
  | { type: 'deluge.on' }
  | { type: 'engine.ignition'; stage: number; onPad: boolean }
  | { type: 'engine.running'; stage: number }
  | { type: 'engine.shutdown'; stage: number }
  | { type: 'clamps.release' }
  | { type: 'liftoff' }
  | { type: 'liftoff.insufficient'; twr: number }
  | { type: 'maxq'; q: number }
  | { type: 'fuel.low'; stage: number }
  | { type: 'stage.empty'; stage: number }
  | { type: 'stage.separated'; stage: number; debrisId: number }
  | { type: 'engine.tempWarning'; stage: number; temperature: number }
  | { type: 'engine.failed'; stage: number }
  | { type: 'engine.repaired'; stage: number }
  | { type: 'engine.repairTooHot'; stage: number; temperature: number }
  | { type: 'space.reached' }
  | { type: 'orbit.achieved'; apoapsisKm: number; periapsisKm: number }
  | { type: 'debris.impact'; debrisId: number }
  | { type: 'vehicle.touchdown' }
  | { type: 'vehicle.destroyed'; speed: number }
  // ---- Phase 2: translunar journey
  | { type: 'voyage.parkingOrbit' }
  | { type: 'tli.windowSoon'; seconds: number }
  | { type: 'tli.windowOpen' }
  | { type: 'tli.windowMissed' }
  | { type: 'tli.start'; onWindow: boolean }
  | { type: 'tli.complete'; apoapsisKm: number }
  | { type: 'tli.aborted' }
  | { type: 'voyage.disturbance'; dv: number }
  | { type: 'course.deviation'; n: number; deviationKm: number; dv: number }
  | { type: 'course.corrected'; n: number; deviationKm: number }
  | { type: 'soi.enter' }
  | { type: 'approach.prep' }
  | { type: 'approach.systemsTest'; passed: boolean }
  | { type: 'approach.checklistComplete' }
  | { type: 'approach.arrived'; distanceKm: number }
  // ---- Phase 3: lunar orbit insertion, descent and landing
  | { type: 'loi.windowSoon'; seconds: number; dv: number }
  | { type: 'loi.start'; dv: number }
  | { type: 'loi.missed' }
  | { type: 'loi.aborted' }
  | { type: 'loi.fuelOut' }
  | { type: 'loi.complete'; periKm: number; apoKm: number }
  | { type: 'lunar.escape' }
  | { type: 'descent.start'; site: number; method: LandingMethod }
  | LanderEvent
  | ApEvent
  | SystemsEvent;

export type AttitudeMode = 'program' | 'manual';

export type SimCommand =
  | { type: 'setThrottle'; value: number }
  | { type: 'adjustThrottle'; delta: number }
  | { type: 'stage' }
  | { type: 'startCountdown' }
  | { type: 'abort' }
  | { type: 'pitchInput'; value: number }
  | { type: 'guidance'; mode: AttitudeMode }
  // ---- Phase 2
  /** Ignite toward the current burn target at a safe throttle. */
  | { type: 'burn' }
  | { type: 'cutoff' }
  | { type: 'systemsTest' }
  | { type: 'repairCoolant' }
  /** Restarts a failed engine of the active stage once it has cooled. */
  | { type: 'repairEngine' }
  // ---- Phase 3
  | { type: 'startDescent'; site: number; method: LandingMethod }
  | { type: 'landerInput'; throttle: number; pitch: number; roll: number; yaw: number }
  | { type: 'landerControl'; mode: LanderControl }
  | { type: 'landerGear'; deployed: boolean }
  | { type: 'landerSas'; on: boolean };
