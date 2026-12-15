import type { TimeRegime } from '../core/config';
import { clamp } from '../core/math';
import type { Rng } from '../core/random';
import { EARTH_MU, EARTH_RADIUS, G0, MOON_MU, MOON_RADIUS } from '../physics/constants';
import { MOON_SOI, moonPosition, moonVelocity } from '../physics/moonEphemeris';
import { orbitSummary } from '../physics/orbit';
import { Vec3 } from '../physics/vec3';
import { thrustAtPressure } from '../rocket/definitions';
import type { Vehicle } from '../rocket/vehicle';
import type { SimEvent } from './events';
import {
  APPROACH_ARRIVAL_RANGE,
  APPROACH_PREP_RANGE,
  CORRECTION_THRESHOLD,
  dvFromPropellant,
  lunarOrbitInsertionDv,
  planTli,
  predictEncounter,
  propellantForDv,
  solveCorrection,
  TLI_TARGET_APOAPSIS,
  TLI_WINDOW_HALF_WIDTH,
  type EncounterPrediction,
  PERILUNE_TARGET_ALTITUDE,
  type TliPlan,
} from './navigation';
import type { ShipSystems } from './shipSystems';
import { conicInfo } from './navigation';
import { generateLandingSites, type LandingSite } from '../lunar/landingSites';

/**
 * Phase 3 continues past 'approach': coast to perilune → LOI burn → lunar orbit →
 * descent (LanderSim) → landed. 'arrived' only exists in Phase 2 saves (migrated) and
 * is treated like 'loiCoast'. 'lost' = escaped from the Moon after a failed capture.
 */
export type VoyagePhase =
  | 'ascent'
  | 'parkingOrbit'
  | 'tliBurn'
  | 'translunar'
  | 'approach'
  | 'arrived'
  | 'loiCoast'
  | 'loiBurn'
  | 'lunarOrbit'
  | 'descent'
  | 'landed'
  | 'lost';

/** Throttle used by the "burn" command: below the engine damage threshold. */
export const SAFE_BURN_THROTTLE = 0.9;
/** Course checks after TLI cutoff (s). */
export const CHECK_OFFSETS = [3 * 3600, 28 * 3600, 50 * 3600];
/** Window of the venting disturbance after TLI cutoff (s). */
const DISTURBANCE_WINDOW: [number, number] = [14 * 3600, 22 * 3600];
const DISTURBANCE_DV: [number, number] = [1.4, 2.4];
/** Window of the coolant-pump failure after TLI cutoff (s). */
const FAILURE_WINDOW: [number, number] = [7 * 3600, 12 * 3600];
/** Before the ideal ignition the clock returns to real time this many sim seconds early. */
export const TLI_REALTIME_LEAD = 120;
/** Attitude alignment tolerance for the checklist (rad). */
const ATTITUDE_TOLERANCE = (5 * Math.PI) / 180;
const SYSTEMS_TEST_DURATION = 3;
/** Attitude error below which an armed burn ignites (rad). */
const BURN_ALIGNMENT = (0.5 * Math.PI) / 180;
/** LOI cutoff: apolune no higher than the current radius plus this margin (m). */
const LOI_APOLUNE_MARGIN = 25_000;
/** Perilune error accepted without the final approach trim (m). */
const PERILUNE_TOLERANCE = 15_000;
/** The clock returns to real time this many sim seconds before LOI ignition. */
export const LOI_REALTIME_LEAD = 150;

export type ChecklistItem = 'pending' | 'running' | 'passed' | 'failed';

export interface CorrectionState {
  n: number;
  /** Remaining inertial Δv vector (m/s). */
  remaining: [number, number, number];
  total: number;
  deviation: number;
}

export interface VoyageSnapshot {
  phase: VoyagePhase;
  moonAngle0: number;
  apoBias: number;
  pointingBias: number;
  tliStart: number | null;
  tliCutoff: number | null;
  windowAnnounced: number | null;
  windowOpenAnnounced: number | null;
  windowMissed: number | null;
  checks: number[];
  disturbanceTime: number | null;
  disturbanceDv: [number, number, number];
  correction: CorrectionState | null;
  correctionsDone: number;
  correctionCount: number;
  soiEntered: boolean;
  systemsTest: ChecklistItem;
  systemsTestTimer: number;
  attitudeChecked: boolean;
  fuelChecked: boolean;
  checklistAnnounced: boolean;
  arrivedOffset: [number, number, number] | null;
  burnArmed: boolean;
  /** Phase 3 (save v3). */
  loiWindowAnnounced?: boolean;
  loiMissed?: boolean;
  loiStart?: number | null;
  sites?: LandingSite[] | null;
}

/** Lunar orbit insertion plan around the predicted perilune. */
export interface LoiPlan {
  timeToPerilune: number;
  periluneAltitude: number;
  dv: number;
  burnTime: number;
  timeToIgnition: number;
  captured: boolean;
}

export interface LunarOrbitInfo {
  periluneAltitude: number;
  apoluneAltitude: number;
  period: number;
  bound: boolean;
  /** Current height above the mean lunar radius (m). */
  altitude: number;
  /** Rate of change of the distance to the Moon's centre (m/s). */
  radialSpeed: number;
  /** Speed relative to the Moon (m/s). */
  speed: number;
}

export interface BurnTarget {
  kind: 'tli' | 'correction' | 'loi';
  /** Inertial attitude (rad, same convention as Vehicle.attitude) to point the engine. */
  attitude: number;
  /** Remaining Δv to deliver (m/s). */
  remaining: number;
  total: number;
  /** Propellant the remaining burn costs with the active stage (kg). */
  propellantCost: number;
  /** Current attitude error (rad, signed). */
  attitudeError: number;
}

export interface VoyageTelemetry {
  phase: VoyagePhase;
  moonDistance: number;
  moonRelSpeed: number;
  earthDistance: number;
  insideSoi: boolean;
  tli: TliPlan | null;
  /** Fraction of the target transfer energy reached during the TLI burn. */
  tliProgress: number;
  burn: BurnTarget | null;
  prediction: EncounterPrediction | null;
  correctionsDone: number;
  correctionPending: boolean;
  /** Seconds of simulated time until lunar approach, or null when unknown. */
  eta: number | null;
  /** Ideal Δv left in the active stage (m/s). */
  stageDv: number;
  /** Δv needed to capture into lunar orbit at the predicted perilune (m/s). */
  loiDv: number | null;
  checklist: { systems: ChecklistItem; attitude: boolean; fuel: boolean; fuelSufficient: boolean | null };
  arrived: boolean;
  loi: LoiPlan | null;
  lunarOrbit: LunarOrbitInfo | null;
}

/** Narrow view of the simulation that the voyage controller drives. */
export interface VoyageHost {
  clock: number;
  vehicle: Vehicle;
  systems: ShipSystems;
  rng: Rng;
  orbitAchieved: boolean;
  emit(e: SimEvent): void;
  cutoff(): void;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Inertial attitude angle of a direction (same convention as Vehicle.attitude). */
export function attitudeOf(d: Vec3): number {
  return Math.atan2(d.x, d.y);
}

/**
 * Drives the translunar part of the mission: parking orbit → TLI window → TLI burn →
 * coast with scheduled navigation checks and course corrections → lunar approach
 * checklist → "approach reached" hold (the hand-over point to Phase 3).
 */
export class Voyage {
  phase: VoyagePhase = 'ascent';
  moonAngle0: number;
  apoBias = 0;
  pointingBias = 0;
  tliStart: number | null = null;
  tliCutoff: number | null = null;
  windowAnnounced: number | null = null;
  windowOpenAnnounced: number | null = null;
  windowMissed: number | null = null;
  checks: number[] = [];
  disturbanceTime: number | null = null;
  disturbanceDv: [number, number, number] = [0, 0, 0];
  correction: CorrectionState | null = null;
  correctionsDone = 0;
  /** Number of deviation events raised so far. */
  correctionCount = 0;
  soiEntered = false;
  systemsTest: ChecklistItem = 'pending';
  systemsTestTimer = 0;
  attitudeChecked = false;
  fuelChecked = false;
  checklistAnnounced = false;
  arrivedOffset: [number, number, number] | null = null;
  /** "Burn" requested: the engine lights automatically once the attitude is aligned. */
  burnArmed = false;
  loiWindowAnnounced = false;
  loiMissed = false;
  loiStart: number | null = null;
  /** Candidate landing sites (generated on lunar orbit insertion). */
  sites: LandingSite[] | null = null;

  private predCache: EncounterPrediction | null = null;
  private predTime = -Infinity;

  constructor(moonAngle0: number) {
    this.moonAngle0 = moonAngle0;
  }

  // ------------------------------------------------------------------ geometry

  moonPos(t: number): Vec3 {
    return moonPosition(this.moonAngle0, t);
  }

  moonVel(t: number): Vec3 {
    return moonVelocity(this.moonAngle0, t);
  }

  /** Active stage engine characteristics in vacuum. */
  private engineInfo(v: Vehicle): { thrust: number; isp: number } | null {
    const st = v.active;
    if (!st) return null;
    return { thrust: thrustAtPressure(st.def.engine, 0), isp: st.def.engine.ispVac };
  }

  tliPlan(h: VoyageHost): TliPlan | null {
    if (this.phase !== 'parkingOrbit') return null;
    const e = this.engineInfo(h.vehicle);
    if (!e) return null;
    return planTli(h.vehicle.r, h.vehicle.v, h.clock, this.moonAngle0, {
      mass: h.vehicle.mass(),
      thrust: e.thrust,
      isp: e.isp,
    });
  }

  /** Attitude the autopilot should hold in space, or null to use the ascent program. */
  autoAttitude(h: VoyageHost): number | null {
    const v = h.vehicle;
    switch (this.phase) {
      case 'ascent':
        return null;
      case 'parkingOrbit': {
        const plan = this.tliPlan(h);
        if (plan && plan.timeToIgnition < 300) return attitudeOf(v.v);
        return v.attitude; // inertial hold
      }
      case 'tliBurn':
        return attitudeOf(v.v) + this.pointingBias;
      case 'translunar': {
        if (this.correction) return attitudeOf(Vec3.fromArray(this.correction.remaining));
        // Observation attitude: ship axis perpendicular to the Moon line, so the side
        // windows face the Moon and Earth.
        const toMoon = this.moonPos(h.clock).sub(v.r);
        return attitudeOf(toMoon) + Math.PI / 2;
      }
      case 'approach':
      case 'arrived':
      case 'loiCoast':
      case 'loiBurn':
      case 'lunarOrbit':
      case 'lost': {
        if (this.correction) return attitudeOf(Vec3.fromArray(this.correction.remaining));
        return attitudeOf(this.relVelocity(h).scale(-1));
      }
      case 'descent':
      case 'landed':
        return v.attitude;
    }
  }

  /** Moon-relative inertial state. */
  relState(h: VoyageHost): { r: Vec3; v: Vec3 } {
    return { r: h.vehicle.r.sub(this.moonPos(h.clock)), v: this.relVelocity(h) };
  }

  /** LOI plan: a retrograde burn centred on the perilune of the Moon-relative conic. */
  loiPlan(h: VoyageHost): LoiPlan | null {
    if (this.phase !== 'loiCoast' && this.phase !== 'arrived' && this.phase !== 'loiBurn' && this.phase !== 'approach') return null;
    const rel = this.relState(h);
    const c = conicInfo(rel.r, rel.v);
    const e = this.engineInfo(h.vehicle);
    const rp = c.periapsis;
    const dv = Math.max(0, c.vPeri - Math.sqrt(MOON_MU / rp));
    let burnTime = 0;
    if (e) {
      const ve = e.isp * G0;
      const m = h.vehicle.mass();
      burnTime = ((m * (1 - Math.exp(-dv / ve))) * ve) / e.thrust;
    }
    const captured = c.bound && c.apoapsis < MOON_SOI;
    return {
      timeToPerilune: c.timeToPeriapsis,
      periluneAltitude: rp - MOON_RADIUS,
      dv,
      burnTime,
      timeToIgnition: c.timeToPeriapsis - burnTime / 2,
      captured,
    };
  }

  lunarOrbitInfo(h: VoyageHost): LunarOrbitInfo | null {
    if (this.phase !== 'lunarOrbit' && this.phase !== 'loiBurn' && this.phase !== 'loiCoast' && this.phase !== 'lost') return null;
    const rel = this.relState(h);
    const c = conicInfo(rel.r, rel.v);
    return {
      periluneAltitude: c.periapsis - MOON_RADIUS,
      apoluneAltitude: Number.isFinite(c.apoapsis) ? c.apoapsis - MOON_RADIUS : Infinity,
      period: c.period,
      bound: c.bound,
      altitude: rel.r.length() - MOON_RADIUS,
      radialSpeed: rel.r.dot(rel.v) / Math.max(1, rel.r.length()),
      speed: rel.v.length(),
    };
  }

  relVelocity(h: VoyageHost): Vec3 {
    return h.vehicle.v.sub(this.moonVel(h.clock));
  }

  // ------------------------------------------------------------------ time

  regime(h: VoyageHost): TimeRegime {
    const v = h.vehicle;
    const st = v.active;
    if (this.phase === 'ascent' || this.phase === 'tliBurn' || this.phase === 'loiBurn') return 'realtime';
    if (this.phase === 'descent' || this.phase === 'landed' || this.phase === 'lost') return 'realtime';
    if (v.throttle > 0 || v.pendingIgnition !== null || (st && st.engine.isBurning)) return 'realtime';
    if (h.systems.critical) return 'realtime';
    if (this.phase === 'parkingOrbit') {
      const plan = this.tliPlan(h);
      return plan && plan.timeToIgnition < TLI_REALTIME_LEAD ? 'realtime' : 'translunarCoast';
    }
    if (this.correction || this.burnArmed) return 'realtime';
    if (this.phase === 'loiCoast' || this.phase === 'arrived') {
      const plan = this.loiPlan(h);
      if (plan && !plan.captured && plan.timeToIgnition < LOI_REALTIME_LEAD && plan.timeToPerilune > -600) return 'realtime';
    }
    if (this.phase === 'approach') {
      if (this.systemsTest === 'running') return 'realtime';
      if (!this.checklistComplete() && this.moonDistance(h) < APPROACH_ARRIVAL_RANGE) return 'realtime';
    }
    return 'translunarCoast';
  }

  moonDistance(h: VoyageHost): number {
    return h.vehicle.r.sub(this.moonPos(h.clock)).length();
  }

  checklistComplete(): boolean {
    return this.systemsTest === 'passed' && this.attitudeChecked && this.fuelChecked;
  }

  // ------------------------------------------------------------------ commands

  /** Starts the approach systems test (from the cockpit or the navigation panel). */
  startSystemsTest(): void {
    if (this.phase !== 'approach' && this.phase !== 'translunar') return;
    if (this.systemsTest === 'running') return;
    this.systemsTest = 'running';
    this.systemsTestTimer = 0;
  }

  /** Whether the "burn" command has something to burn for. */
  hasBurnTarget(): boolean {
    return (
      this.phase === 'parkingOrbit' ||
      this.phase === 'loiCoast' ||
      this.phase === 'arrived' ||
      this.correction !== null
    );
  }

  /** Arms an automatic ignition once the autopilot has aligned the vehicle. */
  armBurn(): void {
    if (this.hasBurnTarget()) this.burnArmed = true;
  }

  // ------------------------------------------------------------------ update

  /**
   * @param thrustDv inertial Δv delivered by the engine during this step (m/s)
   */
  update(h: VoyageHost, dt: number, thrustDv: Vec3): void {
    const v = h.vehicle;
    const st = v.active;
    const burning = !!st && st.engine.isBurning && st.engine.level > 0;
    if (this.burnArmed) {
      const parking = this.phase === 'parkingOrbit';
      const target = !this.hasBurnTarget() ? null : parking ? attitudeOf(v.v) : this.autoAttitude(h);
      // A TLI request made before the window waits for the ideal ignition time.
      const plan = parking ? this.tliPlan(h) : null;
      const loi = !this.correction && (this.phase === 'loiCoast' || this.phase === 'arrived') ? this.loiPlan(h) : null;
      const due = parking ? plan !== null && plan.timeToIgnition <= 0.5 : loi ? loi.timeToIgnition <= 0.5 : true;
      if (target === null || v.guidance !== 'program') {
        this.burnArmed = false;
      } else if (due && Math.abs(wrapAngle(target - v.attitude)) < BURN_ALIGNMENT) {
        this.burnArmed = false;
        v.throttle = SAFE_BURN_THROTTLE;
      }
    }
    switch (this.phase) {
      case 'ascent':
        if (h.orbitAchieved && !(st && st.engine.isBurning)) {
          this.phase = 'parkingOrbit';
          h.systems.deployPanels(h.emit);
          h.emit({ type: 'voyage.parkingOrbit' });
        }
        break;
      case 'parkingOrbit':
        this.updateParking(h, burning);
        break;
      case 'tliBurn':
        this.updateTliBurn(h, burning);
        break;
      case 'translunar':
      case 'approach':
        this.updateCoast(h, dt, thrustDv, burning);
        break;
      case 'arrived':
      case 'loiCoast':
        this.updateLoiCoast(h, burning, thrustDv);
        break;
      case 'loiBurn':
        this.updateLoiBurn(h, burning);
        break;
      case 'lunarOrbit':
      case 'descent':
      case 'landed':
      case 'lost':
        break;
    }
  }

  /**
   * Final approach trim inside the Moon's sphere of influence. The translunar
   * corrections aim with an Earth-only conic (B-plane), which leaves a perilune error of
   * tens to hundreds of km; here the exact Moon-relative hyperbola is used: the
   * tangential Δv that puts the perilune at the LOI target altitude (Newton iteration).
   */
  periluneCorrection(h: VoyageHost): Vec3 | null {
    const rel = this.relState(h);
    const target = MOON_RADIUS + PERILUNE_TARGET_ALTITUDE;
    const rp0 = conicInfo(rel.r, rel.v).periapsis;
    if (Math.abs(rp0 - target) < PERILUNE_TOLERANCE) return null;
    const rh = rel.r.normalize();
    let t = rel.v.sub(rh.scale(rel.v.dot(rh)));
    if (t.length() < 1e-6) t = new Vec3(0, 0, 1).cross(rh);
    t = t.normalize();
    const rp = (k: number) => conicInfo(rel.r, rel.v.addScaled(t, k)).periapsis;
    let k = 0;
    for (let i = 0; i < 30; i++) {
      const f = rp(k) - target;
      if (Math.abs(f) < 200) break;
      const d = (rp(k + 0.05) - rp(k - 0.05)) / 0.1;
      if (Math.abs(d) < 1e-6) break;
      k = clamp(k - f / d, k - 50, k + 50);
    }
    return t.scale(k);
  }

  private raisePeriluneCorrection(h: VoyageHost): void {
    const dv = this.periluneCorrection(h);
    if (!dv) return;
    const rel = this.relState(h);
    const dev = conicInfo(rel.r, rel.v).periapsis - (MOON_RADIUS + PERILUNE_TARGET_ALTITUDE);
    this.correctionCount++;
    this.correction = { n: this.correctionCount, remaining: dv.toArray(), total: dv.length(), deviation: dev };
    h.emit({ type: 'course.deviation', n: this.correctionCount, deviationKm: Math.round(dev / 1000), dv: dv.length() });
  }

  private updateLoiCoast(h: VoyageHost, burning: boolean, thrustDv: Vec3): void {
    this.phase = 'loiCoast';
    const plan = this.loiPlan(h);
    if (!plan) return;
    if (this.correction) {
      const v = h.vehicle;
      if (burning || thrustDv.lengthSq() > 0) {
        const rem = Vec3.fromArray(this.correction.remaining).sub(thrustDv);
        this.correction.remaining = rem.toArray();
        if (rem.dot(v.axis()) <= 0.004) {
          h.cutoff();
          const n = this.correction.n;
          const again = this.periluneCorrection(h);
          if (again && again.length() > 0.3) {
            this.correction = { ...this.correction, remaining: again.toArray(), total: again.length() };
            if (v.guidance === 'program') this.burnArmed = true;
          } else {
            this.correction = null;
            this.correctionsDone++;
            const rel = this.relState(h);
            const dev = conicInfo(rel.r, rel.v).periapsis - (MOON_RADIUS + PERILUNE_TARGET_ALTITUDE);
            h.emit({ type: 'course.corrected', n, deviationKm: Math.round(dev / 1000) });
          }
        }
      }
      return;
    }
    if (burning && !this.correction) {
      this.phase = 'loiBurn';
      this.loiStart = h.clock;
      h.emit({ type: 'loi.start', dv: plan.dv });
      return;
    }
    if (!this.loiWindowAnnounced && plan.timeToIgnition < LOI_REALTIME_LEAD && plan.timeToIgnition > 0) {
      this.loiWindowAnnounced = true;
      h.emit({ type: 'loi.windowSoon', seconds: Math.round(plan.timeToIgnition), dv: Math.round(plan.dv) });
    }
    if (!this.loiMissed && plan.timeToPerilune < -plan.burnTime / 2 - 60) {
      this.loiMissed = true;
      h.emit({ type: 'loi.missed' });
    }
    this.checkEscape(h);
  }

  private checkEscape(h: VoyageHost): void {
    const rel = this.relState(h);
    if (rel.r.length() > MOON_SOI * 0.98 && rel.r.dot(rel.v) > 0) {
      const c = conicInfo(rel.r, rel.v);
      if (!c.bound || c.apoapsis > MOON_SOI) {
        this.phase = 'lost';
        h.emit({ type: 'lunar.escape' });
      }
    }
  }

  private updateLoiBurn(h: VoyageHost, burning: boolean): void {
    const rel = this.relState(h);
    const c = conicInfo(rel.r, rel.v);
    const r = rel.r.length();
    const st = h.vehicle.active;
    if (c.bound && c.apoapsis <= Math.max(r, MOON_RADIUS + PERILUNE_TARGET_ALTITUDE) + LOI_APOLUNE_MARGIN) {
      h.cutoff();
      this.enterLunarOrbit(h, c.periapsis, c.apoapsis);
      return;
    }
    const empty = !st || st.propellant <= 0;
    if ((!burning && h.vehicle.throttle === 0) || empty) {
      if (c.bound && c.apoapsis < MOON_SOI * 0.9) {
        this.enterLunarOrbit(h, c.periapsis, c.apoapsis);
      } else {
        this.phase = 'loiCoast';
        h.emit({ type: empty ? 'loi.fuelOut' : 'loi.aborted' });
      }
    }
  }

  private enterLunarOrbit(h: VoyageHost, rp: number, ra: number): void {
    this.phase = 'lunarOrbit';
    this.sites = generateLandingSites(this.moonAngle0, h.clock + 2 * 3600, Math.floor(this.moonAngle0 * 1e6));
    h.emit({
      type: 'loi.complete',
      periKm: Math.round((rp - MOON_RADIUS) / 1000),
      apoKm: Math.round((ra - MOON_RADIUS) / 1000),
    });
  }

  private updateParking(h: VoyageHost, burning: boolean): void {
    const plan = this.tliPlan(h);
    if (!plan) return;
    const key = Math.round(plan.ignitionTime);
    if (burning) {
      this.phase = 'tliBurn';
      this.tliStart = h.clock;
      this.apoBias = h.rng.range(-0.015, 0.015);
      this.pointingBias = h.rng.range(-0.0012, 0.0012);
      h.emit({ type: 'tli.start', onWindow: Math.abs(plan.timeToIgnition) <= TLI_WINDOW_HALF_WIDTH * 1.5 });
      return;
    }
    if (plan.timeToIgnition <= TLI_REALTIME_LEAD && plan.timeToIgnition > 0 && !this.sameKey(this.windowAnnounced, key)) {
      this.windowAnnounced = key;
      h.emit({ type: 'tli.windowSoon', seconds: Math.round(plan.timeToIgnition) });
    }
    if (Math.abs(plan.timeToIgnition) <= TLI_WINDOW_HALF_WIDTH && !this.sameKey(this.windowOpenAnnounced, key)) {
      this.windowOpenAnnounced = key;
      h.emit({ type: 'tli.windowOpen' });
    }
    if (
      this.windowOpenAnnounced !== null &&
      h.clock > this.windowOpenAnnounced + TLI_WINDOW_HALF_WIDTH * 2 &&
      !this.sameKey(this.windowMissed, this.windowOpenAnnounced)
    ) {
      this.windowMissed = this.windowOpenAnnounced;
      h.emit({ type: 'tli.windowMissed' });
    }
  }

  private sameKey(a: number | null, b: number): boolean {
    return a !== null && Math.abs(a - b) < 30;
  }

  private updateTliBurn(h: VoyageHost, burning: boolean): void {
    const v = h.vehicle;
    const o = orbitSummary(v.r, v.v);
    const apoR = o.bound ? o.apoapsisAltitude + EARTH_RADIUS : Infinity;
    const target = TLI_TARGET_APOAPSIS * (1 + this.apoBias);
    if (apoR >= target) {
      h.cutoff();
      this.completeTli(h, apoR);
      return;
    }
    if (!burning && v.throttle === 0) {
      if (apoR > 200_000_000) {
        this.completeTli(h, apoR);
      } else if (!(v.active && v.active.engine.isBurning)) {
        this.phase = 'parkingOrbit';
        h.emit({ type: 'tli.aborted' });
      }
    } else if (!v.active || v.active.propellant <= 0) {
      if (apoR > 200_000_000) this.completeTli(h, apoR);
    }
  }

  private completeTli(h: VoyageHost, apoR: number): void {
    this.phase = 'translunar';
    this.tliCutoff = h.clock;
    this.checks = CHECK_OFFSETS.map((o) => h.clock + o);
    this.disturbanceTime = h.clock + h.rng.range(DISTURBANCE_WINDOW[0], DISTURBANCE_WINDOW[1]);
    const ang = h.rng.range(0, Math.PI * 2);
    const mag = h.rng.range(DISTURBANCE_DV[0], DISTURBANCE_DV[1]);
    this.disturbanceDv = [Math.sin(ang) * mag, Math.cos(ang) * mag, 0];
    h.systems.faultTime = h.clock + h.rng.range(FAILURE_WINDOW[0], FAILURE_WINDOW[1]);
    this.invalidatePrediction();
    h.emit({ type: 'tli.complete', apoapsisKm: Number.isFinite(apoR) ? Math.round(apoR / 1000) : -1 });
  }

  private updateCoast(h: VoyageHost, dt: number, thrustDv: Vec3, burning: boolean): void {
    const v = h.vehicle;

    if (this.disturbanceTime !== null && h.clock >= this.disturbanceTime) {
      const dv = Vec3.fromArray(this.disturbanceDv);
      v.v = v.v.add(dv);
      this.disturbanceTime = null;
      this.invalidatePrediction();
      h.emit({ type: 'voyage.disturbance', dv: dv.length() });
    }

    // Burn accounting for a pending correction.
    if (this.correction) {
      if (burning || thrustDv.lengthSq() > 0) {
        const rem = Vec3.fromArray(this.correction.remaining).sub(thrustDv);
        this.correction.remaining = rem.toArray();
        const axis = v.axis();
        if (rem.dot(axis) <= 0.004) {
          h.cutoff();
          this.evaluateAfterBurn(h);
        }
      }
    } else if (burning) {
      this.invalidatePrediction();
    }

    // Scheduled navigation checks.
    while (this.checks.length > 0 && h.clock >= this.checks[0]!) {
      this.checks.shift();
      if (!this.correction && !burning) this.raiseCorrectionIfNeeded(h);
    }

    const dMoon = this.moonDistance(h);
    if (!this.soiEntered && dMoon < MOON_SOI) {
      this.soiEntered = true;
      h.emit({ type: 'soi.enter' });
    }

    if (this.phase === 'translunar' && dMoon < APPROACH_PREP_RANGE) {
      this.phase = 'approach';
      this.fuelChecked = true;
      h.emit({ type: 'approach.prep' });
    }

    if (this.phase === 'approach') {
      if (this.systemsTest === 'running') {
        this.systemsTestTimer += dt;
        if (this.systemsTestTimer >= SYSTEMS_TEST_DURATION) {
          const ok = h.systems.status().nominal;
          this.systemsTest = ok ? 'passed' : 'failed';
          h.emit({ type: 'approach.systemsTest', passed: ok });
        }
      }
      if (!this.attitudeChecked && !burning && Math.abs(v.attitudeRate) < 0.01) {
        const err = wrapAngle(attitudeOf(this.relVelocity(h).scale(-1)) - v.attitude);
        if (Math.abs(err) < ATTITUDE_TOLERANCE) this.attitudeChecked = true;
      }
      if (this.checklistComplete() && !this.checklistAnnounced) {
        this.checklistAnnounced = true;
        h.emit({ type: 'approach.checklistComplete' });
      }
      if (dMoon < APPROACH_ARRIVAL_RANGE && this.checklistComplete() && !burning && !this.correction) {
        // Phase 3: no hold — the ship keeps coasting toward perilune for the LOI burn.
        this.phase = 'loiCoast';
        h.emit({ type: 'approach.arrived', distanceKm: Math.round(dMoon / 1000) });
        this.raisePeriluneCorrection(h);
      }
    }
  }

  private raiseCorrectionIfNeeded(h: VoyageHost): void {
    const v = h.vehicle;
    const pred = predictEncounter(v.r, v.v, h.clock, this.moonAngle0);
    this.predCache = pred;
    this.predTime = h.clock;
    if (Math.abs(pred.deviation) <= CORRECTION_THRESHOLD) return;
    const sol = solveCorrection(v.r, v.v, h.clock, this.moonAngle0);
    this.correctionCount++;
    this.correction = {
      n: this.correctionCount,
      remaining: sol.dv.toArray(),
      total: sol.magnitude,
      deviation: pred.deviation,
    };
    h.emit({
      type: 'course.deviation',
      n: this.correctionCount,
      deviationKm: Math.round(pred.deviation / 1000),
      dv: sol.magnitude,
    });
  }

  private evaluateAfterBurn(h: VoyageHost): void {
    if (!this.correction) return;
    const v = h.vehicle;
    const pred = predictEncounter(v.r, v.v, h.clock, this.moonAngle0);
    this.predCache = pred;
    this.predTime = h.clock;
    if (Math.abs(pred.deviation) <= CORRECTION_THRESHOLD) {
      const n = this.correction.n;
      this.correction = null;
      this.correctionsDone++;
      h.emit({ type: 'course.corrected', n, deviationKm: Math.round(pred.deviation / 1000) });
    } else {
      // Burn was off-axis or cut early: re-solve and keep the correction open. The player
      // already commanded this correction, so the trim burn re-arms itself (it fires once
      // the autopilot has turned to the new vector).
      const sol = solveCorrection(v.r, v.v, h.clock, this.moonAngle0);
      this.correction = { ...this.correction, remaining: sol.dv.toArray(), total: sol.magnitude, deviation: pred.deviation };
      if (v.guidance === 'program') this.burnArmed = true;
    }
  }

  invalidatePrediction(): void {
    this.predTime = -Infinity;
  }

  /** Cached encounter prediction (display only; never affects the simulation). */
  prediction(h: VoyageHost): EncounterPrediction | null {
    if (this.phase === 'ascent' || this.phase === 'parkingOrbit' || this.phase === 'tliBurn') return null;
    if (this.phase !== 'translunar' && this.phase !== 'approach') return this.predCache;
    if (h.clock - this.predTime > 300 || h.clock < this.predTime) {
      this.predCache = predictEncounter(h.vehicle.r, h.vehicle.v, h.clock, this.moonAngle0);
      this.predTime = h.clock;
    }
    return this.predCache;
  }

  // ------------------------------------------------------------------ telemetry

  telemetry(h: VoyageHost): VoyageTelemetry {
    const v = h.vehicle;
    const st = v.active;
    const rel = v.r.sub(this.moonPos(h.clock));
    const relV = this.relVelocity(h);
    const tli = this.tliPlan(h);
    const pred = this.prediction(h);
    const isp = st?.def.engine.ispVac ?? 1;
    const stageDv = st ? dvFromPropellant(st.propellant, v.mass(), isp) : 0;
    let burn: BurnTarget | null = null;
    const mk = (kind: BurnTarget['kind'], dir: Vec3, remaining: number, total: number): BurnTarget => {
      const att = attitudeOf(dir);
      return {
        kind,
        attitude: att,
        remaining,
        total,
        propellantCost: propellantForDv(remaining, v.mass(), isp),
        attitudeError: wrapAngle(att - v.attitude),
      };
    };
    let tliProgress = 0;
    if (this.phase === 'parkingOrbit' && tli) burn = mk('tli', v.v, tli.dv, tli.dv);
    if (this.phase === 'tliBurn') {
      const o = orbitSummary(v.r, v.v);
      const apo = o.bound ? o.apoapsisAltitude + EARTH_RADIUS : Infinity;
      const r0 = v.r.length();
      tliProgress = clamp((apo - r0) / (TLI_TARGET_APOAPSIS - r0), 0, 1);
      const vNeed = Math.sqrt(EARTH_MU * (2 / r0 - 2 / (r0 + TLI_TARGET_APOAPSIS)));
      const remaining = Math.max(0, vNeed - v.v.length());
      burn = mk('tli', v.v, remaining, remaining);
    }
    const loiPlan = this.loiPlan(h);
    if ((this.phase === 'loiCoast' || this.phase === 'arrived' || this.phase === 'loiBurn') && loiPlan) {
      const retro = relV.scale(-1);
      burn = mk('loi', retro, loiPlan.dv, loiPlan.dv);
    }
    if (this.correction) {
      const rem = Vec3.fromArray(this.correction.remaining);
      burn = mk('correction', rem, rem.length(), this.correction.total);
    }
    const loi = pred ? lunarOrbitInsertionDv(pred.vInf, MOON_RADIUS + PERILUNE_TARGET_ALTITUDE) : null;
    return {
      phase: this.phase,
      moonDistance: rel.length(),
      moonRelSpeed: relV.length(),
      earthDistance: v.r.length(),
      insideSoi: rel.length() < MOON_SOI,
      tli,
      tliProgress,
      burn,
      prediction: pred,
      correctionsDone: this.correctionsDone,
      correctionPending: this.correction !== null,
      eta: pred && pred.arrivalTime !== null ? Math.max(0, pred.arrivalTime - h.clock) : null,
      stageDv,
      loiDv: loi,
      checklist: {
        systems: this.systemsTest,
        attitude: this.attitudeChecked,
        fuel: this.fuelChecked,
        fuelSufficient: this.fuelChecked && loi !== null ? stageDv >= loi : null,
      },
      arrived: !['ascent', 'parkingOrbit', 'tliBurn', 'translunar', 'approach'].includes(this.phase),
      loi: loiPlan && this.phase !== 'approach' ? loiPlan : null,
      lunarOrbit: this.lunarOrbitInfo(h),
    };
  }

  // ------------------------------------------------------------------ persistence

  snapshot(): VoyageSnapshot {
    return {
      phase: this.phase,
      moonAngle0: this.moonAngle0,
      apoBias: this.apoBias,
      pointingBias: this.pointingBias,
      tliStart: this.tliStart,
      tliCutoff: this.tliCutoff,
      windowAnnounced: this.windowAnnounced,
      windowOpenAnnounced: this.windowOpenAnnounced,
      windowMissed: this.windowMissed,
      checks: [...this.checks],
      disturbanceTime: this.disturbanceTime,
      disturbanceDv: [...this.disturbanceDv],
      correction: this.correction ? { ...this.correction, remaining: [...this.correction.remaining] } : null,
      correctionsDone: this.correctionsDone,
      correctionCount: this.correctionCount,
      soiEntered: this.soiEntered,
      systemsTest: this.systemsTest,
      systemsTestTimer: this.systemsTestTimer,
      attitudeChecked: this.attitudeChecked,
      fuelChecked: this.fuelChecked,
      checklistAnnounced: this.checklistAnnounced,
      arrivedOffset: this.arrivedOffset ? [...this.arrivedOffset] : null,
      burnArmed: this.burnArmed,
      loiWindowAnnounced: this.loiWindowAnnounced,
      loiMissed: this.loiMissed,
      loiStart: this.loiStart,
      sites: this.sites ? (JSON.parse(JSON.stringify(this.sites)) as LandingSite[]) : null,
    };
  }

  static fromSnapshot(s: VoyageSnapshot): Voyage {
    const v = new Voyage(s.moonAngle0);
    Object.assign(v, {
      ...s,
      checks: [...s.checks],
      disturbanceDv: [...s.disturbanceDv],
      correction: s.correction ? { ...s.correction, remaining: [...s.correction.remaining] } : null,
      arrivedOffset: s.arrivedOffset ? [...s.arrivedOffset] : null,
      loiWindowAnnounced: s.loiWindowAnnounced ?? false,
      loiMissed: s.loiMissed ?? false,
      loiStart: s.loiStart ?? null,
      sites: s.sites ? (JSON.parse(JSON.stringify(s.sites)) as LandingSite[]) : null,
    });
    return v;
  }
}
