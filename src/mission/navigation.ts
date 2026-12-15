import { G0, EARTH_MOON_DISTANCE, EARTH_MU, MOON_MU, MOON_RADIUS } from '../physics/constants';
import { propagateKepler } from '../physics/kepler';
import { MOON_MEAN_MOTION, moonPosition, moonVelocity } from '../physics/moonEphemeris';
import { insideMoonSoi } from '../physics/patchedConic';
import { Vec3 } from '../physics/vec3';

/**
 * Navigation for the translunar journey (render-independent, deterministic).
 *
 * Simplified patched-conic model, documented in the README:
 * - The Moon follows a circular orbit in the vehicle's plane (see moonEphemeris.ts).
 * - Outside the Moon's sphere of influence the trajectory is predicted as an Earth-only
 *   conic (analytic Kepler propagation). The "miss distance" b is the signed closest
 *   approach of that conic to the moving Moon — the classic B-plane impact parameter.
 * - Inside the SOI the Moon-relative hyperbola is used directly.
 * - Course corrections are the minimum-norm in-plane Δv that moves b onto the target
 *   value (Newton iteration with a finite-difference Jacobian).
 */

/** Target closest-approach altitude over the Moon for the (Phase 3) orbit insertion. */
export const PERILUNE_TARGET_ALTITUDE = 110_000;
/** Apoapsis of the translunar transfer conic. Slightly beyond the Moon → ~3 day trip. */
export const TLI_TARGET_APOAPSIS = 480_000_000;
/** Distance from the Moon at which the approach checklist starts. */
export const APPROACH_PREP_RANGE = 70_000_000;
/** Distance from the Moon at which the vehicle counts as having reached lunar approach. */
export const APPROACH_ARRIVAL_RANGE = 30_000_000;
/** Deviations (|b − b*|) above this trigger a course-correction event. */
export const CORRECTION_THRESHOLD = 60_000;
/** Prediction horizon (s). */
const HORIZON = 8 * 86_400;
const COARSE_STEP = 1_800;

export interface EncounterPrediction {
  /** false when the trajectory never comes within APPROACH_PREP_RANGE·4 of the Moon. */
  encounter: boolean;
  /** Absolute sim time of closest approach. */
  closestTime: number;
  /** Closest distance to the Moon's centre (m). */
  closestDistance: number;
  /** Signed impact parameter (m). */
  b: number;
  /** Target signed impact parameter (m). */
  bTarget: number;
  /** b − bTarget (m). */
  deviation: number;
  /** Hyperbolic excess speed relative to the Moon (m/s). */
  vInf: number;
  /** Predicted perilune altitude with lunar gravity (m). */
  periluneAltitude: number;
  /** Absolute sim time at which APPROACH_ARRIVAL_RANGE is reached, or null. */
  arrivalTime: number | null;
}

/** Impact parameter giving a perilune radius rp for a given v∞. */
export function impactParameterFor(rp: number, vInf: number): number {
  return rp * Math.sqrt(1 + (2 * MOON_MU) / (rp * vInf * vInf));
}

/** Perilune radius for an impact parameter b and v∞. */
export function periluneRadiusFor(b: number, vInf: number): number {
  const k = MOON_MU / (vInf * vInf);
  return k * (Math.sqrt(1 + (b / k) ** 2) - 1);
}

function signedB(d: Vec3, w: Vec3): number {
  const cz = d.x * w.y - d.y * w.x;
  return (cz >= 0 ? 1 : -1) * d.length();
}

/**
 * Predicts the lunar encounter from the current state.
 * @param t0 absolute sim time of the state
 */
export function predictEncounter(r: Vec3, v: Vec3, t0: number, moonAngle0: number, bSide = 0): EncounterPrediction {
  const rp = MOON_RADIUS + PERILUNE_TARGET_ALTITUDE;
  const mPos0 = moonPosition(moonAngle0, t0);
  if (insideMoonSoi(r, mPos0)) return predictInsideSoi(r, v, t0, moonAngle0, bSide);

  // Coarse scan for the closest approach of the Earth-only conic to the moving Moon.
  let bestT = 0;
  let bestD = Infinity;
  for (let t = 0; t <= HORIZON; t += COARSE_STEP) {
    const s = propagateKepler(r, v, t, EARTH_MU);
    const d = s.r.sub(moonPosition(moonAngle0, t0 + t)).length();
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
  }
  // Golden-section refinement.
  let lo = Math.max(0, bestT - COARSE_STEP);
  let hi = Math.min(HORIZON, bestT + COARSE_STEP);
  const dist = (t: number) => propagateKepler(r, v, t, EARTH_MU).r.sub(moonPosition(moonAngle0, t0 + t)).length();
  const gr = (Math.sqrt(5) - 1) / 2;
  let c = hi - gr * (hi - lo);
  let d = lo + gr * (hi - lo);
  let fc = dist(c);
  let fd = dist(d);
  for (let i = 0; i < 40; i++) {
    if (fc < fd) {
      hi = d;
      d = c;
      fd = fc;
      c = hi - gr * (hi - lo);
      fc = dist(c);
    } else {
      lo = c;
      c = d;
      fc = fd;
      d = lo + gr * (hi - lo);
      fd = dist(d);
    }
  }
  const tc = (lo + hi) / 2;
  const sc = propagateKepler(r, v, tc, EARTH_MU);
  const rel = sc.r.sub(moonPosition(moonAngle0, t0 + tc));
  const w = sc.v.sub(moonVelocity(moonAngle0, t0 + tc));
  const vInf = Math.max(200, w.length());
  const b = signedB(rel, w);
  const side = bSide !== 0 ? bSide : b >= 0 ? 1 : -1;
  const bTarget = side * impactParameterFor(rp, vInf);
  const encounter = rel.length() < APPROACH_PREP_RANGE * 4;

  // First time the approach range is reached (coarse, then bisection).
  let arrival: number | null = null;
  if (encounter && rel.length() < APPROACH_ARRIVAL_RANGE) {
    let a0 = 0;
    let a1 = tc;
    for (let i = 0; i < 40; i++) {
      const m = (a0 + a1) / 2;
      if (dist(m) < APPROACH_ARRIVAL_RANGE) a1 = m;
      else a0 = m;
    }
    arrival = t0 + a1;
  }
  return {
    encounter,
    closestTime: t0 + tc,
    closestDistance: rel.length(),
    b,
    bTarget,
    deviation: b - bTarget,
    vInf,
    periluneAltitude: periluneRadiusFor(Math.abs(b), vInf) - MOON_RADIUS,
    arrivalTime: arrival,
  };
}

function predictInsideSoi(r: Vec3, v: Vec3, t0: number, moonAngle0: number, bSide: number): EncounterPrediction {
  const d = r.sub(moonPosition(moonAngle0, t0));
  const w = v.sub(moonVelocity(moonAngle0, t0));
  const rn = d.length();
  const vInf2 = w.lengthSq() - (2 * MOON_MU) / rn;
  const vInf = Math.sqrt(Math.max(200 * 200, vInf2));
  const h = Math.abs(d.x * w.y - d.y * w.x);
  const sign = d.x * w.y - d.y * w.x >= 0 ? 1 : -1;
  const b = (sign * h) / vInf;
  const side = bSide !== 0 ? bSide : sign;
  const bTarget = side * impactParameterFor(MOON_RADIUS + PERILUNE_TARGET_ALTITUDE, vInf);
  // Time to closest approach / arrival range along the Moon-relative conic.
  let arrival: number | null = rn < APPROACH_ARRIVAL_RANGE ? t0 : null;
  let closestT = 0;
  let closestD = rn;
  for (let t = 60; t <= 3 * 86_400; t += 60) {
    const s = propagateKepler(d, w, t, MOON_MU);
    const dn = s.r.length();
    if (arrival === null && dn < APPROACH_ARRIVAL_RANGE) arrival = t0 + t;
    if (dn < closestD) {
      closestD = dn;
      closestT = t;
    } else if (dn > closestD * 1.5) break;
  }
  return {
    encounter: true,
    closestTime: t0 + closestT,
    closestDistance: closestD,
    b,
    bTarget,
    deviation: b - bTarget,
    vInf,
    periluneAltitude: periluneRadiusFor(Math.abs(b), vInf) - MOON_RADIUS,
    arrivalTime: arrival,
  };
}

export interface CorrectionSolution {
  /** Required inertial Δv (m/s). */
  dv: Vec3;
  magnitude: number;
  /** Deviation remaining after the solved burn (m), from the predictor. */
  residual: number;
  converged: boolean;
}

/** Minimum-norm in-plane Δv that brings the predicted impact parameter onto its target. */
export function solveCorrection(r: Vec3, v: Vec3, t0: number, moonAngle0: number): CorrectionSolution {
  const base = predictEncounter(r, v, t0, moonAngle0);
  const side = base.bTarget >= 0 ? 1 : -1;
  const vHat = v.normalize();
  const e1 = vHat;
  const e2 = new Vec3(-vHat.y, vHat.x, 0);
  let dv = Vec3.ZERO;
  let dev = base.deviation;
  const h = 0.25;
  for (let iter = 0; iter < 6 && Math.abs(dev) > 500; iter++) {
    const f = (x: Vec3) => predictEncounter(r, v.add(x), t0, moonAngle0, side).deviation;
    const f0 = f(dv);
    const g1 = (f(dv.addScaled(e1, h)) - f0) / h;
    const g2 = (f(dv.addScaled(e2, h)) - f0) / h;
    const gg = g1 * g1 + g2 * g2;
    if (gg < 1e-9) break;
    const k = f0 / gg;
    // Limit each Newton step to keep the linearisation valid.
    let stepVec = e1.scale(-k * g1).add(e2.scale(-k * g2));
    const sl = stepVec.length();
    if (sl > 150) stepVec = stepVec.scale(150 / sl);
    dv = dv.add(stepVec);
    dev = f(dv);
  }
  return { dv, magnitude: dv.length(), residual: dev, converged: Math.abs(dev) < 2_000 };
}

export interface TliPlan {
  /** Seconds until the ideal ignition. Always ≥ −window. */
  timeToIgnition: number;
  /** Ideal ignition (absolute sim time). */
  ignitionTime: number;
  /** Ideal Δv for the transfer (m/s). */
  dv: number;
  /** Estimated burn duration at full throttle (s). */
  burnDuration: number;
  /** Synodic period between windows (s). */
  windowPeriod: number;
}

/** Half-width of the TLI window (s) around the ideal ignition time. */
export const TLI_WINDOW_HALF_WIDTH = 25;

/**
 * Plans the translunar injection from a (near-circular) parking orbit: the transfer
 * perigee is placed at the burn point so that the conic reaches the Moon's orbit
 * radius exactly where the Moon will be.
 */
export function planTli(
  r: Vec3,
  v: Vec3,
  t: number,
  moonAngle0: number,
  vehicle: { mass: number; thrust: number; isp: number },
): TliPlan {
  const r0 = r.length();
  const rA = TLI_TARGET_APOAPSIS;
  const a = (r0 + rA) / 2;
  const e = (rA - r0) / (rA + r0);
  const D = EARTH_MOON_DISTANCE;
  const nuD = Math.acos(Math.min(1, Math.max(-1, ((a * (1 - e * e)) / D - 1) / e)));
  const E = 2 * Math.atan(Math.sqrt((1 - e) / (1 + e)) * Math.tan(nuD / 2));
  const tD = (E - e * Math.sin(E)) * Math.sqrt((a * a * a) / EARTH_MU);
  const vp = Math.sqrt(EARTH_MU * (2 / r0 - 1 / a));
  const vCirc = Math.sqrt(EARTH_MU / r0);
  const dv = Math.max(0, vp - Math.max(vCirc, Math.min(v.length(), vp)));

  const omega = Math.abs(r.x * v.y - r.y * v.x) / (r0 * r0);
  const rel = omega - MOON_MEAN_MOTION;
  const lambdaV = Math.atan2(r.x, r.y);
  const lambdaM = moonAngle0 + MOON_MEAN_MOTION * t;
  const desiredLead = nuD - MOON_MEAN_MOTION * tD;
  const lead = lambdaM - lambdaV;
  const twoPi = Math.PI * 2;
  let dl = (lead - desiredLead) % twoPi;
  if (dl < 0) dl += twoPi;
  const timeToPerigee = dl / rel;

  const mdot = vehicle.thrust / (vehicle.isp * G0);
  const m1 = vehicle.mass * Math.exp(-dv / (vehicle.isp * G0));
  const burnDuration = mdot > 0 ? (vehicle.mass - m1) / mdot : 0;
  const windowPeriod = twoPi / rel;
  let tti = timeToPerigee - burnDuration / 2;
  while (tti < -TLI_WINDOW_HALF_WIDTH * 2) tti += windowPeriod;
  return { timeToIgnition: tti, ignitionTime: t + tti, dv, burnDuration, windowPeriod };
}

/** Propellant mass needed for a Δv with the given engine and current mass (rocket equation). */
export function propellantForDv(dv: number, mass: number, isp: number): number {
  return mass * (1 - Math.exp(-dv / (isp * G0)));
}

/** Δv a stage can deliver (rocket equation). */
export function dvFromPropellant(propellant: number, mass: number, isp: number): number {
  if (mass <= propellant) return 0;
  return isp * G0 * Math.log(mass / (mass - propellant));
}

/** Δv to capture into a circular orbit at the perilune of a hyperbola. */
export function lunarOrbitInsertionDv(vInf: number, periluneRadius: number): number {
  const vp = Math.sqrt(vInf * vInf + (2 * MOON_MU) / periluneRadius);
  return vp - Math.sqrt(MOON_MU / periluneRadius);
}

export interface ConicInfo {
  bound: boolean;
  /** Semi-major axis (negative for a hyperbola). */
  a: number;
  e: number;
  periapsis: number;
  /** Apoapsis radius (Infinity when unbound). */
  apoapsis: number;
  /** Speed at periapsis. */
  vPeri: number;
  /**
   * Time until the next periapsis passage (s). For a hyperbola already past periapsis
   * this is negative (time since periapsis).
   */
  timeToPeriapsis: number;
  period: number;
}

/** Two-body conic elements of a relative state (Phase 3: lunar orbit insertion and orbit). */
export function conicInfo(r: Vec3, v: Vec3, mu = MOON_MU): ConicInfo {
  const rl = r.length();
  const eps = v.lengthSq() / 2 - mu / rl;
  const hv = r.cross(v);
  const h2 = hv.lengthSq();
  const p = h2 / mu;
  const a = Math.abs(eps) < 1e-12 ? Infinity : -mu / (2 * eps);
  const e = Math.sqrt(Math.max(0, 1 + (2 * eps * h2) / (mu * mu)));
  const rp = p / (1 + e);
  const bound = eps < 0;
  const ra = bound && e < 1 ? p / (1 - e) : Infinity;
  const vPeri = Math.sqrt(Math.max(0, 2 * (eps + mu / rp)));
  const rv = r.dot(v);
  let tPeri = 0;
  let period = Infinity;
  if (bound && e < 1) {
    const n = Math.sqrt(mu / (a * a * a));
    period = (2 * Math.PI) / n;
    const cosE = (1 - rl / a) / Math.max(e, 1e-9);
    const sinE = rv / (Math.max(e, 1e-9) * Math.sqrt(mu * a));
    const E = Math.atan2(sinE, cosE);
    const M = E - e * Math.sin(E);
    tPeri = ((((-M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / n);
  } else if (e > 1) {
    const an = -a;
    const n = Math.sqrt(mu / (an * an * an));
    const coshF = Math.max(1, (1 + rl / an) / e);
    let F = Math.acosh(coshF);
    if (rv < 0) F = -F;
    const M = e * Math.sinh(F) - F;
    tPeri = -M / n;
  }
  return { bound, a, e, periapsis: rp, apoapsis: ra, vPeri, timeToPeriapsis: tPeri, period };
}
