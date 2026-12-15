import { CONFIG } from '../core/config';
import type { InteriorSnapshot } from '../interior/interiorSim';
import type { CopilotSnapshot } from '../mission/copilot';
import { ShipSystems } from '../mission/shipSystems';
import type { SimSnapshot } from '../mission/simulation';
import { Voyage } from '../mission/voyage';
import { getVehicleDefinition } from '../rocket/definitions';
import { moonAngleForSeed, moonVelocity } from '../physics/moonEphemeris';
import { MOON_MU, MOON_RADIUS } from '../physics/constants';
import { Vec3 } from '../physics/vec3';
import type { SurfaceSnapshot } from '../surface/surfaceSim';

export const SAVE_FORMAT = 'lunar-beyond.save';
/** Bump when SimSnapshot changes shape, and add a migration step below. */
export const SAVE_VERSION = 3;

/**
 * Portable save file. Plain JSON with no platform-specific data so the same file can
 * be moved between the iPhone build and the future PC build.
 */
export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  savedAt: string;
  build: string;
  simulation: SimSnapshot;
  copilot: CopilotSnapshot;
  /** Interior (crew compartment) state; null until the player has been inside. */
  interior: InteriorSnapshot | null;
  /** Phase 3: surface exploration and base (null until landed). */
  surface: SurfaceSnapshot | null;
}

export type ValidationResult = { ok: true; save: SaveFile } | { ok: false; error: string };

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isVec = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && v.every(isNum);

const PHASES = ['prep', 'ready', 'countdown', 'released', 'flight', 'destroyed'];
const PREP_STEPS = ['fueling', 'systems', 'armRetract', 'done'];
const ENGINE_STATUS = ['off', 'igniting', 'running', 'flameout', 'failed'];

function checkEngine(e: unknown, path: string): string | null {
  if (!isObj(e)) return `${path}: missing`;
  if (!ENGINE_STATUS.includes(e.status as string)) return `${path}.status`;
  for (const k of ['level', 'temperature', 'health', 'ignitionTimer']) if (!isNum(e[k])) return `${path}.${k}`;
  return null;
}

function checkSimulation(s: unknown): string | null {
  if (!isObj(s)) return 'simulation: missing';
  if (typeof s.vehicleId !== 'string') return 'simulation.vehicleId';
  if (!PHASES.includes(s.phase as string)) return 'simulation.phase';
  for (const k of ['clock', 'missionTime', 'countdownT', 'rngState', 'nextDebrisId']) {
    if (!isNum(s[k])) return `simulation.${k}`;
  }
  const prep = s.prep;
  if (!isObj(prep) || !PREP_STEPS.includes(prep.step as string) || !isNum(prep.timer) || !isNum(prep.armRetraction)) {
    return 'simulation.prep';
  }
  const v = s.vehicle;
  if (!isObj(v)) return 'simulation.vehicle';
  if (!isVec(v.r) || !isVec(v.v)) return 'simulation.vehicle.r/v';
  for (const k of ['attitude', 'attitudeRate', 'throttle', 'pitchInput']) if (!isNum(v[k])) return `simulation.vehicle.${k}`;
  for (const k of ['clamped', 'onGround', 'destroyed']) if (!isBool(v[k])) return `simulation.vehicle.${k}`;
  if (v.guidance !== 'program' && v.guidance !== 'manual') return 'simulation.vehicle.guidance';
  if (v.pendingIgnition !== null && !isNum(v.pendingIgnition)) return 'simulation.vehicle.pendingIgnition';
  if (!Array.isArray(v.stages)) return 'simulation.vehicle.stages';
  for (let i = 0; i < v.stages.length; i++) {
    const st = v.stages[i] as unknown;
    if (!isObj(st) || !isNum(st.index) || !isNum(st.propellant)) return `simulation.vehicle.stages[${i}]`;
    const err = checkEngine(st.engine, `simulation.vehicle.stages[${i}].engine`);
    if (err) return err;
  }
  if (!Array.isArray(s.debris)) return 'simulation.debris';
  for (let i = 0; i < s.debris.length; i++) {
    const d = s.debris[i] as unknown;
    if (!isObj(d) || !isVec(d.r) || !isVec(d.v)) return `simulation.debris[${i}]`;
    for (const k of ['id', 'stageIndex', 'propellant', 'attitude', 'spin', 'age']) {
      if (!isNum(d[k])) return `simulation.debris[${i}].${k}`;
    }
  }
  const dl = s.deluge;
  if (!isObj(dl) || !isBool(dl.valveOpen) || !isNum(dl.flow) || (dl.shutoffTimer !== null && !isNum(dl.shutoffTimer))) {
    return 'simulation.deluge';
  }
  const f = s.flags;
  if (!isObj(f)) return 'simulation.flags';
  for (const k of ['liftoff', 'maxQPassed', 'spaceReached', 'orbitAchieved', 'tempWarnArmed', 'insufficientWarned', 'delugeAnnounced']) {
    if (!isBool(f[k])) return `simulation.flags.${k}`;
  }
  for (const k of ['maxQ', 'maxAltitude', 'releasedTimer']) if (!isNum(f[k])) return `simulation.flags.${k}`;
  if (f.liftoffClock !== null && !isNum(f.liftoffClock)) return 'simulation.flags.liftoffClock';
  if (!Array.isArray(f.fuelLowStages) || !Array.isArray(f.emptyStages)) return 'simulation.flags.stages';
  const vo = s.voyage;
  if (!isObj(vo) || !VOYAGE_PHASES.includes(vo.phase as string)) return 'simulation.voyage';
  for (const k of ['moonAngle0', 'apoBias', 'pointingBias', 'correctionsDone', 'correctionCount', 'systemsTestTimer']) {
    if (!isNum(vo[k])) return `simulation.voyage.${k}`;
  }
  if (!Array.isArray(vo.checks) || !vo.checks.every(isNum)) return 'simulation.voyage.checks';
  if (!isVec(vo.disturbanceDv)) return 'simulation.voyage.disturbanceDv';
  for (const k of ['soiEntered', 'attitudeChecked', 'fuelChecked', 'checklistAnnounced', 'burnArmed']) {
    if (!isBool(vo[k])) return `simulation.voyage.${k}`;
  }
  for (const k of ['tliStart', 'tliCutoff', 'windowAnnounced', 'windowOpenAnnounced', 'windowMissed', 'disturbanceTime']) {
    if (vo[k] !== null && !isNum(vo[k])) return `simulation.voyage.${k}`;
  }
  if (vo.arrivedOffset !== null && !isVec(vo.arrivedOffset)) return 'simulation.voyage.arrivedOffset';
  if (vo.correction !== null && !isObj(vo.correction)) return 'simulation.voyage.correction';
  const lErr = checkLander(s.lander);
  if (lErr) return lErr;
  const sy = s.systems;
  if (!isObj(sy)) return 'simulation.systems';
  for (const k of ['battery', 'o2', 'pressure', 'coolant']) if (!isNum(sy[k])) return `simulation.systems.${k}`;
  if (sy.fault !== 'none' && sy.fault !== 'coolantPump') return 'simulation.systems.fault';
  if (sy.faultTime !== null && !isNum(sy.faultTime)) return 'simulation.systems.faultTime';
  for (const k of ['warned', 'critical', 'panels']) if (!isBool(sy[k])) return `simulation.systems.${k}`;
  return null;
}

const MOVE_MODES = ['walk', 'ladder', 'float', 'seated'];
const PROP_KINDS = ['cup', 'tray', 'wrench', 'tablet', 'ball', 'box', 'medkit', 'book'];
const PROP_STATES = ['free', 'held', 'attached', 'machine'];

function checkInterior(i: unknown): string | null {
  if (i === null) return null;
  if (!isObj(i)) return 'interior';
  const pl = i.player;
  if (!isObj(pl) || !isVec(pl.p) || !isVec(pl.v) || !isNum(pl.yaw) || !isNum(pl.pitch)) return 'interior.player';
  if (!MOVE_MODES.includes(pl.mode as string)) return 'interior.player.mode';
  if (pl.grab !== null && typeof pl.grab !== 'string') return 'interior.player.grab';
  if (i.held !== null && typeof i.held !== 'string') return 'interior.held';
  if (!Array.isArray(i.props)) return 'interior.props';
  for (let k = 0; k < i.props.length; k++) {
    const p = i.props[k] as unknown;
    if (!isObj(p) || typeof p.id !== 'string' || !PROP_KINDS.includes(p.kind as string)) return `interior.props[${k}]`;
    if (!isVec(p.p) || !isVec(p.v) || !isVec(p.w) || !Array.isArray(p.q) || p.q.length !== 4 || !p.q.every(isNum)) {
      return `interior.props[${k}].state`;
    }
    if (!PROP_STATES.includes(p.state as string) || !isNum(p.fill) || !isBool(p.asleep)) return `interior.props[${k}]`;
    if (p.attach !== null && typeof p.attach !== 'string') return `interior.props[${k}].attach`;
  }
  if (!isObj(i.doors) || !Object.values(i.doors).every(isNum)) return 'interior.doors';
  const c = i.coffee;
  if (!isObj(c) || !['idle', 'ready', 'brewing', 'done'].includes(c.state as string) || !isNum(c.progress)) return 'interior.coffee';
  if (c.cup !== null && typeof c.cup !== 'string') return 'interior.coffee.cup';
  if (!isNum(i.nextCup)) return 'interior.nextCup';
  return null;
}

const VOYAGE_PHASES = [
  'ascent',
  'parkingOrbit',
  'tliBurn',
  'translunar',
  'approach',
  'arrived',
  'loiCoast',
  'loiBurn',
  'lunarOrbit',
  'descent',
  'landed',
  'lost',
];

const LANDER_PHASES = ['flight', 'landed', 'destroyed'];

function checkLander(l: unknown): string | null {
  if (l === null || l === undefined) return null;
  if (!isObj(l) || !isObj(l.sim) || !isObj(l.autopilot)) return 'simulation.lander';
  const x = l.sim;
  if (!isVec(x.r) || !isVec(x.v) || !isVec(x.w)) return 'simulation.lander.state';
  if (!Array.isArray(x.q) || x.q.length !== 4 || !x.q.every(isNum)) return 'simulation.lander.q';
  for (const k of ['dryMass', 'propellant', 'propellantCapacity', 'throttle', 'level', 'gear', 'health', 'time']) {
    if (!isNum(x[k])) return `simulation.lander.${k}`;
  }
  if (!LANDER_PHASES.includes(x.phase as string)) return 'simulation.lander.phase';
  if (!isObj(x.site) || !isNum(x.site.longitude) || !isObj(x.site.terrain)) return 'simulation.lander.site';
  return null;
}

function checkSurface(s: unknown): string | null {
  if (s === null) return null;
  if (!isObj(s)) return 'surface';
  if (!isObj(s.site) || !isObj(s.site.terrain)) return 'surface.site';
  if (!['inside', 'airlockOut', 'eva', 'airlockIn'].includes(s.mode as string)) return 'surface.mode';
  const p = s.player;
  if (!isObj(p)) return 'surface.player';
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch']) if (!isNum(p[k])) return `surface.player.${k}`;
  if (!isNum(s.o2)) return 'surface.o2';
  if (!Array.isArray(s.samples) || !Array.isArray(s.footprints) || !Array.isArray(s.placed)) return 'surface.lists';
  const b = s.base;
  if (!isObj(b) || !Array.isArray(b.modules) || !isObj(b.resources) || !isNum(b.o2) || !isNum(b.energy)) return 'surface.base';
  return null;
}

/**
 * v1 (Phase 1) → v2 (Phase 2). Phase 1 saves have no voyage, ship systems or interior,
 * and the vehicle had three stages. The voyage starts in 'ascent' (or 'parkingOrbit' if
 * the save already reached orbit), systems start nominal, the new service-module stage is
 * appended full and unlit, and the interior starts fresh (null). Propellant figures from
 * the old stage sizes are clamped to the new capacities.
 */
function migrateV1toV2(raw: Json): Json {
  const out: Json = JSON.parse(JSON.stringify(raw)) as Json;
  const sim = out.simulation as Json | undefined;
  if (isObj(sim)) {
    const seed = isNum(sim.rngState) ? sim.rngState : 0;
    const voyage = new Voyage(moonAngleForSeed(seed)).snapshot();
    const flags = sim.flags as Json | undefined;
    if (isObj(flags) && flags.orbitAchieved === true && sim.phase === 'flight') voyage.phase = 'parkingOrbit';
    sim.voyage = voyage;
    sim.systems = new ShipSystems().snapshot();
    const vehicle = sim.vehicle as Json | undefined;
    const def = typeof sim.vehicleId === 'string' ? getVehicleDefinition(sim.vehicleId) : undefined;
    if (isObj(vehicle) && Array.isArray(vehicle.stages) && def) {
      const stages = vehicle.stages as Json[];
      for (const st of stages) {
        const sd = isNum(st.index) ? def.stages[st.index] : undefined;
        if (sd && isNum(st.propellant)) st.propellant = Math.min(st.propellant, sd.propellantMass);
      }
      const have = new Set(stages.map((st) => st.index));
      for (let i = 0; i < def.stages.length; i++) {
        if (have.has(i)) continue;
        // Only stages above the remaining ones are appended (jettisoned lower stages stay gone).
        const maxHave = Math.max(-1, ...stages.map((st) => (isNum(st.index) ? st.index : -1)));
        if (i < maxHave) continue;
        stages.push({
          index: i,
          propellant: def.stages[i]!.propellantMass,
          engine: { status: 'off', level: 0, temperature: CONFIG.engine.ambientTempC, health: 1, ignitionTimer: 0 },
        });
      }
    }
  }
  out.interior = null;
  out.version = 2;
  return out;
}

/**
 * Upgrades older save versions to SAVE_VERSION. Each step transforms version N → N+1.
 */
/** Stage capacities of the Phase 2 vehicle (save v2), used to rescale propellant. */
const V2_CAPACITIES: Record<string, number[]> = { 'selene-3': [400_000, 150_000, 36_000, 3_600] };

/**
 * v2 (Phase 2) → v3 (Phase 3).
 * - The vehicle was resized for the landing (bigger stages, a heavier LOX/LH2 service and
 *   descent module): each stage keeps its fill fraction on the new capacity.
 * - Phase 2 ended in an 'arrived' hold co-moving with the Moon. That hold no longer exists:
 *   the ship is put on the approach hyperbola it would have had (v∞ 850 m/s, perilune
 *   110 km, same sense as the translunar orbit) and continues in 'loiCoast'.
 * - No lander and no surface yet.
 */
function migrateV2toV3(raw: Json): Json {
  const out: Json = JSON.parse(JSON.stringify(raw)) as Json;
  const sim = out.simulation as Json | undefined;
  if (isObj(sim)) {
    const vehicle = sim.vehicle as Json | undefined;
    const def = typeof sim.vehicleId === 'string' ? getVehicleDefinition(sim.vehicleId) : undefined;
    const old = typeof sim.vehicleId === 'string' ? V2_CAPACITIES[sim.vehicleId] : undefined;
    if (isObj(vehicle) && Array.isArray(vehicle.stages) && def && old) {
      for (const st of vehicle.stages as Json[]) {
        if (!isNum(st.index) || !isNum(st.propellant)) continue;
        const cap0 = old[st.index];
        const sd = def.stages[st.index];
        if (cap0 && sd) st.propellant = Math.min(1, Math.max(0, st.propellant / cap0)) * sd.propellantMass;
      }
    }
    const vo = sim.voyage as Json | undefined;
    if (isObj(vo) && isObj(vehicle) && vo.phase === 'arrived' && isNum(vo.moonAngle0) && isNum(sim.clock)) {
      const off = Array.isArray(vo.arrivedOffset) ? Vec3.fromArray(vo.arrivedOffset as number[]) : null;
      if (off && off.length() > MOON_RADIUS) {
        vehicle.v = approachVelocity(off, vo.moonAngle0, sim.clock).toArray();
      }
      vo.phase = 'loiCoast';
      vo.arrivedOffset = null;
    }
    if (isObj(vo)) {
      vo.loiWindowAnnounced = false;
      vo.loiMissed = false;
      vo.loiStart = null;
      vo.sites = null;
    }
    sim.lander = null;
  }
  out.surface = null;
  out.version = 3;
  return out;
}

/** Inertial velocity on a lunar approach hyperbola (v∞ 850 m/s, perilune 110 km) at offset `rel`. */
export function approachVelocity(rel: Vec3, moonAngle0: number, t: number): Vec3 {
  const vInf = 850;
  const rp = MOON_RADIUS + 110_000;
  const r = rel.length();
  const v = Math.sqrt(vInf * vInf + (2 * MOON_MU) / r);
  const h = rp * Math.sqrt(vInf * vInf + (2 * MOON_MU) / rp);
  const vt = h / r;
  const vr = -Math.sqrt(Math.max(0, v * v - vt * vt));
  const rh = rel.normalize();
  const th = rh.cross(new Vec3(0, 0, 1)); // angular momentum along −Z, like the transfer
  return moonVelocity(moonAngle0, t).add(rh.scale(vr)).add(th.scale(vt));
}

const MIGRATIONS: Record<number, (raw: Json) => Json> = { 1: migrateV1toV2, 2: migrateV2toV3 };

export function migrate(raw: Json): Json {
  let cur = raw;
  let version = cur.version as number;
  while (version < SAVE_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new Error(`no migration from version ${version}`);
    cur = step(cur);
    version = cur.version as number;
  }
  return cur;
}

export function validateSave(input: unknown): ValidationResult {
  if (!isObj(input)) return { ok: false, error: 'not an object' };
  if (input.format !== SAVE_FORMAT) return { ok: false, error: 'unknown format' };
  if (!isNum(input.version) || input.version < 1) return { ok: false, error: 'invalid version' };
  if (input.version > SAVE_VERSION) return { ok: false, error: `version ${input.version} is newer than this game` };
  let data: Json;
  try {
    data = migrate(input);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (typeof data.savedAt !== 'string') return { ok: false, error: 'savedAt' };
  if (typeof data.build !== 'string') return { ok: false, error: 'build' };
  const simErr = checkSimulation(data.simulation);
  if (simErr) return { ok: false, error: simErr };
  if (data.interior === undefined) data.interior = null;
  const intErr = checkInterior(data.interior);
  if (intErr) return { ok: false, error: intErr };
  if (data.surface === undefined) data.surface = null;
  const surfErr = checkSurface(data.surface);
  if (surfErr) return { ok: false, error: surfErr };
  const cp = data.copilot;
  if (!isObj(cp) || !Array.isArray(cp.fired) || !cp.fired.every((x) => typeof x === 'string')) {
    return { ok: false, error: 'copilot' };
  }
  return { ok: true, save: data as unknown as SaveFile };
}
