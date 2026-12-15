import { Vec3 } from './vec3';

export interface PointMassState {
  r: Vec3;
  v: Vec3;
  m: number;
}

/** Acceleration as a function of position, velocity and current mass. */
export type AccelFn = (r: Vec3, v: Vec3, m: number) => Vec3;

/**
 * Classic RK4 step for a point mass whose mass decreases linearly at `mdot` (kg/s)
 * during the step.
 */
export function rk4Step(s: PointMassState, dt: number, mdot: number, accel: AccelFn): PointMassState {
  const h2 = dt / 2;
  const mMid = s.m - mdot * h2;
  const mEnd = s.m - mdot * dt;

  const a1 = accel(s.r, s.v, s.m);
  const r2 = s.r.addScaled(s.v, h2);
  const v2 = s.v.addScaled(a1, h2);
  const a2 = accel(r2, v2, mMid);
  const r3 = s.r.addScaled(v2, h2);
  const v3 = s.v.addScaled(a2, h2);
  const a3 = accel(r3, v3, mMid);
  const r4 = s.r.addScaled(v3, dt);
  const v4 = s.v.addScaled(a3, dt);
  const a4 = accel(r4, v4, mEnd);

  const r = s.r.addScaled(s.v.add(v2.scale(2)).add(v3.scale(2)).add(v4), dt / 6);
  const v = s.v.addScaled(a1.add(a2.scale(2)).add(a3.scale(2)).add(a4), dt / 6);
  return { r, v, m: mEnd };
}
