import { EARTH_MU, EARTH_RADIUS } from './constants';
import { Vec3 } from './vec3';

export interface OrbitSummary {
  semiMajorAxis: number;
  eccentricity: number;
  apoapsisAltitude: number;
  periapsisAltitude: number;
  /** true when the trajectory is bound (elliptical). */
  bound: boolean;
}

/** Two-body orbital summary from state vectors. */
export function orbitSummary(r: Vec3, v: Vec3, mu = EARTH_MU, bodyRadius = EARTH_RADIUS): OrbitSummary {
  const rMag = r.length();
  const v2 = v.lengthSq();
  const energy = v2 / 2 - mu / rMag;
  const h = r.cross(v);
  const eVec = v.cross(h).scale(1 / mu).sub(r.scale(1 / rMag));
  const e = eVec.length();
  if (energy >= 0) {
    const p = h.lengthSq() / mu;
    const rp = p / (1 + e);
    return {
      semiMajorAxis: Infinity,
      eccentricity: e,
      apoapsisAltitude: Infinity,
      periapsisAltitude: rp - bodyRadius,
      bound: false,
    };
  }
  const a = -mu / (2 * energy);
  return {
    semiMajorAxis: a,
    eccentricity: e,
    apoapsisAltitude: a * (1 + e) - bodyRadius,
    periapsisAltitude: a * (1 - e) - bodyRadius,
    bound: true,
  };
}
