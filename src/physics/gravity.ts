import { EARTH_MU, EARTH_RADIUS } from './constants';
import { Vec3 } from './vec3';

/** Point-mass gravitational acceleration toward `center` (Newtonian inverse-square law). */
export function gravityAccel(r: Vec3, mu = EARTH_MU, center: Vec3 = Vec3.ZERO): Vec3 {
  const d = r.sub(center);
  const r2 = d.lengthSq();
  if (r2 === 0) return Vec3.ZERO;
  const inv = 1 / Math.sqrt(r2);
  return d.scale(-mu * inv * inv * inv);
}

/** Magnitude of Earth gravity at a given altitude above the mean radius. */
export function gravityAtAltitude(altitude: number, mu = EARTH_MU, radius = EARTH_RADIUS): number {
  const r = radius + altitude;
  return mu / (r * r);
}
