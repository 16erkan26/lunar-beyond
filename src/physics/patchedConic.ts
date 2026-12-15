import { EARTH_MU, MOON_MU } from './constants';
import { gravityAccel } from './gravity';
import { MOON_SOI } from './moonEphemeris';
import { Vec3 } from './vec3';

/**
 * Simplified patched-conic gravity, evaluated in the Earth-centred frame.
 *
 * - Outside the Moon's sphere of influence: Earth's point-mass gravity only.
 * - Inside it: the Moon's point-mass gravity relative to the Moon, plus the Moon's own
 *   acceleration around Earth. This is exactly a two-body problem in the (translating)
 *   Moon frame — i.e. Earth's tidal pull is neglected inside the SOI, as in classic
 *   patched conics. Position and velocity stay continuous at the boundary.
 */
export function patchedGravity(r: Vec3, moonPos: Vec3): Vec3 {
  const d = r.sub(moonPos);
  if (d.lengthSq() < MOON_SOI * MOON_SOI) {
    return gravityAccel(d, MOON_MU).add(gravityAccel(moonPos, EARTH_MU));
  }
  return gravityAccel(r, EARTH_MU);
}

export function insideMoonSoi(r: Vec3, moonPos: Vec3): boolean {
  return r.sub(moonPos).lengthSq() < MOON_SOI * MOON_SOI;
}
