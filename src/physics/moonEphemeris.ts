import { EARTH_MOON_DISTANCE, EARTH_MU, MOON_MU } from './constants';
import { Vec3 } from './vec3';

/**
 * Simplified lunar ephemeris used by the game: a circular orbit of radius
 * EARTH_MOON_DISTANCE lying in the vehicle's orbital plane (X–Y). The Moon moves in the
 * same sense as the vehicle (angle measured from +Y toward +X, like
 * Vehicle.localVerticalAngle). Earth is treated as fixed at the origin.
 */
export const MOON_MEAN_MOTION = Math.sqrt(EARTH_MU / EARTH_MOON_DISTANCE ** 3);

/** Radius of the Moon's sphere of influence (Laplace): D · (μm/μe)^(2/5) ≈ 66 000 km. */
export const MOON_SOI = EARTH_MOON_DISTANCE * Math.pow(MOON_MU / EARTH_MU, 0.4);

export function moonAngle(angle0: number, t: number): number {
  return angle0 + MOON_MEAN_MOTION * t;
}

export function moonPosition(angle0: number, t: number): Vec3 {
  const a = moonAngle(angle0, t);
  return new Vec3(Math.sin(a) * EARTH_MOON_DISTANCE, Math.cos(a) * EARTH_MOON_DISTANCE, 0);
}

export function moonVelocity(angle0: number, t: number): Vec3 {
  const a = moonAngle(angle0, t);
  const s = EARTH_MOON_DISTANCE * MOON_MEAN_MOTION;
  return new Vec3(Math.cos(a) * s, -Math.sin(a) * s, 0);
}

/** Initial lunar phase derived from the seed (does not consume the gameplay RNG). */
export function moonAngleForSeed(seed: number): number {
  const h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return (h / 4294967296) * Math.PI * 2;
}
