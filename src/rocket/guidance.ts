import { clamp, DEG } from '../core/math';

/** Altitude above which the closed-loop (vertical-speed) law replaces the open-loop table. */
export const CLOSED_LOOP_ALTITUDE = 45_000;
/** Target insertion altitude of the automatic program. */
export const TARGET_ORBIT_ALTITUDE = 185_000;

/**
 * Open-loop gravity-turn pitch program: pitch (from local vertical, toward downrange)
 * as a function of altitude. Vertical rise until the tower is cleared well, then a
 * progressive pitch-over.
 */
export function programPitch(altitude: number): number {
  const start = 1_000;
  if (altitude <= start) return 0;
  const x = (altitude - start) / 110_000;
  return Math.min(88 * DEG, 90 * DEG * Math.pow(x, 0.55));
}

export interface GuidanceInput {
  altitude: number;
  verticalSpeed: number;
  horizontalSpeed: number;
  /** Distance from Earth's centre (m). */
  radius: number;
  /** Local gravity (m/s²). */
  gravity: number;
  /** Thrust acceleration available (m/s²); 0 when coasting. */
  thrustAccel: number;
}

/**
 * Upper-ascent guidance: steer the thrust so vertical speed converges on a target that
 * shrinks to zero at the insertion altitude, spending the rest of the thrust horizontally.
 */
export function closedLoopPitch(g: GuidanceInput): number {
  if (g.thrustAccel <= 0) return programPitch(g.altitude);
  const effectiveGravity = Math.max(0.3, g.gravity - (g.horizontalSpeed * g.horizontalSpeed) / g.radius);
  const dh = TARGET_ORBIT_ALTITUDE - g.altitude;
  // Vertical speed that would just coast up to (or settle onto) the target altitude.
  const vsTarget = Math.sign(dh) * Math.min(900, Math.sqrt(2 * effectiveGravity * Math.abs(dh)) * 0.6);
  const required = (vsTarget - g.verticalSpeed) / 25 + effectiveGravity;
  // While climbing never point steeper than ~27° above horizontal: upper stages must build
  // orbital speed. When sinking, allow a steeper attitude to arrest the descent.
  const maxCos = g.verticalSpeed < 0 ? 0.8 : 0.45;
  const c = clamp(required / g.thrustAccel, -0.35, maxCos);
  return Math.acos(c);
}

export function guidancePitch(g: GuidanceInput): number {
  return g.altitude < CLOSED_LOOP_ALTITUDE ? programPitch(g.altitude) : closedLoopPitch(g);
}
