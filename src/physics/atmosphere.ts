import {
  ATMOSPHERE_SCALE_HEIGHT,
  ATMOSPHERE_TOP,
  SEA_LEVEL_DENSITY,
  SEA_LEVEL_PRESSURE,
} from './constants';

export interface AtmosphereSample {
  /** kg/m³ */
  density: number;
  /** Pa */
  pressure: number;
  /** pressure / sea-level pressure, 0..1 */
  pressureRatio: number;
}

const VACUUM: AtmosphereSample = Object.freeze({ density: 0, pressure: 0, pressureRatio: 0 });

/**
 * Exponential isothermal atmosphere. Smoothly blended to zero just below ATMOSPHERE_TOP
 * so that there is no discontinuity in drag.
 */
export function sampleAtmosphere(altitude: number): AtmosphereSample {
  if (altitude >= ATMOSPHERE_TOP) return VACUUM;
  const h = Math.max(0, altitude);
  let ratio = Math.exp(-h / ATMOSPHERE_SCALE_HEIGHT);
  const fadeStart = ATMOSPHERE_TOP * 0.8;
  if (h > fadeStart) ratio *= 1 - (h - fadeStart) / (ATMOSPHERE_TOP - fadeStart);
  return {
    density: SEA_LEVEL_DENSITY * ratio,
    pressure: SEA_LEVEL_PRESSURE * ratio,
    pressureRatio: ratio,
  };
}
