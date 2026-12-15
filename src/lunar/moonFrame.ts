import { MOON_RADIUS } from '../physics/constants';
import { MOON_MEAN_MOTION, moonAngle, moonPosition, moonVelocity } from '../physics/moonEphemeris';
import { Vec3 } from '../physics/vec3';
import { SUN_DIR } from '../mission/shipSystems';

/**
 * Moon-fixed ("selenographic") frame used by the landing and surface simulations.
 *
 * The Moon is tidally locked: its fixed frame rotates with the orbital angle of the
 * Moon (moonEphemeris.ts), i.e. with angular velocity Ω = (0, 0, −n) about the inertial
 * Z axis. Basis vectors expressed in the Earth-centred inertial frame:
 *   e1 = direction Moon → Earth (sub-Earth point, longitude 0)
 *   e2 = Moon's orbital velocity direction (longitude +90°)
 *   e3 = inertial +Z (north pole of the model)
 * Landing sites lie on the Moon's equator, which in this planar model is the plane of
 * every orbit (sites are selected along the ground track).
 */
export const MOON_OMEGA = new Vec3(0, 0, -MOON_MEAN_MOTION);

export interface MoonBasis {
  e1: Vec3;
  e2: Vec3;
  e3: Vec3;
}

export function moonBasis(angle0: number, t: number): MoonBasis {
  const a = moonAngle(angle0, t);
  return {
    e1: new Vec3(-Math.sin(a), -Math.cos(a), 0),
    e2: new Vec3(Math.cos(a), -Math.sin(a), 0),
    e3: new Vec3(0, 0, 1),
  };
}

function toFixed(b: MoonBasis, v: Vec3): Vec3 {
  return new Vec3(v.dot(b.e1), v.dot(b.e2), v.dot(b.e3));
}

function fromFixed(b: MoonBasis, v: Vec3): Vec3 {
  return b.e1.scale(v.x).addScaled(b.e2, v.y).addScaled(b.e3, v.z);
}

/** Inertial Earth-centred state → Moon-fixed state (position relative to the Moon centre). */
export function inertialToFixed(angle0: number, t: number, r: Vec3, v: Vec3): { r: Vec3; v: Vec3 } {
  const b = moonBasis(angle0, t);
  const rf = toFixed(b, r.sub(moonPosition(angle0, t)));
  const vRel = toFixed(b, v.sub(moonVelocity(angle0, t)));
  return { r: rf, v: vRel.sub(MOON_OMEGA.cross(rf)) };
}

/** Moon-fixed state → inertial Earth-centred state. */
export function fixedToInertial(angle0: number, t: number, r: Vec3, v: Vec3): { r: Vec3; v: Vec3 } {
  const b = moonBasis(angle0, t);
  const vRelFixed = v.add(MOON_OMEGA.cross(r));
  return {
    r: moonPosition(angle0, t).add(fromFixed(b, r)),
    v: moonVelocity(angle0, t).add(fromFixed(b, vRelFixed)),
  };
}

/** Direction of a Moon-fixed vector in the inertial frame. */
export function fixedDirToInertial(angle0: number, t: number, d: Vec3): Vec3 {
  return fromFixed(moonBasis(angle0, t), d);
}

/** Sun direction expressed in the Moon-fixed frame (sun is fixed in the inertial frame). */
export function sunDirFixed(angle0: number, t: number): Vec3 {
  return toFixed(moonBasis(angle0, t), new Vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z));
}

/**
 * Local site frame (East-North-Up) at selenographic longitude λ on the equator.
 * Render convention: x = east, y = up, z = south (right-handed, three.js style).
 */
export class SiteFrame {
  readonly U: Vec3;
  readonly E: Vec3;
  readonly N: Vec3;
  readonly origin: Vec3;

  constructor(readonly longitude: number) {
    this.U = new Vec3(Math.cos(longitude), Math.sin(longitude), 0);
    this.E = new Vec3(-Math.sin(longitude), Math.cos(longitude), 0);
    this.N = new Vec3(0, 0, 1);
    this.origin = this.U.scale(MOON_RADIUS);
  }

  /** Arc coordinates (m, east / north along the surface) of a Moon-fixed position. */
  arc(p: Vec3): { ax: number; az: number } {
    const u = p.dot(this.U);
    return {
      ax: MOON_RADIUS * Math.atan2(p.dot(this.E), u),
      az: MOON_RADIUS * Math.atan2(p.dot(this.N), u),
    };
  }

  /** Unit direction from the Moon centre for arc coordinates. */
  dir(ax: number, az: number): Vec3 {
    return this.U.addScaled(this.E, Math.tan(ax / MOON_RADIUS)).addScaled(this.N, Math.tan(az / MOON_RADIUS)).normalize();
  }

  /** Moon-fixed position of a point at arc coordinates and height above the mean sphere. */
  point(ax: number, h: number, az: number): Vec3 {
    return this.dir(ax, az).scale(MOON_RADIUS + h);
  }

  /** Moon-fixed position → render coordinates (m) relative to the site origin. */
  toRender(p: Vec3): [number, number, number] {
    const d = p.sub(this.origin);
    return [d.dot(this.E), d.dot(this.U), -d.dot(this.N)];
  }

  /** Moon-fixed direction → render direction. */
  dirToRender(d: Vec3): [number, number, number] {
    return [d.dot(this.E), d.dot(this.U), -d.dot(this.N)];
  }

  /** Render direction → Moon-fixed direction. */
  dirFromRender(x: number, y: number, z: number): Vec3 {
    return this.E.scale(x).addScaled(this.U, y).addScaled(this.N, -z);
  }

  /** Render coordinates of a point at arc coordinates and height above the mean sphere. */
  arcToRender(ax: number, h: number, az: number): [number, number, number] {
    return this.toRender(this.point(ax, h, az));
  }
}

/** Sun elevation (rad) above the local horizon at a site longitude. */
export function sunElevation(angle0: number, t: number, longitude: number): number {
  const s = sunDirFixed(angle0, t);
  return Math.asin(Math.max(-1, Math.min(1, s.x * Math.cos(longitude) + s.y * Math.sin(longitude))));
}

/** Earth elevation (rad) above the local horizon at an equatorial longitude (Earth fixed at e1). */
export function earthElevation(longitude: number): number {
  return Math.PI / 2 - Math.abs(Math.atan2(Math.sin(longitude), Math.cos(longitude)));
}
