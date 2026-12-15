import { EARTH_MU } from './constants';
import { Vec3 } from './vec3';

/**
 * Analytic two-body propagation with universal variables (valid for elliptic, parabolic
 * and hyperbolic orbits). Used by navigation prediction and by the satellite visuals.
 */

/** Stumpff C(z). */
export function stumpffC(z: number): number {
  if (z > 1e-6) return (1 - Math.cos(Math.sqrt(z))) / z;
  if (z < -1e-6) return (Math.cosh(Math.sqrt(-z)) - 1) / -z;
  return 1 / 2 - z / 24 + (z * z) / 720;
}

/** Stumpff S(z). */
export function stumpffS(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (s - Math.sin(s)) / (s * s * s);
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.sinh(s) - s) / (s * s * s);
  }
  return 1 / 6 - z / 120 + (z * z) / 5040;
}

export interface StateVector {
  r: Vec3;
  v: Vec3;
}

/** Propagates a two-body state by `dt` seconds (dt may be negative). */
export function propagateKepler(r0: Vec3, v0: Vec3, dt: number, mu = EARTH_MU): StateVector {
  if (dt === 0) return { r: r0, v: v0 };
  const r0n = r0.length();
  const v0sq = v0.lengthSq();
  const sqrtMu = Math.sqrt(mu);
  const vr0 = r0.dot(v0) / r0n;
  const alpha = 2 / r0n - v0sq / mu;

  // Initial guess.
  let chi: number;
  if (alpha > 1e-12) {
    chi = sqrtMu * alpha * dt;
  } else if (alpha < -1e-12) {
    const a = 1 / alpha;
    const s = Math.sign(dt);
    chi =
      s *
      Math.sqrt(-a) *
      Math.log(Math.abs((-2 * mu * alpha * dt) / (r0.dot(v0) + s * Math.sqrt(-mu * a) * (1 - r0n * alpha))));
    if (!Number.isFinite(chi)) chi = sqrtMu * Math.abs(alpha) * dt;
  } else {
    chi = sqrtMu * dt / r0n;
  }

  const k1 = (r0n * vr0) / sqrtMu;
  const k2 = 1 - alpha * r0n;
  for (let i = 0; i < 60; i++) {
    const chi2 = chi * chi;
    const z = alpha * chi2;
    const C = stumpffC(z);
    const S = stumpffS(z);
    const F = k1 * chi2 * C + k2 * chi2 * chi * S + r0n * chi - sqrtMu * dt;
    const dF = k1 * chi * (1 - z * S) + k2 * chi2 * C + r0n;
    const step = F / dF;
    chi -= step;
    if (Math.abs(step) < 1e-9 * Math.max(1, Math.abs(chi))) break;
  }
  const chi2 = chi * chi;
  const z = alpha * chi2;
  const C = stumpffC(z);
  const S = stumpffS(z);
  const f = 1 - (chi2 / r0n) * C;
  const g = dt - (chi2 * chi * S) / sqrtMu;
  const r = r0.scale(f).add(v0.scale(g));
  const rn = r.length();
  const fdot = (sqrtMu / (rn * r0n)) * (z * chi * S - chi);
  const gdot = 1 - (chi2 / rn) * C;
  return { r, v: r0.scale(fdot).add(v0.scale(gdot)) };
}

/** Specific orbital energy (J/kg). */
export function orbitalEnergy(r: Vec3, v: Vec3, mu = EARTH_MU): number {
  return v.lengthSq() / 2 - mu / r.length();
}

export interface KeplerElements {
  /** Semi-major axis (m). */
  a: number;
  e: number;
  /** Inclination (rad) relative to the X–Y (equatorial) plane. */
  i: number;
  /** Longitude of ascending node (rad). */
  raan: number;
  /** Argument of periapsis (rad). */
  argp: number;
  /** Mean anomaly at t = 0 (rad). */
  m0: number;
}

/** Solves Kepler's equation E − e·sin E = M for elliptical orbits. */
export function solveKepler(M: number, e: number): number {
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 30; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** Writes the inertial position (m) of an elliptical orbit at time t into `out` (x, y, z). */
export function positionFromElements(el: KeplerElements, t: number, out: number[], mu = EARTH_MU): void {
  const n = Math.sqrt(mu / (el.a * el.a * el.a));
  const E = solveKepler(el.m0 + n * t, el.e);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const px = el.a * (cosE - el.e);
  const py = el.a * Math.sqrt(1 - el.e * el.e) * sinE;
  const cO = Math.cos(el.raan);
  const sO = Math.sin(el.raan);
  const cw = Math.cos(el.argp);
  const sw = Math.sin(el.argp);
  const ci = Math.cos(el.i);
  const si = Math.sin(el.i);
  const x1 = cw * px - sw * py;
  const y1 = sw * px + cw * py;
  out[0] = cO * x1 - sO * ci * y1;
  out[1] = sO * x1 + cO * ci * y1;
  out[2] = si * y1;
}

/** Orbital period (s) of an elliptical orbit. */
export function orbitalPeriod(a: number, mu = EARTH_MU): number {
  return 2 * Math.PI * Math.sqrt((a * a * a) / mu);
}
