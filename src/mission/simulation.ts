import { CONFIG, type TimeRegime } from '../core/config';
import { approach, clamp } from '../core/math';
import { Rng } from '../core/random';
import { sampleAtmosphere } from '../physics/atmosphere';
import { EARTH_RADIUS, G0, MOON_RADIUS } from '../physics/constants';
import { dragForce, dynamicPressure } from '../physics/drag';
import { gravityAccel, gravityAtAltitude } from '../physics/gravity';
import { rk4Step, type AccelFn } from '../physics/integrator';
import { moonAngleForSeed, moonPosition, moonVelocity } from '../physics/moonEphemeris';
import { orbitSummary, type OrbitSummary } from '../physics/orbit';
import { patchedGravity } from '../physics/patchedConic';
import { Vec3 } from '../physics/vec3';
import { Debris, type DebrisSnapshot } from '../rocket/debris';
import {
  SELENE_3,
  getVehicleDefinition,
  thrustAtPressure,
  type StageDefinition,
  type VehicleDefinition,
} from '../rocket/definitions';
import type { EngineStatus } from '../rocket/engine';
import { guidancePitch } from '../rocket/guidance';
import { PAD_POSITION, Vehicle, type GuidanceMode, type VehicleSnapshot } from '../rocket/vehicle';
import { DelugeSystem, type DelugeSnapshot } from './deluge';
import type { SimCommand, SimEvent } from './events';
import { ShipSystems, type SystemsSnapshot, type SystemsStatus } from './shipSystems';
import { attitudeOf, Voyage, type VoyageHost, type VoyageSnapshot, type VoyageTelemetry } from './voyage';
import { LanderSim, type LanderSnapshot, type LanderTelemetry, type ManualInput } from '../lunar/landerSim';
import { LandingAutopilot, type AutopilotSnapshot } from '../lunar/landingAutopilot';
import { fixedDirToInertial, fixedToInertial, inertialToFixed } from '../lunar/moonFrame';

export type MissionPhase = 'prep' | 'ready' | 'countdown' | 'released' | 'flight' | 'destroyed';
export type PrepStep = 'fueling' | 'systems' | 'armRetract' | 'done';

export interface SimFlags {
  liftoff: boolean;
  liftoffClock: number | null;
  maxQ: number;
  maxQPassed: boolean;
  maxAltitude: number;
  spaceReached: boolean;
  orbitAchieved: boolean;
  fuelLowStages: number[];
  emptyStages: number[];
  tempWarnArmed: boolean;
  releasedTimer: number;
  insufficientWarned: boolean;
  delugeAnnounced: boolean;
}

export interface SimSnapshot {
  vehicleId: string;
  phase: MissionPhase;
  clock: number;
  missionTime: number;
  countdownT: number;
  prep: { step: PrepStep; timer: number; armRetraction: number };
  vehicle: VehicleSnapshot;
  debris: DebrisSnapshot[];
  deluge: DelugeSnapshot;
  flags: SimFlags;
  rngState: number;
  nextDebrisId: number;
  /** Phase 2 additions (save format v2). */
  voyage: VoyageSnapshot;
  systems: SystemsSnapshot;
  /** Phase 3 addition (save format v3): descent / landed vehicle. */
  lander?: { sim: LanderSnapshot; autopilot: AutopilotSnapshot } | null;
}

export interface StageTelemetry {
  index: number;
  fraction: number;
  active: boolean;
}

export interface Telemetry {
  phase: MissionPhase;
  missionTime: number;
  countdownT: number;
  altitude: number;
  speed: number;
  verticalSpeed: number;
  horizontalSpeed: number;
  downrange: number;
  mass: number;
  thrust: number;
  twr: number;
  dynamicPressure: number;
  pressureRatio: number;
  orbit: OrbitSummary;
  pitchDeg: number;
  guidance: GuidanceMode;
  throttle: number;
  engineLevel: number;
  engineStatus: EngineStatus | 'none';
  engineTemp: number;
  engineHealth: number;
  activeStage: number | null;
  stageCount: number;
  stages: StageTelemetry[];
  canStage: boolean;
  activeStageEmpty: boolean;
  prepStep: PrepStep;
  prepProgress: number;
  /** Felt acceleration magnitude (m/s²). */
  gForce: number;
  systems: SystemsStatus;
}

const DEFAULT_SEED = 0x5eed1e;

export { moonAngleForSeed };

/** Above this altitude separated stages are no longer tracked once far from the vehicle. */
const DEBRIS_TRACK_ALTITUDE = 200_000;
const DEBRIS_TRACK_RANGE = 100_000;
/** Largest step used for debris inside the atmosphere (s). */
const DEBRIS_MAX_ATMO_STEP = 0.25;
const SPACE_ATTITUDE_RATE = (6 * Math.PI) / 180;

function newFlags(): SimFlags {
  return {
    liftoff: false,
    liftoffClock: null,
    maxQ: 0,
    maxQPassed: false,
    maxAltitude: 0,
    spaceReached: false,
    orbitAchieved: false,
    fuelLowStages: [],
    emptyStages: [],
    tempWarnArmed: true,
    releasedTimer: 0,
    insufficientWarned: false,
    delugeAnnounced: false,
  };
}

/** Distance from a stage's nozzle exit to the bottom of its body. */
function nozzleOffset(s: StageDefinition): number {
  return s.engine.nozzleLength;
}

/**
 * The authoritative, render-independent game simulation: launch, ascent and (Phase 2)
 * the translunar journey up to lunar approach.
 * Advance with `step(fixedDt)`, feed player intent with `command()`, read what
 * happened with `drainEvents()`.
 */
export class Simulation {
  phase: MissionPhase = 'prep';
  /** Total simulated seconds since the save was created. */
  clock = 0;
  /** Mission elapsed time (from T-0). */
  missionTime = 0;
  countdownT: number = CONFIG.countdown.start;
  prepStep: PrepStep = 'fueling';
  prepTimer = 0;
  /** 0 = crew access arm extended, 1 = fully retracted. Rendered by the tower. */
  armRetraction = 0;
  vehicle: Vehicle;
  debris: Debris[] = [];
  deluge = new DelugeSystem();
  flags: SimFlags = newFlags();
  rng: Rng;
  nextDebrisId = 1;
  voyage: Voyage;
  systems = new ShipSystems();
  /** Phase 3: descent and landing simulation (Moon-fixed frame), null before descent. */
  lander: LanderSim | null = null;
  autopilot: LandingAutopilot | null = null;
  /** Latest manual landing input (not persisted). */
  landerInput: ManualInput = { throttle: 0, pitch: 0, roll: 0, yaw: 0 };

  private commands: SimCommand[] = [];
  private events: SimEvent[] = [];
  private lastThrustDv: Vec3 = Vec3.ZERO;
  readonly host: VoyageHost;

  constructor(
    readonly def: VehicleDefinition = SELENE_3,
    opts: { seed?: number; fresh?: boolean } = {},
  ) {
    const seed = opts.seed ?? DEFAULT_SEED;
    this.rng = new Rng(seed);
    this.voyage = new Voyage(moonAngleForSeed(seed));
    this.vehicle = new Vehicle(def);
    const sim = this;
    this.host = {
      get clock() {
        return sim.clock;
      },
      get vehicle() {
        return sim.vehicle;
      },
      get systems() {
        return sim.systems;
      },
      get rng() {
        return sim.rng;
      },
      get orbitAchieved() {
        return sim.flags.orbitAchieved;
      },
      emit: (e) => sim.emit(e),
      cutoff: () => sim.cutoff(),
    };
    if (opts.fresh !== false) {
      for (const s of this.vehicle.stages) s.propellant = 0;
      this.emit({ type: 'prep.start' });
    }
  }

  // ---------------------------------------------------------------- API

  command(c: SimCommand): void {
    this.commands.push(c);
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * Which clock rate applies to the next step. Launch, ascent and every powered or
   * player-critical moment run in real time; unpowered coasting after orbit insertion
   * runs at the fixed TRANSLUNAR_TIME_SCALE. The player has no control over this.
   */
  timeRegime(): TimeRegime {
    if (this.commands.length > 0 || this.phase !== 'flight' || this.vehicle.destroyed) return 'realtime';
    if (this.lander && this.autopilot) {
      const c = this.autopilot.canCompress(this.lander);
      return c === 'coast' ? 'translunarCoast' : c === 'braking' ? 'brakingFast' : 'realtime';
    }
    return this.voyage.regime(this.host);
  }

  step(dt: number): void {
    this.processCommands();
    if (this.phase === 'prep') this.updatePrep(dt);
    if (this.phase === 'countdown') this.updateCountdown(dt);
    this.updateVehicle(dt);
    this.updateDebris(dt);
    this.deluge.update(dt);
    const v = this.vehicle;
    this.systems.update(dt, this.clock, v.r, v.onGround || v.clamped, (e) => this.emit(e));
    if (this.phase === 'flight') {
      this.checkMilestones();
      if (!v.destroyed) this.voyage.update(this.host, dt, this.lastThrustDv);
    }
    this.clock += dt;
    if (this.phase === 'released' || this.phase === 'flight') this.missionTime += dt;
  }

  /** Commands the active engine off immediately (throttle to zero). */
  cutoff(): void {
    const st = this.vehicle.active;
    this.vehicle.throttle = 0;
    if (st && st.engine.isBurning) {
      st.engine.shutdown();
      this.emit({ type: 'engine.shutdown', stage: st.index + 1 });
    }
  }

  moonPosition(t = this.clock): Vec3 {
    return moonPosition(this.voyage.moonAngle0, t);
  }

  // ---------------------------------------------------------------- commands

  private processCommands(): void {
    const v = this.vehicle;
    for (const c of this.commands) {
      switch (c.type) {
        case 'setThrottle':
          v.throttle = clamp(c.value, 0, 1);
          break;
        case 'adjustThrottle':
          v.throttle = clamp(v.throttle + c.delta, 0, 1);
          break;
        case 'pitchInput':
          v.pitchInput = clamp(c.value, -1, 1);
          if (Math.abs(v.pitchInput) > 0.05 && this.phase === 'flight') v.guidance = 'manual';
          break;
        case 'guidance':
          v.guidance = c.mode;
          break;
        case 'startCountdown':
          if (this.phase === 'ready') {
            this.phase = 'countdown';
            this.countdownT = CONFIG.countdown.start;
            this.flags.delugeAnnounced = false;
            this.flags.insufficientWarned = false;
            this.flags.releasedTimer = 0;
            this.emit({ type: 'countdown.start' });
            this.emit({ type: 'countdown.tick', t: CONFIG.countdown.start });
          }
          break;
        case 'abort':
          this.abort();
          break;
        case 'stage':
          this.separateStage();
          break;
        case 'burn':
          if (this.phase === 'flight') this.voyage.armBurn();
          break;
        case 'cutoff':
          if (this.phase === 'flight') this.cutoff();
          break;
        case 'systemsTest':
          this.voyage.startSystemsTest();
          break;
        case 'repairCoolant':
          this.systems.repairCoolant((e) => this.emit(e));
          break;
        case 'repairEngine': {
          const st = v.active;
          if (this.phase !== 'flight' || v.destroyed || !st || st.engine.status !== 'failed') break;
          if (st.engine.repair()) {
            // The restarted engine stays off until the pilot (or a burn) opens the throttle.
            v.throttle = 0;
            this.emit({ type: 'engine.repaired', stage: st.index + 1 });
          }
          else this.emit({ type: 'engine.repairTooHot', stage: st.index + 1, temperature: st.engine.temperature });
          break;
        }
        case 'startDescent':
          this.startDescent(c.site, c.method);
          break;
        case 'landerInput':
          this.landerInput = {
            throttle: clamp(c.throttle, 0, 1),
            pitch: clamp(c.pitch, -1, 1),
            roll: clamp(c.roll, -1, 1),
            yaw: clamp(c.yaw, -1, 1),
          };
          break;
        case 'landerControl':
          if (this.lander && this.autopilot && this.lander.phase === 'flight') {
            if (c.mode === 'manual') {
              // Seamless take-over: the pilot starts from the current throttle.
              this.landerInput = { throttle: this.lander.engineOn ? this.lander.throttle : 0, pitch: 0, roll: 0, yaw: 0 };
              this.autopilot.handover = false;
              this.lander.setControl('manual');
            } else {
              this.lander.setControl('auto');
              this.autopilot.resume(this.lander);
            }
          }
          break;
        case 'landerGear':
          this.lander?.setGear(c.deployed);
          break;
        case 'landerSas':
          if (this.lander) this.lander.sas = c.on;
          break;
      }
    }
    this.commands.length = 0;
  }

  private abort(): void {
    if ((this.phase !== 'countdown' && this.phase !== 'released') || this.flags.liftoff) return;
    this.vehicle.active?.engine.shutdown();
    this.vehicle.clamped = true;
    this.vehicle.onGround = true;
    this.vehicle.v = Vec3.ZERO;
    this.vehicle.r = PAD_POSITION;
    this.phase = 'ready';
    this.countdownT = CONFIG.countdown.start;
    this.missionTime = 0;
    this.deluge.scheduleShutoff(4);
    this.flags.delugeAnnounced = false;
    this.flags.releasedTimer = 0;
    this.flags.insufficientWarned = false;
    this.emit({ type: 'countdown.abort' });
  }

  private separateStage(): void {
    const v = this.vehicle;
    if (this.phase !== 'flight' || v.stages.length < 2 || v.destroyed) return;
    const st = v.stages.shift()!;
    st.engine.shutdown();
    const axis = v.axis();
    const impulse = CONFIG.flight.separationImpulse;
    const debrisMass = st.def.dryMass + st.propellant;
    const debris = new Debris(
      this.nextDebrisId++,
      st.index,
      st.def,
      st.propellant,
      v.r,
      v.v.addScaled(axis, -impulse),
      v.attitude,
      this.rng.range(0.04, 0.16) * (this.rng.next() < 0.5 ? -1 : 1),
    );
    this.debris.push(debris);
    const next = v.stages[0]!;
    // New reference point: nozzle exit of the next stage.
    const shift = nozzleOffset(st.def) + st.def.length - nozzleOffset(next.def);
    v.r = v.r.addScaled(axis, shift);
    v.prevR = v.prevR.addScaled(axis, shift);
    v.v = v.v.addScaled(axis, (impulse * debrisMass) / v.mass());
    // Hot staging only under power during the ascent; in space the next engine stays off
    // until the player opens the throttle.
    if (this.voyage.phase === 'ascent' && v.throttle > 0) v.pendingIgnition = CONFIG.flight.stagingIgnitionDelay;
    this.emit({ type: 'stage.separated', stage: st.index + 1, debrisId: debris.id });
  }

  // ---------------------------------------------------------------- prep & countdown

  private updatePrep(dt: number): void {
    const cfg = CONFIG.prep;
    this.prepTimer += dt;
    if (this.prepStep === 'fueling') {
      const f = clamp(this.prepTimer / cfg.fuelingDuration, 0, 1);
      for (const s of this.vehicle.stages) s.propellant = s.def.propellantMass * f;
      if (f >= 1) {
        this.prepStep = 'systems';
        this.prepTimer = 0;
        this.emit({ type: 'prep.step', step: 'systems' });
      }
    } else if (this.prepStep === 'systems') {
      if (this.prepTimer >= cfg.systemsCheckDuration) {
        this.prepStep = 'armRetract';
        this.prepTimer = 0;
        this.emit({ type: 'prep.step', step: 'armRetract' });
      }
    } else if (this.prepStep === 'armRetract') {
      this.armRetraction = clamp(this.prepTimer / cfg.armRetractDuration, 0, 1);
      if (this.armRetraction >= 1) {
        this.prepStep = 'done';
        this.phase = 'ready';
        this.emit({ type: 'prep.complete' });
      }
    }
  }

  private updateCountdown(dt: number): void {
    const cfg = CONFIG.countdown;
    const prev = this.countdownT;
    this.countdownT -= dt;
    for (let n = Math.ceil(prev) - 1; n >= Math.max(0, Math.ceil(this.countdownT)); n--) {
      if (n < prev && n >= this.countdownT) this.emit({ type: 'countdown.tick', t: n });
    }
    if (!this.flags.delugeAnnounced && this.countdownT <= cfg.delugeAt) {
      this.flags.delugeAnnounced = true;
      this.deluge.open();
      this.emit({ type: 'deluge.on' });
    }
    const st = this.vehicle.active;
    if (st && this.countdownT <= cfg.ignitionAt && st.engine.status === 'off') {
      if (st.engine.ignite()) this.emit({ type: 'engine.ignition', stage: st.index + 1, onPad: true });
    }
    if (this.countdownT <= 0) {
      this.countdownT = 0;
      if (st && st.engine.isBurning) {
        // Hold-down clamps release at T-0. Whether the vehicle rises is up to physics.
        this.phase = 'released';
        this.vehicle.clamped = false;
        this.missionTime = 0;
        this.emit({ type: 'clamps.release' });
      } else {
        this.abort();
      }
    }
  }

  // ---------------------------------------------------------------- vehicle

  private updateVehicle(dt: number): void {
    const v = this.vehicle;
    v.prevR = v.r;
    this.lastThrustDv = Vec3.ZERO;
    if (v.destroyed) return;

    if (this.lander && (this.voyage.phase === 'descent' || this.voyage.phase === 'landed')) {
      this.updateLander(dt);
      return;
    }

    // In flight, a closed throttle shuts the engine down; opening it relights the engine.
    const act = v.active;
    if (act && this.phase === 'flight' && !v.onGround && !v.clamped) {
      if (v.throttle <= 0 && act.engine.isBurning) {
        act.engine.shutdown();
        this.emit({ type: 'engine.shutdown', stage: act.index + 1 });
      } else if (
        v.throttle > 0 &&
        act.engine.status === 'off' &&
        act.propellant > 0 &&
        v.pendingIgnition === null &&
        act.engine.ignite()
      ) {
        this.emit({ type: 'engine.ignition', stage: act.index + 1, onPad: false });
      }
    }

    if (v.pendingIgnition !== null) {
      v.pendingIgnition -= dt;
      if (v.pendingIgnition <= 0) {
        v.pendingIgnition = null;
        const s = v.active;
        if (s && s.propellant > 0 && s.engine.ignite()) {
          this.emit({ type: 'engine.ignition', stage: s.index + 1, onPad: false });
        }
      }
    }

    const st = v.active;
    if (st) {
      for (const e of st.engine.update(dt, v.throttle, st.propellant > 0, st.def.engine.spoolRate)) {
        if (e === 'flameout' && !this.flags.emptyStages.includes(st.index)) {
          this.flags.emptyStages.push(st.index);
          this.emit({ type: 'stage.empty', stage: st.index + 1 });
        } else if (e === 'failed') {
          // A dead engine gives no thrust: closing the throttle lets a running burn end
          // (TLI / LOI / correction fall back to waiting) instead of hanging open.
          v.throttle = 0;
          this.emit({ type: 'engine.failed', stage: st.index + 1 });
        } else if (e === 'running') {
          this.emit({ type: 'engine.running', stage: st.index + 1 });
        }
      }
      const warn = CONFIG.engine.warningTempC;
      if (this.flags.tempWarnArmed && st.engine.temperature > warn) {
        this.flags.tempWarnArmed = false;
        this.emit({ type: 'engine.tempWarning', stage: st.index + 1, temperature: st.engine.temperature });
      } else if (!this.flags.tempWarnArmed && st.engine.temperature < warn - 40) {
        this.flags.tempWarnArmed = true;
      }
      const frac = st.propellant / st.def.propellantMass;
      if (
        this.phase === 'flight' &&
        st.engine.isBurning &&
        frac < CONFIG.flight.fuelLowFraction &&
        frac > 0 &&
        !this.flags.fuelLowStages.includes(st.index)
      ) {
        this.flags.fuelLowStages.push(st.index);
        this.emit({ type: 'fuel.low', stage: st.index + 1 });
      }
    }

    this.updateAttitude(dt);

    const alt0 = v.altitude();
    const atm0 = sampleAtmosphere(alt0);
    const thrust = v.thrust(atm0.pressureRatio);
    let mdot = v.massFlow();
    if (st && mdot * dt > st.propellant) mdot = st.propellant / dt;
    const axis = v.axis();
    const area = v.crossSection();
    const cd = this.def.dragCoefficient;

    const moon = this.moonPosition(this.clock + dt / 2);
    const accel: AccelFn = (r, vel, m) => {
      const atm = sampleAtmosphere(r.length() - EARTH_RADIUS);
      let a = patchedGravity(r, moon).addScaled(axis, thrust / m);
      if (atm.density > 0) {
        const speed = vel.length();
        let cdEff = cd;
        if (speed > 1) {
          const c = clamp(vel.dot(axis) / speed, -1, 1);
          cdEff = cd * (1 + 4 * (1 - c * c));
        }
        a = a.addScaled(dragForce(vel, atm.density, cdEff, area), 1 / m);
      }
      return a;
    };

    const m0 = v.mass();
    const mMid = m0 - (mdot * dt) / 2;
    if (!v.clamped && !v.onGround) {
      // Felt acceleration: thrust + aerodynamic force.
      const a = accel(v.r, v.v, m0).sub(patchedGravity(v.r, moon));
      v.specificForce = a;
    } else {
      v.specificForce = gravityAccel(v.r).scale(-1);
    }
    this.lastThrustDv = axis.scale((thrust / mMid) * dt);
    if (v.clamped) {
      v.v = Vec3.ZERO;
    } else if (v.onGround) {
      const up = v.up();
      const a0 = accel(v.r, Vec3.ZERO, m0);
      if (a0.dot(up) > 0) {
        const s = rk4Step({ r: v.r, v: Vec3.ZERO, m: m0 }, dt, mdot, accel);
        v.r = s.r;
        v.v = s.v;
        if (v.altitude() > 0) {
          v.onGround = false;
          if (!this.flags.liftoff) {
            this.flags.liftoff = true;
            this.flags.liftoffClock = this.clock;
            this.phase = 'flight';
            this.deluge.scheduleShutoff(CONFIG.deluge.shutoffDelayAfterLiftoff);
            this.emit({ type: 'liftoff' });
          }
        } else {
          v.r = up.scale(EARTH_RADIUS);
          v.v = Vec3.ZERO;
        }
      } else {
        v.v = Vec3.ZERO;
      }
    } else {
      const s = rk4Step({ r: v.r, v: v.v, m: m0 }, dt, mdot, accel);
      v.r = s.r;
      v.v = s.v;
      const toMoon = v.r.sub(moon);
      if (toMoon.length() <= MOON_RADIUS) {
        v.destroyed = true;
        v.active?.engine.shutdown();
        this.phase = 'destroyed';
        this.emit({ type: 'vehicle.destroyed', speed: v.v.sub(moonVelocity(this.voyage.moonAngle0, this.clock)).length() });
      } else if (v.altitude() <= 0) {
        const speed = v.v.length();
        v.r = v.up().scale(EARTH_RADIUS);
        v.v = Vec3.ZERO;
        if (speed > CONFIG.flight.crashSpeed) {
          v.destroyed = true;
          v.active?.engine.shutdown();
          this.phase = 'destroyed';
          this.emit({ type: 'vehicle.destroyed', speed });
        } else {
          v.onGround = true;
          this.emit({ type: 'vehicle.touchdown' });
        }
      }
    }

    if (st) st.propellant = Math.max(0, st.propellant - mdot * dt);

    if (this.phase === 'released') {
      this.flags.releasedTimer += dt;
      if (
        v.onGround &&
        !this.flags.insufficientWarned &&
        this.flags.releasedTimer > CONFIG.flight.insufficientThrustDelay &&
        st?.engine.isBurning
      ) {
        this.flags.insufficientWarned = true;
        const twr = thrust / (v.mass() * G0);
        this.emit({ type: 'liftoff.insufficient', twr });
      }
    }
  }

  /** Hands the vehicle over to the 3-D descent simulation (Phase 3). */
  private startDescent(siteIndex: number, method: 'manual' | 'auto'): void {
    const vg = this.voyage;
    if (this.phase !== 'flight' || vg.phase !== 'lunarOrbit' || !vg.sites) return;
    const site = vg.sites[siteIndex];
    if (!site) return;
    const v = this.vehicle;
    // Any remaining lower stage is jettisoned: the service/descent module lands.
    while (v.stages.length > 1) this.separateStage();
    const st = v.active;
    if (!st) return;
    this.cutoff();
    const f = inertialToFixed(vg.moonAngle0, this.clock, v.r, v.v);
    this.lander = new LanderSim(site, {
      r: f.r,
      v: f.v,
      dryMass: this.def.payload.mass + st.def.dryMass,
      propellant: st.propellant,
      propellantCapacity: st.def.propellantMass,
    });
    this.autopilot = new LandingAutopilot();
    this.autopilot.handover = method === 'manual';
    this.landerInput = { throttle: 0, pitch: 0, roll: 0, yaw: 0 };
    vg.phase = 'descent';
    vg.burnArmed = false;
    this.emit({ type: 'descent.start', site: siteIndex, method });
  }

  private updateLander(dt: number): void {
    const l = this.lander!;
    const ap = this.autopilot!;
    const v = this.vehicle;
    const input = this.landerInput;
    l.step(dt, (x) => (x.control === 'auto' ? ap.update(x) : x.manualCommand(input)));
    for (const e of l.drainEvents()) this.emit(e);
    for (const e of ap.drainEvents()) this.emit(e);
    const st = v.active;
    if (st) st.propellant = l.propellant;
    const angle0 = this.voyage.moonAngle0;
    const t = this.clock + dt;
    const s = fixedToInertial(angle0, t, l.r, l.v);
    v.r = s.r;
    v.v = s.v;
    v.attitude = attitudeOf(fixedDirToInertial(angle0, t, l.axis()));
    v.attitudeRate = 0;
    v.throttle = l.engineOn ? l.throttle : 0;
    v.specificForce = fixedDirToInertial(angle0, t, l.q.rotate(l.specificForceBody));
    if (l.phase !== 'flight' && this.voyage.phase === 'descent') this.voyage.phase = 'landed';
    if (l.phase === 'destroyed' && !v.destroyed) {
      v.destroyed = true;
      this.phase = 'destroyed';
    }
  }

  /** Landing telemetry (null before the descent). */
  landerTelemetry(): LanderTelemetry | null {
    return this.lander ? this.lander.telemetry() : null;
  }

  private updateAttitude(dt: number): void {
    const v = this.vehicle;
    const maxRate = CONFIG.flight.pitchRateMax;
    const before = v.attitude;
    if (v.onGround || v.clamped) {
      v.attitude = approach(v.attitude, v.localVerticalAngle(), maxRate * dt);
    } else if (v.guidance === 'program' && this.voyage.autoAttitude(this.host) !== null) {
      const target = this.voyage.autoAttitude(this.host)!;
      const err = Math.atan2(Math.sin(target - v.attitude), Math.cos(target - v.attitude));
      v.attitude += clamp(err, -SPACE_ATTITUDE_RATE * dt, SPACE_ATTITUDE_RATE * dt);
    } else if (v.guidance === 'program') {
      const alt = v.altitude();
      const up = v.up();
      const vs = v.v.dot(up);
      const speed2 = v.v.lengthSq();
      const thrust = v.thrust(sampleAtmosphere(alt).pressureRatio);
      const target =
        v.localVerticalAngle() +
        guidancePitch({
          altitude: alt,
          verticalSpeed: vs,
          horizontalSpeed: Math.sqrt(Math.max(0, speed2 - vs * vs)),
          radius: v.r.length(),
          gravity: gravityAtAltitude(alt),
          thrustAccel: thrust / v.mass(),
        });
      v.attitude = approach(v.attitude, target, maxRate * dt);
    } else {
      const rate = this.voyage.phase === 'ascent' ? maxRate : SPACE_ATTITUDE_RATE;
      v.attitude += v.pitchInput * rate * dt;
    }
    v.attitudeRate = dt > 0 ? (v.attitude - before) / dt : 0;
  }

  private updateDebris(dt: number): void {
    const moon = this.moonPosition(this.clock + dt / 2);
    for (const d of this.debris) {
      d.prevR = d.r;
      if (!d.alive) continue;
      d.age += dt;
      d.attitude += d.spin * dt;
      const area = d.dragArea();
      const accel: AccelFn = (r, vel, m) => {
        const atm = sampleAtmosphere(r.length() - EARTH_RADIUS);
        return patchedGravity(r, moon).addScaled(dragForce(vel, atm.density, 1.0, area), 1 / m);
      };
      // Sub-step inside the atmosphere so that large coast steps stay stable.
      const n = d.altitude() < 150_000 ? Math.max(1, Math.ceil(dt / DEBRIS_MAX_ATMO_STEP)) : 1;
      const h = dt / n;
      for (let i = 0; i < n && d.alive; i++) {
        const s = rk4Step({ r: d.r, v: d.v, m: d.mass() }, h, 0, accel);
        d.r = s.r;
        d.v = s.v;
        if (d.altitude() <= 0) {
          d.alive = false;
          this.emit({ type: 'debris.impact', debrisId: d.id });
        }
      }
      // Stop tracking stages that drift away in space (no longer relevant or visible).
      if (d.alive && d.altitude() > DEBRIS_TRACK_ALTITUDE && d.r.sub(this.vehicle.r).length() > DEBRIS_TRACK_RANGE) {
        d.alive = false;
      }
    }
    if (this.debris.some((d) => !d.alive)) this.debris = this.debris.filter((d) => d.alive);
  }

  private checkMilestones(): void {
    const v = this.vehicle;
    const alt = v.altitude();
    const f = this.flags;
    f.maxAltitude = Math.max(f.maxAltitude, alt);
    const q = dynamicPressure(v.v.length(), sampleAtmosphere(alt).density);
    if (!f.maxQPassed) {
      if (q > f.maxQ) f.maxQ = q;
      else if (f.maxQ > 8_000 && q < f.maxQ * 0.95) {
        f.maxQPassed = true;
        this.emit({ type: 'maxq', q: f.maxQ });
      }
    }
    if (!f.spaceReached && alt >= CONFIG.flight.spaceAltitude) {
      f.spaceReached = true;
      this.emit({ type: 'space.reached' });
    }
    if (!f.orbitAchieved && alt > 0) {
      const o = orbitSummary(v.r, v.v);
      if (o.bound && o.periapsisAltitude >= CONFIG.flight.orbitPeriapsis) {
        f.orbitAchieved = true;
        // The autopilot ends the ascent burn at insertion (the player may relight later).
        if (v.guidance === 'program') this.cutoff();
        this.emit({
          type: 'orbit.achieved',
          apoapsisKm: Math.round(o.apoapsisAltitude / 1000),
          periapsisKm: Math.round(o.periapsisAltitude / 1000),
        });
      }
    }
  }

  private emit(e: SimEvent): void {
    this.events.push(e);
  }

  // ---------------------------------------------------------------- queries

  telemetry(): Telemetry {
    const v = this.vehicle;
    const alt = v.altitude();
    const atm = sampleAtmosphere(alt);
    const up = v.up();
    const speed = v.v.length();
    const vs = v.v.dot(up);
    const thrust = v.thrust(atm.pressureRatio);
    const mass = v.mass();
    const st = v.active;
    const prepDur =
      this.prepStep === 'fueling'
        ? CONFIG.prep.fuelingDuration
        : this.prepStep === 'systems'
          ? CONFIG.prep.systemsCheckDuration
          : CONFIG.prep.armRetractDuration;
    return {
      phase: this.phase,
      missionTime: this.missionTime,
      countdownT: this.countdownT,
      altitude: alt,
      speed,
      verticalSpeed: vs,
      horizontalSpeed: Math.sqrt(Math.max(0, speed * speed - vs * vs)),
      downrange: EARTH_RADIUS * v.localVerticalAngle(),
      mass,
      thrust,
      twr: thrust / (mass * gravityAtAltitude(alt)),
      dynamicPressure: dynamicPressure(speed, atm.density),
      pressureRatio: atm.pressureRatio,
      orbit: orbitSummary(v.r, v.v),
      // Wrapped to ±180° (attitude accumulates turns during long coasts).
      pitchDeg: (Math.atan2(Math.sin(v.pitch()), Math.cos(v.pitch())) * 180) / Math.PI,
      guidance: v.guidance,
      throttle: v.throttle,
      engineLevel: st?.engine.level ?? 0,
      engineStatus: st?.engine.status ?? 'none',
      engineTemp: st?.engine.temperature ?? CONFIG.engine.ambientTempC,
      engineHealth: st?.engine.health ?? 0,
      activeStage: st ? st.index + 1 : null,
      stageCount: this.def.stages.length,
      stages: this.def.stages.map((sd, i) => {
        const rt = v.stages.find((s) => s.index === i);
        return { index: i + 1, fraction: rt ? rt.propellant / sd.propellantMass : 0, active: rt === st };
      }),
      canStage: this.phase === 'flight' && v.stages.length >= 2 && !v.destroyed,
      activeStageEmpty: !!st && st.propellant <= 0,
      prepStep: this.prepStep,
      prepProgress: this.prepStep === 'done' ? 1 : clamp(this.prepTimer / prepDur, 0, 1),
      gForce: v.specificForce.length(),
      systems: this.systems.status(),
    };
  }

  /** Translunar navigation telemetry (display; never alters the simulation). */
  voyageTelemetry(): VoyageTelemetry {
    return this.voyage.telemetry(this.host);
  }

  /** Thrust-to-weight ratio the active stage would have at the given throttle at sea level. */
  padTwrAt(throttle: number): number {
    const st = this.vehicle.active;
    if (!st) return 0;
    return (throttle * thrustAtPressure(st.def.engine, 1)) / (this.vehicle.mass() * G0);
  }

  /** Remaining ideal Δv of the whole stack (vacuum Isp), m/s. */
  deltaVRemaining(): number {
    let total = 0;
    let upperMass = this.def.payload.mass;
    const stages = [...this.vehicle.stages].reverse();
    for (const s of stages) {
      const m1 = upperMass + s.def.dryMass;
      const m0 = m1 + s.propellant;
      total += s.def.engine.ispVac * G0 * Math.log(m0 / m1);
      upperMass = m0;
    }
    return total;
  }

  // ---------------------------------------------------------------- persistence

  snapshot(): SimSnapshot {
    return {
      vehicleId: this.def.id,
      phase: this.phase,
      clock: this.clock,
      missionTime: this.missionTime,
      countdownT: this.countdownT,
      prep: { step: this.prepStep, timer: this.prepTimer, armRetraction: this.armRetraction },
      vehicle: this.vehicle.snapshot(),
      debris: this.debris.map((d) => d.snapshot()),
      deluge: this.deluge.snapshot(),
      flags: { ...this.flags, fuelLowStages: [...this.flags.fuelLowStages], emptyStages: [...this.flags.emptyStages] },
      rngState: this.rng.state,
      nextDebrisId: this.nextDebrisId,
      voyage: this.voyage.snapshot(),
      systems: this.systems.snapshot(),
      lander: this.lander && this.autopilot ? { sim: this.lander.snapshot(), autopilot: this.autopilot.snapshot() } : null,
    };
  }

  static fromSnapshot(s: SimSnapshot): Simulation {
    const def = getVehicleDefinition(s.vehicleId);
    if (!def) throw new Error(`Unknown vehicle: ${s.vehicleId}`);
    const sim = new Simulation(def, { seed: s.rngState, fresh: false });
    sim.phase = s.phase;
    sim.clock = s.clock;
    sim.missionTime = s.missionTime;
    sim.countdownT = s.countdownT;
    sim.prepStep = s.prep.step;
    sim.prepTimer = s.prep.timer;
    sim.armRetraction = s.prep.armRetraction;
    sim.vehicle = Vehicle.fromSnapshot(def, s.vehicle);
    sim.debris = s.debris.map((d) => Debris.fromSnapshot(def, d));
    sim.deluge = DelugeSystem.fromSnapshot(s.deluge);
    sim.flags = { ...s.flags, fuelLowStages: [...s.flags.fuelLowStages], emptyStages: [...s.flags.emptyStages] };
    sim.rng = new Rng(s.rngState);
    sim.nextDebrisId = s.nextDebrisId;
    sim.voyage = Voyage.fromSnapshot(s.voyage);
    sim.systems = ShipSystems.fromSnapshot(s.systems);
    if (s.lander) {
      sim.lander = LanderSim.fromSnapshot(s.lander.sim);
      sim.autopilot = LandingAutopilot.fromSnapshot(s.lander.autopilot);
    }
    return sim;
  }
}
