/**
 * Global, fixed configuration values. Nothing here is player-adjustable.
 */

/** Translunar coast compression: ~3 in-game days are played in 20 real minutes. */
export const TRANSLUNAR_GAME_SECONDS = 3 * 24 * 3600;
export const TRANSLUNAR_REAL_SECONDS = 20 * 60;
/** = 216 simulated seconds per real second. The player cannot change this. */
export const TRANSLUNAR_TIME_SCALE = TRANSLUNAR_GAME_SECONDS / TRANSLUNAR_REAL_SECONDS;

export const CONFIG = Object.freeze({
  sim: {
    /** Fixed simulation step (seconds). */
    fixedDt: 1 / 120,
    /** Maximum fixed steps per rendered frame (spiral-of-death guard). */
    maxStepsPerFrame: 24,
    /** Largest real frame delta accepted (seconds); longer gaps are clamped. */
    maxFrameDelta: 0.1,
  },
  prep: {
    fuelingDuration: 8,
    systemsCheckDuration: 3,
    armRetractDuration: 4,
  },
  countdown: {
    start: 10,
    delugeAt: 5,
    ignitionAt: 3,
  },
  deluge: {
    rampUpRate: 0.8,
    rampDownRate: 0.35,
    /** Seconds after liftoff before the valves close. */
    shutoffDelayAfterLiftoff: 14,
  },
  engine: {
    ambientTempC: 15,
    /** Equilibrium temperature rise at 100% thrust (°C). */
    fullThrustTempRiseC: 1000,
    thermalTimeConstant: 25,
    warningTempC: 940,
    damageTempC: 960,
    /** Health loss per second per °C above damage threshold. */
    damagePerDegreeSecond: 0.006 / 55,
    ignitionDuration: 1.2,
    /** A failed engine can be restarted once it is below this temperature (°C). */
    repairMaxTempC: 300,
    /** Health a restarted engine comes back with. */
    repairHealth: 0.4,
  },
  flight: {
    spaceAltitude: 100_000,
    orbitPeriapsis: 140_000,
    crashSpeed: 10,
    fuelLowFraction: 0.1,
    stagingIgnitionDelay: 1.4,
    separationImpulse: 1.2,
    pitchRateMax: (3 * Math.PI) / 180,
    insufficientThrustDelay: 2.5,
  },
  /** Simulation is persisted automatically at these events (plus on app backgrounding). */
  autosaveEvents: [
    'prep.complete',
    'stage.separated',
    'space.reached',
    'orbit.achieved',
    'voyage.parkingOrbit',
    'tli.complete',
    'course.corrected',
    'systems.repaired',
    'soi.enter',
    'approach.checklistComplete',
    'approach.arrived',
    'loi.complete',
    'descent.start',
  ] as const,
  /** Periodic autosave while flying (real seconds), so a long coast is never lost. */
  autosaveInterval: 60,
});

/**
 * Automatic braking above 4 km runs slightly faster than real time (Phase 3); the final
 * approach, every manual phase and the surface are always real time.
 */
export const BRAKING_TIME_SCALE = 3;

/** Time regimes: real time, or a fixed compression (not player-adjustable). */
export type TimeRegime = 'realtime' | 'translunarCoast' | 'brakingFast';

export function timeScaleFor(regime: TimeRegime): number {
  if (regime === 'translunarCoast') return TRANSLUNAR_TIME_SCALE;
  if (regime === 'brakingFast') return BRAKING_TIME_SCALE;
  return 1;
}

export const BUILD_VERSION = '0.5.3';
