import { clamp } from '../core/math';
import { MOON_MU, MOON_RADIUS } from '../physics/constants';
import { MOON_MEAN_MOTION } from '../physics/moonEphemeris';
import { Vec3 } from '../physics/vec3';
import { LANDER, type ActuatorCommand, type LanderSim } from './landerSim';
import { MOON_OMEGA } from './moonFrame';

/**
 * Landing autopilot: a closed-loop guidance + control law, not an animation. It reads
 * only the lander state and the terrain function and outputs a throttle and RCS torque
 * command, exactly like the player's controls.
 *
 * Phases:
 *  doiWait  – hold retrograde, wait for the deorbit point (half an orbit before the
 *             braking start, corrected for the Moon's rotation)
 *  doi      – small retrograde burn until the predicted perilune is ~15 km
 *  coast    – descent-orbit coast; Powered Descent Initiation when the stopping
 *             deceleration v²/(2d) to the site reaches 70 % of the available thrust
 *  braking  – gravity-turn style braking: horizontal deceleration v²/(2d), vertical
 *             speed tracks a time-to-go profile toward a point ~180 m above the site
 *  approach – velocity-limited position control over the (re-designated) target point,
 *             descent rate ∝ height, tilt limited to 22°
 *  done     – touchdown (engine cut at first contact) or hand-over to the pilot
 */
export type ApMode = 'doiWait' | 'doi' | 'coast' | 'braking' | 'approach' | 'done';

export type ApEvent =
  | { type: 'ap.doiWait'; minutes: number }
  | { type: 'ap.doi' }
  | { type: 'ap.doiDone'; periKm: number }
  | { type: 'ap.pdi'; distanceKm: number }
  | { type: 'ap.gear' }
  | { type: 'ap.approach'; altitude: number }
  | { type: 'ap.redesignate'; meters: number; dir: 'north' | 'south' | 'east' | 'west' }
  | { type: 'ap.terminal' }
  | { type: 'ap.contact' }
  | { type: 'ap.handover' }
  | { type: 'ap.fuelCritical' }
  | { type: 'ap.resume' };

export const DESCENT_PERILUNE = 15_000;
/** PDI trigger: fraction of the available thrust acceleration used for braking. */
const PDI_FRACTION = 0.7;
const BRAKING_END_HEIGHT = 260;
const GEAR_ALTITUDE = 2500;
export const HANDOVER_ALTITUDE = 500;
const APPROACH_TILT = (25 * Math.PI) / 180;

export interface AutopilotSnapshot {
  mode: ApMode;
  handover: boolean;
  handedOver: boolean;
  targetAx: number;
  targetAz: number;
  redesignated: boolean;
  terminalAnnounced: boolean;
  fuelCritical: boolean;
  gearAnnounced: boolean;
  pdiDone: boolean;
  waitAnnounced: boolean;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class LandingAutopilot {
  mode: ApMode = 'doiWait';
  /** Manual landing method: the autopilot flies until the approach gate, then hands over. */
  handover = false;
  handedOver = false;
  /** Target point (arc coordinates around the site centre). */
  targetAx = 0;
  targetAz = 0;
  redesignated = false;
  terminalAnnounced = false;
  fuelCritical = false;
  gearAnnounced = false;
  pdiDone = false;
  waitAnnounced = false;
  /** Last guidance acceleration command (Moon-fixed, m/s²) — for display. */
  lastAccel: Vec3 = Vec3.ZERO;

  private events: ApEvent[] = [];

  drainEvents(): ApEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  private emit(e: ApEvent): void {
    this.events.push(e);
  }

  /** Target point position (Moon-fixed). */
  target(l: LanderSim): Vec3 {
    return l.frame.point(this.targetAx, l.terrain.height(this.targetAx, this.targetAz, false), this.targetAz);
  }

  /** Whether time may be compressed (unpowered, high above the surface, autopilot flying). */
  canCompress(l: LanderSim): 'coast' | 'braking' | null {
    if (l.control !== 'auto' || l.phase !== 'flight') return null;
    if ((this.mode === 'doiWait' || this.mode === 'coast') && !l.engineOn) return 'coast';
    if (this.mode === 'braking' && l.altitude() > 4000) return 'braking';
    return null;
  }

  /** Re-enters the state machine after the pilot hands control back. */
  resume(l: LanderSim): void {
    if (l.phase !== 'flight') return;
    if (!this.pdiDone) {
      const peri = periluneRadius(l.r, l.v);
      this.mode = peri - MOON_RADIUS > 40_000 ? 'doiWait' : 'coast';
    } else {
      const hs = horizontal(l).speed;
      this.mode = l.altitude() < 400 || hs < 30 ? 'approach' : 'braking';
    }
    this.handover = false;
    this.emit({ type: 'ap.resume' });
  }

  update(l: LanderSim): ActuatorCommand {
    if (l.phase !== 'flight') return { throttle: 0, torque: Vec3.ZERO };
    const up = l.up();
    const agl = l.altitude();

    // Touchdown: cut the engine at first contact (contact light).
    if (l.legs.some((g) => g.contact) || l.firstContact) {
      if (this.mode !== 'done') {
        this.mode = 'done';
        this.emit({ type: 'ap.contact' });
      }
      return { throttle: 0, torque: l.attitudeCommand(up, 0.1) };
    }
    if (this.mode === 'done') return { throttle: 0, torque: l.attitudeCommand(up, 0.1) };

    if (!l.gearCmd && agl < GEAR_ALTITUDE && this.pdiDone) {
      l.setGear(true);
      if (!this.gearAnnounced) {
        this.gearAnnounced = true;
        this.emit({ type: 'ap.gear' });
      }
    }
    if (!this.fuelCritical && this.pdiDone && agl < 3000 && l.propellant < 0.03 * l.propellantCapacity) {
      this.fuelCritical = true;
      // Land where we are: cancel the remaining traverse.
      if (this.geometry(l).d > 60) {
        const a = l.frame.arc(l.r.add(horizontal(l).vh.scale(4)));
        this.targetAx = a.ax;
        this.targetAz = a.az;
      }
      this.emit({ type: 'ap.fuelCritical' });
    }

    switch (this.mode) {
      case 'doiWait':
        return this.doiWait(l);
      case 'doi':
        return this.doi(l);
      case 'coast':
        return this.coast(l, agl);
      case 'braking':
        return this.braking(l, agl);
      case 'approach':
        return this.approach(l, agl);
    }
  }

  private inertialVelocity(l: LanderSim): Vec3 {
    return l.v.add(MOON_OMEGA.cross(l.r));
  }

  private doiWait(l: LanderSim): ActuatorCommand {
    const vin = this.inertialVelocity(l);
    const torque = l.attitudeCommand(vin.scale(-1));
    const h = l.r.cross(l.v);
    const s = h.z >= 0 ? 1 : -1;
    const theta = Math.atan2(l.r.y, l.r.x);
    const rNow = l.r.length();
    const rp = MOON_RADIUS + DESCENT_PERILUNE;
    const a = (rNow + rp) / 2;
    const vp = Math.sqrt(MOON_MU * (2 / rp - 1 / a));
    const aMax = LANDER.thrustMax / l.mass();
    const dBrk = (vp * vp) / (2 * PDI_FRACTION * aMax);
    const tHalf = Math.PI * Math.sqrt((a * a * a) / MOON_MU);
    const lambda = l.site.longitude + this.targetAx / MOON_RADIUS;
    const thetaB = lambda - s * (dBrk / MOON_RADIUS) - s * Math.PI - MOON_MEAN_MOTION * tHalf;
    const diff = s * wrap(theta - thetaB);
    if (!this.waitAnnounced) {
      this.waitAnnounced = true;
      const omega = vin.length() / rNow;
      const toGo = (((-diff % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / omega;
      this.emit({ type: 'ap.doiWait', minutes: Math.round(toGo / 60) });
    }
    const err = Math.acos(clamp(l.axis().dot(vin.scale(-1).normalize()), -1, 1));
    if (diff >= 0 && diff < 0.02 && err < 0.05) {
      this.mode = 'doi';
      this.emit({ type: 'ap.doi' });
    }
    return { throttle: 0, torque };
  }

  private doi(l: LanderSim): ActuatorCommand {
    const vin = this.inertialVelocity(l);
    const torque = l.attitudeCommand(vin.scale(-1));
    const rp = periluneRadius(l.r, l.v);
    if (rp <= MOON_RADIUS + DESCENT_PERILUNE) {
      this.mode = 'coast';
      this.emit({ type: 'ap.doiDone', periKm: Math.round((rp - MOON_RADIUS) / 1000) });
      return { throttle: 0, torque };
    }
    return { throttle: 0.5, torque };
  }

  private coast(l: LanderSim, agl: number): ActuatorCommand {
    const hz = horizontal(l);
    const geo = this.geometry(l);
    const brakeDir = hz.speed > 1 ? hz.vh.scale(-1).normalize() : l.up();
    const torque = l.attitudeCommand(brakeDir);
    const aMax = LANDER.thrustMax / l.mass();
    const vAlong = Math.max(0, l.v.dot(geo.t));
    const need = (vAlong * vAlong) / (2 * Math.max(geo.d, 1));
    if (need >= PDI_FRACTION * aMax || agl < 3000 || (geo.d < 20_000 && vAlong < 50)) {
      this.mode = 'braking';
      this.pdiDone = true;
      this.emit({ type: 'ap.pdi', distanceKm: Math.round(geo.d / 1000) });
    }
    return { throttle: 0, torque };
  }

  private geometry(l: LanderSim): { u: Vec3; t: Vec3; c: Vec3; d: Vec3['x'] } {
    const u = l.up();
    const T = this.target(l).normalize();
    let g = T.sub(u.scale(u.dot(T)));
    const d = Math.acos(clamp(u.dot(T), -1, 1)) * MOON_RADIUS;
    if (g.length() < 1e-9) {
      const hz = horizontal(l);
      g = hz.speed > 1e-6 ? hz.vh : new Vec3(0, 0, 1).cross(u);
    }
    const t = g.normalize();
    return { u, t, c: u.cross(t), d };
  }

  private command(l: LanderSim, a: Vec3, maxTilt: number): ActuatorCommand {
    const u = l.up();
    // Tilt limit: keep the horizontal part within tan(maxTilt) of the vertical part.
    const av = Math.max(0.05, a.dot(u));
    let ah = a.sub(u.scale(a.dot(u)));
    const lim = maxTilt >= Math.PI / 2 ? Infinity : av * Math.tan(maxTilt);
    if (ah.length() > lim) ah = ah.scale(lim / ah.length());
    let cmd = u.scale(av).add(ah);
    const aMax = (LANDER.thrustMax / l.mass()) * 0.98;
    if (cmd.length() > aMax) {
      // Vertical first, the horizontal component gets what is left.
      const v = Math.min(av, aMax);
      const hRoom = Math.sqrt(Math.max(0, aMax * aMax - v * v));
      const hl = ah.length();
      cmd = u.scale(v).add(hl > 1e-9 ? ah.scale(Math.min(1, hRoom / hl)) : Vec3.ZERO);
    }
    this.lastAccel = cmd;
    const dir = cmd.normalize();
    const torque = l.attitudeCommand(dir);
    const err = Math.acos(clamp(l.axis().dot(dir), -1, 1));
    let thr = (cmd.length() * l.mass()) / LANDER.thrustMax;
    thr = err < Math.PI / 4 ? thr / Math.max(0.6, Math.cos(err)) : LANDER.minThrottle;
    return { throttle: clamp(thr, LANDER.minThrottle, 1), torque };
  }

  private braking(l: LanderSim, agl: number): ActuatorCommand {
    const geo = this.geometry(l);
    const hz = horizontal(l);
    const r = l.r.length();
    const gEff = MOON_MU / (r * r) - (hz.speed * hz.speed) / r;
    const vAlong = l.v.dot(geo.t);
    const vCross = l.v.dot(geo.c);
    const vz = l.v.dot(geo.u);
    const dEff = Math.max(geo.d, 30);
    const aAlong = vAlong > 0 ? -(vAlong * vAlong) / (2 * dEff) : 0.3 * (geo.d / 50) - 0.6 * vAlong;
    const tGo = (2 * geo.d) / Math.max(vAlong, 5);
    const aCross = -2 * vCross / Math.max(tGo, 6);
    const vzRef = clamp(-(agl - BRAKING_END_HEIGHT) / Math.max(tGo, 8), -60, 2);
    const av = gEff + 0.5 * (vzRef - vz);
    const a = geo.u.scale(av).addScaled(geo.t, aAlong).addScaled(geo.c, aCross);
    if (agl < 220 || (geo.d < 350 && hz.speed < 12)) {
      this.mode = 'approach';
      this.emit({ type: 'ap.approach', altitude: Math.round(agl) });
      this.redesignate(l);
    }
    return this.command(l, a, Math.PI / 2);
  }

  /** Looks for the flattest, rock-free spot within 36 m of the target ("redesignation"). */
  private redesignate(l: LanderSim): void {
    if (this.redesignated || this.fuelCritical) return;
    this.redesignated = true;
    const T = l.terrain;
    const score = (x: number, z: number): number => {
      let rock = 0;
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const px = x + i * 2.5;
          const pz = z + j * 2.5;
          rock = Math.max(rock, T.height(px, pz, true) - T.height(px, pz, false));
        }
      }
      return T.slopeAt(x, z, 3) * 4 + rock * 3 + Math.hypot(x - this.targetAx, z - this.targetAz) / 120;
    };
    let best = { x: this.targetAx, z: this.targetAz, s: score(this.targetAx, this.targetAz) };
    const base = best.s;
    for (let i = -6; i <= 6; i++) {
      for (let j = -6; j <= 6; j++) {
        const x = this.targetAx + i * 6;
        const z = this.targetAz + j * 6;
        const s = score(x, z);
        if (s < best.s - 0.02) best = { x, z, s };
      }
    }
    const dx = best.x - this.targetAx;
    const dz = best.z - this.targetAz;
    if (Math.hypot(dx, dz) > 3 && best.s < base) {
      this.targetAx = best.x;
      this.targetAz = best.z;
      const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : dz > 0 ? 'north' : 'south';
      this.emit({ type: 'ap.redesignate', meters: Math.round(Math.hypot(dx, dz)), dir });
    }
  }

  private approach(l: LanderSim, agl: number): ActuatorCommand {
    const geo = this.geometry(l);
    const hz = horizontal(l);
    const r = l.r.length();
    const gEff = MOON_MU / (r * r) - (hz.speed * hz.speed) / r;
    const vz = l.v.dot(geo.u);
    const e = geo.t.scale(geo.d);
    const eLen = geo.d;
    const vDesMag = Math.min(14, 0.12 * eLen);
    const vDes = eLen > 1e-6 ? e.scale(vDesMag / eLen) : Vec3.ZERO;
    const ah = vDes.sub(hz.vh).scale(0.6);
    let vzRef = -clamp(0.1 * agl, 1.0, 14);
    if (eLen > 20 && agl < 60) vzRef = clamp((45 - agl) * 0.2, -2, 2);
    if (hz.speed > 2.5 && agl < 12) vzRef = Math.max(vzRef, -0.3);
    if (agl < 4) vzRef = -0.9;
    if (this.fuelCritical) vzRef = Math.min(vzRef * 1.5, -1.2);
    const av = gEff + 0.9 * (vzRef - vz);
    if (agl < 15 && !this.terminalAnnounced) {
      this.terminalAnnounced = true;
      this.emit({ type: 'ap.terminal' });
    }
    if (this.handover && !this.handedOver && agl < HANDOVER_ALTITUDE) {
      this.handedOver = true;
      this.mode = 'done';
      l.setControl('manual');
      this.emit({ type: 'ap.handover' });
    }
    return this.command(l, geo.u.scale(av).add(ah), APPROACH_TILT);
  }

  snapshot(): AutopilotSnapshot {
    return {
      mode: this.mode,
      handover: this.handover,
      handedOver: this.handedOver,
      targetAx: this.targetAx,
      targetAz: this.targetAz,
      redesignated: this.redesignated,
      terminalAnnounced: this.terminalAnnounced,
      fuelCritical: this.fuelCritical,
      gearAnnounced: this.gearAnnounced,
      pdiDone: this.pdiDone,
      waitAnnounced: this.waitAnnounced,
    };
  }

  static fromSnapshot(s: AutopilotSnapshot): LandingAutopilot {
    const a = new LandingAutopilot();
    Object.assign(a, s);
    return a;
  }
}

export function horizontal(l: LanderSim): { vh: Vec3; speed: number } {
  const u = l.up();
  const vh = l.v.sub(u.scale(l.v.dot(u)));
  return { vh, speed: vh.length() };
}

/** Perilune radius of the osculating two-body orbit (inertial velocity relative to the Moon). */
export function periluneRadius(r: Vec3, vFixed: Vec3): number {
  const v = vFixed.add(MOON_OMEGA.cross(r));
  const rl = r.length();
  const eps = v.lengthSq() / 2 - MOON_MU / rl;
  const h = r.cross(v).length();
  const p = (h * h) / MOON_MU;
  if (Math.abs(eps) < 1e-9) return p / 2;
  const a = -MOON_MU / (2 * eps);
  const e = Math.sqrt(Math.max(0, 1 - p / a));
  return p / (1 + e);
}
