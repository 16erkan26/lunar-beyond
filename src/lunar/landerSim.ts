import { clamp } from '../core/math';
import { G0, MOON_MU, MOON_RADIUS } from '../physics/constants';
import { Quat } from '../physics/quat';
import { Vec3 } from '../physics/vec3';
import type { LandingSite } from './landingSites';
import { MOON_OMEGA, SiteFrame } from './moonFrame';
import { Terrain } from './terrain';

/**
 * Lunar descent and landing simulation (render-independent, deterministic).
 *
 * Model (documented in the README):
 * - Moon-fixed rotating frame (moonFrame.ts), point-mass lunar gravity μ/r²
 *   (≈ 1.62 m/s² at the surface) plus Coriolis and centrifugal terms. No atmosphere.
 *   Earth's tidal pull is neglected (patched conic, as in the voyage).
 * - 6-DOF rigid body: quaternion attitude, diagonal inertia of a 3.7 m × 12 m cylinder
 *   scaled with the current mass, RCS torques (attitude jets) and a throttleable main
 *   engine on the body +Y axis through the centre of mass. Mass decreases with the
 *   propellant flow (Isp).
 * - Four landing legs: each foot is a spring-damper along the local terrain normal with
 *   a finite stroke; beyond the stroke the strut bottoms out (very stiff, damage). Feet
 *   have Coulomb friction (viscously regularised), so the lander can slide on slopes and
 *   tip over. The hull, nozzle and top have stiff contact points (crash / tip detection).
 * - Semi-implicit Euler with adaptive sub-steps (1/240 s near the ground).
 */
export const LANDER = Object.freeze({
  /** Centre of mass above the foot plane with legs extended (m). */
  cgHeight: 5.0,
  footRadius: 3.4,
  footAngles: [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4] as const,
  /** Stowed foot position (radius, y relative to CG). */
  stowedRadius: 2.0,
  stowedY: -2.4,
  legAttachRadius: 1.85,
  legAttachY: -2.6,
  stroke: 0.5,
  legK: 60_000,
  legC: 13_000,
  /** Bottomed-out strut stiffness. */
  legKHard: 1_500_000,
  friction: 0.6,
  frictionC: 15_000,
  hullRadius: 1.85,
  /** Body extents relative to the CG (m). */
  bottomY: -3.4,
  topY: 8.6,
  nozzleY: -4.6,
  hullK: 800_000,
  hullC: 60_000,
  thrustMax: 45_000,
  isp: 450,
  minThrottle: 0.1,
  spoolRate: 1.6,
  ignitionDelay: 0.5,
  /** Max RCS torque per axis (N·m). */
  rcsTorque: 26_000,
  rcsIsp: 280,
  rcsArm: 2,
  gearTime: 4,
  /** Manual (SAS) rate authority (rad/s). */
  manualRate: 0.22,
});

export type LanderOutcome = 'soft' | 'hard' | 'tipped' | 'fuelOut' | 'crash';
export type LanderPhase = 'flight' | 'landed' | 'destroyed';
export type LanderControl = 'auto' | 'manual';

export type LanderEvent =
  | { type: 'lander.gear'; deployed: boolean }
  | { type: 'lander.engine'; on: boolean }
  | { type: 'lander.contact'; speed: number }
  | { type: 'lander.legBottom'; leg: number }
  | { type: 'lander.fuelLow' }
  | { type: 'lander.fuelOut' }
  | { type: 'lander.landed'; outcome: LanderOutcome; vImpact: number; hImpact: number; tiltDeg: number }
  | { type: 'lander.control'; mode: LanderControl };

export interface ManualInput {
  throttle: number;
  pitch: number;
  roll: number;
  yaw: number;
}

export interface LegState {
  compression: number;
  contact: boolean;
  bottomed: boolean;
}

export interface LanderSnapshot {
  site: LandingSite;
  r: [number, number, number];
  v: [number, number, number];
  q: [number, number, number, number];
  w: [number, number, number];
  dryMass: number;
  propellant: number;
  propellantCapacity: number;
  throttle: number;
  level: number;
  engineOn: boolean;
  ignitionTimer: number;
  gearCmd: boolean;
  gear: number;
  control: LanderControl;
  sas: boolean;
  phase: LanderPhase;
  outcome: LanderOutcome | null;
  firstContact: boolean;
  vImpact: number;
  hImpact: number;
  maxHullSpeed: number;
  bottomed: boolean;
  fuelOutInFlight: boolean;
  fuelLowWarned: boolean;
  settleTimer: number;
  contactTimer: number;
  health: number;
  time: number;
}

export interface LanderTelemetry {
  altitude: number;
  verticalSpeed: number;
  /** Horizontal velocity in the local East/North frame (m/s). */
  hEast: number;
  hNorth: number;
  horizontalSpeed: number;
  speed: number;
  propellant: number;
  fuelFraction: number;
  mass: number;
  throttle: number;
  level: number;
  engineOn: boolean;
  thrust: number;
  twr: number;
  tiltDeg: number;
  /** Pitch (+ nose toward north) and roll (+ toward east) of the thrust axis from vertical (deg). */
  pitchDeg: number;
  rollDeg: number;
  headingDeg: number;
  gear: number;
  gearCmd: boolean;
  contact: boolean;
  legs: LegState[];
  distanceToSite: number;
  control: LanderControl;
  sas: boolean;
  phase: LanderPhase;
  outcome: LanderOutcome | null;
  health: number;
  /** Ideal Δv left (m/s). */
  deltaV: number;
}

/** Result of one RCS / engine command set for a step. */
export interface ActuatorCommand {
  /** Desired throttle 0..1 (0 = engine off). */
  throttle: number;
  /** Body-frame torque command, each axis −1..1 of the RCS authority. */
  torque: Vec3;
}

const SAFE_SPEED = 3.2;
const CRASH_SPEED = 6;
const TIP_ANGLE = (35 * Math.PI) / 180;
const SOFT_TILT = (15 * Math.PI) / 180;

export class LanderSim {
  readonly frame: SiteFrame;
  readonly terrain: Terrain;
  r: Vec3;
  v: Vec3;
  q: Quat;
  /** Body-frame angular velocity (rad/s). */
  w: Vec3 = Vec3.ZERO;
  dryMass: number;
  propellant: number;
  propellantCapacity: number;
  /** Commanded throttle (0 = engine off). */
  throttle = 0;
  /** Engine thrust level 0..1. */
  level = 0;
  engineOn = false;
  ignitionTimer = 0;
  gearCmd = false;
  /** Gear extension 0..1. */
  gear = 0;
  control: LanderControl = 'auto';
  sas = true;
  phase: LanderPhase = 'flight';
  outcome: LanderOutcome | null = null;
  firstContact = false;
  vImpact = 0;
  hImpact = 0;
  maxHullSpeed = 0;
  bottomed = false;
  fuelOutInFlight = false;
  fuelLowWarned = false;
  settleTimer = 0;
  contactTimer = 0;
  health = 1;
  time = 0;
  legs: LegState[] = [0, 1, 2, 3].map(() => ({ compression: 0, contact: false, bottomed: false }));
  /** Last actuator command (rendering: RCS puffs). */
  lastTorque: Vec3 = Vec3.ZERO;
  /** Felt acceleration in the body frame (m/s²): thrust + contacts. For the interior. */
  specificForceBody: Vec3 = Vec3.ZERO;

  private events: LanderEvent[] = [];

  constructor(
    readonly site: LandingSite,
    init: { r: Vec3; v: Vec3; q?: Quat; dryMass: number; propellant: number; propellantCapacity: number },
  ) {
    this.frame = new SiteFrame(site.longitude);
    this.terrain = new Terrain(site.terrain);
    this.r = init.r;
    this.v = init.v;
    this.dryMass = init.dryMass;
    this.propellant = init.propellant;
    this.propellantCapacity = init.propellantCapacity;
    this.q = init.q ?? LanderSim.retrogradeAttitude(init.r, init.v);
  }

  /** Attitude with the engine axis (+Y) along −v and body −Z toward local up. */
  static retrogradeAttitude(r: Vec3, v: Vec3): Quat {
    const y = v.length() > 1e-3 ? v.scale(-1).normalize() : r.normalize();
    let z = r.normalize().scale(-1);
    z = z.sub(y.scale(z.dot(y)));
    if (z.length() < 1e-6) z = new Vec3(0, 0, 1);
    z = z.normalize();
    const x = y.cross(z).normalize();
    return Quat.fromBasis(x, y, z);
  }

  mass(): number {
    return this.dryMass + this.propellant;
  }

  /** Inertia tensor diagonal (body axes) for the current mass. */
  inertia(): Vec3 {
    const m = this.mass();
    const rr = LANDER.hullRadius * LANDER.hullRadius;
    const lat = (m * (3 * rr + 12 * 12)) / 12;
    return new Vec3(lat, (m * rr) / 2, lat);
  }

  up(): Vec3 {
    return this.r.normalize();
  }

  axis(): Vec3 {
    return this.q.rotate(new Vec3(0, 1, 0));
  }

  terrainHeightAt(p: Vec3, rocks = true): number {
    const a = this.frame.arc(p);
    return this.terrain.height(a.ax, a.az, rocks);
  }

  /** Altitude of the centre of mass above the terrain minus the CG height (≈ feet clearance). */
  altitude(): number {
    return this.r.length() - MOON_RADIUS - this.terrainHeightAt(this.r) - LANDER.cgHeight;
  }

  /** Target point on the surface: the site centre (Moon-fixed). */
  siteCentre(): Vec3 {
    return this.frame.point(0, this.terrain.height(0, 0, false), 0);
  }

  drainEvents(): LanderEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  private emit(e: LanderEvent): void {
    this.events.push(e);
  }

  setControl(mode: LanderControl): void {
    if (this.control === mode || this.phase !== 'flight') return;
    this.control = mode;
    this.emit({ type: 'lander.control', mode });
  }

  setGear(deployed: boolean): void {
    if (this.gearCmd === deployed || this.phase !== 'flight') return;
    this.gearCmd = deployed;
    this.emit({ type: 'lander.gear', deployed });
  }

  /** Converts manual stick input into an actuator command (SAS = rate command / attitude hold). */
  manualCommand(input: ManualInput): ActuatorCommand {
    const I = this.inertia();
    if (this.sas) {
      const wd = new Vec3(-input.pitch * LANDER.manualRate, input.yaw * LANDER.manualRate, -input.roll * LANDER.manualRate);
      const k = 2.5;
      const tq = new Vec3(
        (I.x * k * (wd.x - this.w.x)) / LANDER.rcsTorque,
        (I.y * k * (wd.y - this.w.y)) / LANDER.rcsTorque,
        (I.z * k * (wd.z - this.w.z)) / LANDER.rcsTorque,
      );
      return { throttle: input.throttle, torque: tq };
    }
    return { throttle: input.throttle, torque: new Vec3(-input.pitch, input.yaw, -input.roll) };
  }

  /**
   * Torque command that turns the thrust axis toward `dir` (Moon-fixed unit vector),
   * with a rate limit and a stopping-distance profile. Used by the autopilot.
   */
  attitudeCommand(dir: Vec3, maxRate = 0.26): Vec3 {
    const I = this.inertia();
    const dBody = this.q.unrotate(dir.normalize());
    const yB = new Vec3(0, 1, 0);
    const c = clamp(yB.dot(dBody), -1, 1);
    const angle = Math.acos(c);
    let axis = yB.cross(dBody);
    if (axis.length() < 1e-9) axis = angle > 1 ? new Vec3(1, 0, 0) : Vec3.ZERO;
    axis = axis.normalize();
    const alpha = LANDER.rcsTorque / Math.max(I.x, I.z);
    const rate = Math.min(maxRate, Math.sqrt(2 * alpha * 0.6 * angle), 1.2 * angle);
    const wd = axis.scale(rate);
    const k = 3;
    return new Vec3(
      clamp((I.x * k * (wd.x - this.w.x)) / LANDER.rcsTorque, -1, 1),
      clamp((I.y * k * (0 - this.w.y)) / LANDER.rcsTorque, -1, 1),
      clamp((I.z * k * (wd.z - this.w.z)) / LANDER.rcsTorque, -1, 1),
    );
  }

  /**
   * Advances the simulation by dt. The controller (autopilot or pilot input) is
   * evaluated on every sub-step, like a real flight computer.
   */
  step(dt: number, control: (l: LanderSim) => ActuatorCommand): void {
    if (this.phase !== 'flight') {
      this.level = Math.max(0, this.level - 4 * dt);
      this.specificForceBody = this.phase === 'landed' ? this.q.unrotate(this.up().scale(MOON_MU / this.r.lengthSq())) : Vec3.ZERO;
      this.time += dt;
      return;
    }
    let remaining = dt;
    while (remaining > 1e-9 && this.phase === 'flight') {
      const agl = this.altitude();
      const coarse = !this.engineOn && agl > 3000;
      const hMax = agl < 60 ? 1 / 240 : coarse ? 1 / 20 : 1 / 120;
      const h = Math.min(remaining, hMax);
      this.applyCommand(control(this), h);
      this.substep(h, this.lastTorque, agl);
      remaining -= h;
    }
    this.time += dt;
  }

  private applyCommand(cmd: ActuatorCommand, h: number): void {
    const t = cmd.torque;
    // Small commands are inside the RCS deadband.
    const db = (x: number): number => (Math.abs(x) < 0.02 ? 0 : x);
    this.lastTorque = new Vec3(db(t.x), db(t.y), db(t.z));
    const want = cmd.throttle > 0.02 && this.propellant > 0;
    if (want && !this.engineOn) {
      this.engineOn = true;
      this.ignitionTimer = LANDER.ignitionDelay;
      this.emit({ type: 'lander.engine', on: true });
    } else if (!want && this.engineOn) {
      this.engineOn = false;
      this.emit({ type: 'lander.engine', on: false });
    }
    this.throttle = want ? clamp(cmd.throttle, LANDER.minThrottle, 1) : 0;
    const gTarget = this.gearCmd ? 1 : 0;
    if (this.gear !== gTarget) {
      const d = h / LANDER.gearTime;
      this.gear = Math.abs(gTarget - this.gear) <= d ? gTarget : this.gear + Math.sign(gTarget - this.gear) * d;
    }
  }

  private substep(h: number, torqueCmd: Vec3, agl: number): void {
    const L = LANDER;
    // Engine level.
    if (this.engineOn) {
      if (this.ignitionTimer > 0) {
        this.ignitionTimer -= h;
      } else {
        this.level += clamp(this.throttle - this.level, -L.spoolRate * h, L.spoolRate * h);
      }
    } else {
      this.level = Math.max(0, this.level - 4 * h);
    }
    let thrust = this.propellant > 0 ? this.level * L.thrustMax : 0;
    const mdot = thrust / (L.isp * G0);
    const tq = new Vec3(clamp(torqueCmd.x, -1, 1), clamp(torqueCmd.y, -1, 1), clamp(torqueCmd.z, -1, 1)).scale(L.rcsTorque);
    const rcsMdot = (Math.abs(tq.x) + Math.abs(tq.y) + Math.abs(tq.z)) / (L.rcsArm * L.rcsIsp * G0 * 20);
    let dm = (mdot + rcsMdot) * h;
    if (dm >= this.propellant) {
      dm = this.propellant;
      if (this.propellant > 0) {
        this.propellant = 0;
        if (agl > 1) this.fuelOutInFlight = true;
        this.emit({ type: 'lander.fuelOut' });
      }
      thrust = 0;
    }
    this.propellant -= dm;
    if (!this.fuelLowWarned && this.propellant < 0.08 * this.propellantCapacity) {
      this.fuelLowWarned = true;
      this.emit({ type: 'lander.fuelLow' });
    }

    const m = this.mass();
    const axis = this.axis();
    let force = axis.scale(thrust);
    let torqueBody = tq;

    // Contacts (only evaluated near the ground).
    let anyContact = false;
    if (agl < 25) {
      const c = this.contacts(h);
      force = force.add(c.force);
      torqueBody = torqueBody.add(this.q.unrotate(c.torque));
      anyContact = c.any;
    } else {
      for (const l of this.legs) {
        l.contact = false;
        l.compression = 0;
      }
    }

    this.specificForceBody = this.q.unrotate(force.scale(1 / m));
    const r = this.r;
    const r2 = r.lengthSq();
    const grav = r.scale(-MOON_MU / (r2 * Math.sqrt(r2)));
    const coriolis = MOON_OMEGA.cross(this.v).scale(-2);
    const centrifugal = MOON_OMEGA.cross(MOON_OMEGA.cross(r)).scale(-1);
    const acc = force.scale(1 / m).add(grav).add(coriolis).add(centrifugal);
    this.v = this.v.addScaled(acc, h);
    this.r = this.r.addScaled(this.v, h);

    const I = this.inertia();
    const w = this.w;
    const Iw = new Vec3(I.x * w.x, I.y * w.y, I.z * w.z);
    const gyro = w.cross(Iw);
    const wdot = new Vec3((torqueBody.x - gyro.x) / I.x, (torqueBody.y - gyro.y) / I.y, (torqueBody.z - gyro.z) / I.z);
    this.w = this.w.addScaled(wdot, h);
    this.q = this.q.integrate(this.w, h);

    if (anyContact) this.checkSettled(h);
    else {
      this.settleTimer = 0;
    }
  }

  private contacts(h: number): { force: Vec3; torque: Vec3; any: boolean } {
    const L = LANDER;
    let force = Vec3.ZERO;
    let torque = Vec3.ZERO;
    let any = false;
    const legsActive = this.gear > 0.999;
    const pts: { body: Vec3; kind: 'leg' | 'hull' | 'top'; leg: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const a = L.footAngles[i]!;
      const rad = L.stowedRadius + (L.footRadius - L.stowedRadius) * this.gear;
      const y = L.stowedY + (-L.cgHeight - L.stowedY) * this.gear;
      pts.push({ body: new Vec3(Math.cos(a) * rad, y, Math.sin(a) * rad), kind: legsActive ? 'leg' : 'hull', leg: i });
    }
    pts.push({ body: new Vec3(0, L.nozzleY, 0), kind: 'hull', leg: -1 });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      pts.push({ body: new Vec3(Math.cos(a) * L.hullRadius, L.bottomY, Math.sin(a) * L.hullRadius), kind: 'hull', leg: -1 });
      pts.push({ body: new Vec3(Math.cos(a) * L.hullRadius, 1.5, Math.sin(a) * L.hullRadius), kind: 'top', leg: -1 });
      pts.push({ body: new Vec3(Math.cos(a) * L.hullRadius, L.topY, Math.sin(a) * L.hullRadius), kind: 'top', leg: -1 });
    }
    for (const l of this.legs) {
      l.contact = false;
      l.compression = 0;
    }
    for (const p of pts) {
      const arm = this.q.rotate(p.body);
      const world = this.r.add(arm);
      const len = world.length();
      const a = this.frame.arc(world);
      const ground = MOON_RADIUS + this.terrain.height(a.ax, a.az, true);
      const depth = ground - len;
      if (depth <= 0) continue;
      any = true;
      // Terrain normal in the local frame at the contact point.
      const [nx, ny, nz] = this.terrain.normal(a.ax, a.az, true);
      const U = world.scale(1 / len);
      let E = new Vec3(0, 0, 1).cross(U);
      E = E.length() > 1e-9 ? E.normalize() : new Vec3(1, 0, 0);
      const N = U.cross(E);
      const n = E.scale(nx).addScaled(U, ny).addScaled(N, nz).normalize();
      const pen = depth * ny;
      const vp = this.v.add(this.q.rotate(this.w.cross(p.body)));
      const vn = vp.dot(n);
      const vt = vp.sub(n.scale(vn));
      let fn: number;
      let mu: number;
      if (p.kind === 'leg') {
        const leg = this.legs[p.leg]!;
        leg.contact = true;
        leg.compression = Math.min(pen, L.stroke);
        fn = L.legK * Math.min(pen, L.stroke) - L.legC * vn;
        if (pen > L.stroke) {
          fn += L.legKHard * (pen - L.stroke);
          if (!leg.bottomed) {
            leg.bottomed = true;
            this.bottomed = true;
            this.health = Math.max(0, this.health - 0.15);
            this.emit({ type: 'lander.legBottom', leg: p.leg });
          }
        }
        mu = L.friction;
      } else {
        fn = L.hullK * pen - L.hullC * vn;
        mu = 0.8;
        const sp = -vn;
        if (sp > this.maxHullSpeed) this.maxHullSpeed = sp;
        if (p.kind === 'top' && this.outcome === null) this.outcome = 'tipped';
        if (sp > 2.5) this.health = Math.max(0, this.health - sp * 0.05);
      }
      if (!this.firstContact) {
        this.firstContact = true;
        const up = this.up();
        this.vImpact = Math.max(0, -this.v.dot(up));
        this.hImpact = this.v.sub(up.scale(this.v.dot(up))).length();
        this.emit({ type: 'lander.contact', speed: this.vImpact });
      }
      fn = Math.max(0, fn);
      const vtl = vt.length();
      const ft = vtl > 1e-6 ? vt.scale(-Math.min(mu * fn, L.frictionC * vtl) / vtl) : Vec3.ZERO;
      const f = n.scale(fn).add(ft);
      force = force.add(f);
      torque = torque.add(arm.cross(f));
    }
    void h;
    return { force, torque, any };
  }

  tilt(): number {
    return Math.acos(clamp(this.axis().dot(this.up()), -1, 1));
  }

  private checkSettled(h: number): void {
    this.contactTimer += h;
    // A vehicle that falls over hits the ground with its side: that is a tip-over, not
    // an impact crash (it is still the end of the landing).
    const crash = this.vImpact > CRASH_SPEED * 1.6 || (this.outcome !== 'tipped' && (this.maxHullSpeed > 4 || this.health <= 0));
    if (crash) {
      this.finish(this.fuelOutInFlight ? 'fuelOut' : 'crash', true);
      return;
    }
    const slow = this.v.length() < 0.08 && this.w.length() < 0.03;
    this.settleTimer = slow ? this.settleTimer + h : 0;
    if (this.settleTimer > 1.5 || this.contactTimer > 60) {
      const tilt = this.tilt();
      let o: LanderOutcome;
      if (this.outcome === 'tipped' || tilt > TIP_ANGLE) o = 'tipped';
      else if (this.vImpact > CRASH_SPEED || this.maxHullSpeed > 2.5) o = this.fuelOutInFlight ? 'fuelOut' : 'crash';
      else if (this.vImpact > SAFE_SPEED || this.bottomed || tilt > SOFT_TILT || this.maxHullSpeed > 0.8)
        o = this.fuelOutInFlight ? 'fuelOut' : 'hard';
      else o = 'soft';
      this.finish(o, o === 'crash' || (o === 'fuelOut' && (this.vImpact > CRASH_SPEED || this.maxHullSpeed > 2.5)));
    }
  }

  private finish(o: LanderOutcome, destroyed: boolean): void {
    this.outcome = o;
    this.phase = destroyed ? 'destroyed' : 'landed';
    if (o === 'hard') this.health = Math.min(this.health, 0.7);
    if (destroyed) this.health = 0;
    this.v = Vec3.ZERO;
    this.w = Vec3.ZERO;
    if (this.engineOn) {
      this.engineOn = false;
      this.emit({ type: 'lander.engine', on: false });
    }
    this.throttle = 0;
    this.emit({
      type: 'lander.landed',
      outcome: o,
      vImpact: this.vImpact,
      hImpact: this.hImpact,
      tiltDeg: (this.tilt() * 180) / Math.PI,
    });
  }

  /** Whether the crew can leave the vehicle (landed upright). */
  canEva(): boolean {
    return this.phase === 'landed' && (this.outcome === 'soft' || this.outcome === 'hard' || this.outcome === 'fuelOut');
  }

  deltaV(): number {
    const m = this.mass();
    return LANDER.isp * G0 * Math.log(m / this.dryMass);
  }

  telemetry(): LanderTelemetry {
    const up = this.up();
    const E0 = new Vec3(0, 0, 1).cross(up).normalize();
    const N0 = up.cross(E0);
    const vz = this.v.dot(up);
    const hE = this.v.dot(E0);
    const hN = this.v.dot(N0);
    const ax = this.axis();
    const tilt = this.tilt();
    const fwd = this.q.rotate(new Vec3(0, 0, -1));
    const site = this.siteCentre();
    const ang = Math.acos(clamp(site.normalize().dot(up), -1, 1));
    const m = this.mass();
    const thrust = this.engineOn ? this.level * LANDER.thrustMax : 0;
    return {
      altitude: this.altitude(),
      verticalSpeed: vz,
      hEast: hE,
      hNorth: hN,
      horizontalSpeed: Math.hypot(hE, hN),
      speed: this.v.length(),
      propellant: this.propellant,
      fuelFraction: this.propellantCapacity > 0 ? this.propellant / this.propellantCapacity : 0,
      mass: m,
      throttle: this.throttle,
      level: this.level,
      engineOn: this.engineOn,
      thrust,
      twr: thrust / (m * (MOON_MU / this.r.lengthSq())),
      tiltDeg: (tilt * 180) / Math.PI,
      pitchDeg: (Math.asin(clamp(ax.dot(N0), -1, 1)) * 180) / Math.PI,
      rollDeg: (Math.asin(clamp(ax.dot(E0), -1, 1)) * 180) / Math.PI,
      headingDeg: ((Math.atan2(fwd.dot(E0), fwd.dot(N0)) * 180) / Math.PI + 360) % 360,
      gear: this.gear,
      gearCmd: this.gearCmd,
      contact: this.legs.some((l) => l.contact),
      legs: this.legs.map((l) => ({ ...l })),
      distanceToSite: ang * MOON_RADIUS,
      control: this.control,
      sas: this.sas,
      phase: this.phase,
      outcome: this.outcome,
      health: this.health,
      deltaV: this.deltaV(),
    };
  }

  snapshot(): LanderSnapshot {
    return {
      site: JSON.parse(JSON.stringify(this.site)) as LandingSite,
      r: this.r.toArray(),
      v: this.v.toArray(),
      q: this.q.toArray(),
      w: this.w.toArray(),
      dryMass: this.dryMass,
      propellant: this.propellant,
      propellantCapacity: this.propellantCapacity,
      throttle: this.throttle,
      level: this.level,
      engineOn: this.engineOn,
      ignitionTimer: this.ignitionTimer,
      gearCmd: this.gearCmd,
      gear: this.gear,
      control: this.control,
      sas: this.sas,
      phase: this.phase,
      outcome: this.outcome,
      firstContact: this.firstContact,
      vImpact: this.vImpact,
      hImpact: this.hImpact,
      maxHullSpeed: this.maxHullSpeed,
      bottomed: this.bottomed,
      fuelOutInFlight: this.fuelOutInFlight,
      fuelLowWarned: this.fuelLowWarned,
      settleTimer: this.settleTimer,
      contactTimer: this.contactTimer,
      health: this.health,
      time: this.time,
    };
  }

  static fromSnapshot(s: LanderSnapshot): LanderSim {
    const l = new LanderSim(s.site, {
      r: Vec3.fromArray(s.r),
      v: Vec3.fromArray(s.v),
      q: Quat.fromArray(s.q),
      dryMass: s.dryMass,
      propellant: s.propellant,
      propellantCapacity: s.propellantCapacity,
    });
    l.w = Vec3.fromArray(s.w);
    l.throttle = s.throttle;
    l.level = s.level;
    l.engineOn = s.engineOn;
    l.ignitionTimer = s.ignitionTimer;
    l.gearCmd = s.gearCmd;
    l.gear = s.gear;
    l.control = s.control;
    l.sas = s.sas;
    l.phase = s.phase;
    l.outcome = s.outcome;
    l.firstContact = s.firstContact;
    l.vImpact = s.vImpact;
    l.hImpact = s.hImpact;
    l.maxHullSpeed = s.maxHullSpeed;
    l.bottomed = s.bottomed;
    l.fuelOutInFlight = s.fuelOutInFlight;
    l.fuelLowWarned = s.fuelLowWarned;
    l.settleTimer = s.settleTimer;
    l.contactTimer = s.contactTimer;
    l.health = s.health;
    l.time = s.time;
    return l;
  }
}
