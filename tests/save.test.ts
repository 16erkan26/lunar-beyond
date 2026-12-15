import { describe, expect, it } from 'vitest';
import { Copilot } from '../src/mission/copilot';
import { Simulation } from '../src/mission/simulation';
import { SAVE_FORMAT, SAVE_VERSION, validateSave } from '../src/save/schema';
import { SAVE_KEY, SaveSystem } from '../src/save/saveSystem';
import { DEFAULT_SETTINGS, SettingsStore, SETTINGS_KEY } from '../src/save/settings';
import { MemoryStorage } from '../src/save/storage';
import { DT, readySim, run } from './helpers';
import { conicInfo } from '../src/mission/navigation';
import { moonPosition, moonVelocity } from '../src/physics/moonEphemeris';
import { MOON_RADIUS } from '../src/physics/constants';
import { Vec3 } from '../src/physics/vec3';
import { generateLandingSites } from '../src/lunar/landingSites';
import { SurfaceSim } from '../src/surface/surfaceSim';
import { LanderSim } from '../src/lunar/landerSim';
import { LandingAutopilot } from '../src/lunar/landingAutopilot';

function midFlight(): { sim: Simulation; copilot: Copilot } {
  const sim = readySim();
  const copilot = new Copilot();
  sim.command({ type: 'setThrottle', value: 0.92 });
  sim.command({ type: 'startCountdown' });
  run(sim, 170, (e) => {
    copilot.handle(e);
    if (e.type === 'stage.empty') sim.command({ type: 'stage' });
  });
  return { sim, copilot };
}

describe('save system', () => {
  it('round-trips a mid-flight simulation exactly, and both copies evolve identically', () => {
    const { sim, copilot } = midFlight();
    expect(sim.debris.length).toBe(1);
    const store = new SaveSystem(new MemoryStorage());
    store.save(sim, copilot);
    const loaded = store.load()!;
    expect(loaded).not.toBeNull();
    expect(loaded.sim.snapshot()).toEqual(sim.snapshot());
    expect(loaded.copilot.snapshot()).toEqual(copilot.snapshot());
    for (let i = 0; i < 600; i++) {
      sim.step(DT);
      loaded.sim.step(DT);
    }
    expect(loaded.sim.snapshot()).toEqual(sim.snapshot());
  });

  it('writes a versioned, portable JSON format', () => {
    const { sim, copilot } = midFlight();
    const storage = new MemoryStorage();
    new SaveSystem(storage).save(sim, copilot);
    const json = JSON.parse(storage.getItem(SAVE_KEY)!);
    expect(json.format).toBe(SAVE_FORMAT);
    expect(json.version).toBe(SAVE_VERSION);
    expect(typeof json.savedAt).toBe('string');
    expect(Array.isArray(json.simulation.vehicle.r)).toBe(true);
  });

  it('exports and imports between two independent stores (e.g. phone → PC)', () => {
    const { sim, copilot } = midFlight();
    const phone = new SaveSystem(new MemoryStorage());
    phone.save(sim, copilot);
    const text = phone.exportString()!;
    const pc = new SaveSystem(new MemoryStorage());
    const r = pc.importString(text);
    expect(r.ok).toBe(true);
    expect(pc.load()!.sim.snapshot()).toEqual(sim.snapshot());
  });

  it('rejects corrupt, foreign, newer-version and incomplete files', () => {
    const store = new SaveSystem(new MemoryStorage());
    expect(store.importString('{nope').ok).toBe(false);
    expect(store.importString(JSON.stringify({ format: 'other', version: 1 })).ok).toBe(false);
    const { sim, copilot } = midFlight();
    const good = store.createSaveFile(sim, copilot);
    expect(validateSave({ ...good, version: SAVE_VERSION + 1 }).ok).toBe(false);
    const broken = JSON.parse(JSON.stringify(good));
    delete broken.simulation.vehicle.r;
    const r = validateSave(broken);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('vehicle');
    const badPhase = JSON.parse(JSON.stringify(good));
    badPhase.simulation.phase = 'warp';
    expect(validateSave(badPhase).ok).toBe(false);
    expect(store.hasSave()).toBe(false);
  });

  it('treats an unreadable stored save as no save', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_KEY, 'garbage');
    const s = new SaveSystem(storage);
    expect(s.hasSave()).toBe(false);
    expect(s.load()).toBeNull();
  });

  it('can clear the save', () => {
    const store = new SaveSystem(new MemoryStorage());
    store.save(new Simulation(), new Copilot());
    expect(store.hasSave()).toBe(true);
    store.clear();
    expect(store.hasSave()).toBe(false);
  });
});

describe('settings', () => {
  it('falls back to defaults and persists updates', () => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_KEY, '{"language":"xx","volume":5,"voice":false}');
    const s = new SettingsStore(storage);
    expect(s.get().language).toBe(DEFAULT_SETTINGS.language);
    expect(s.get().volume).toBe(DEFAULT_SETTINGS.volume);
    expect(s.get().voice).toBe(false);
    s.update({ language: 'en', graphics: 'low' });
    const again = new SettingsStore(storage);
    expect(again.get().language).toBe('en');
    expect(again.get().graphics).toBe('low');
  });
});

/** Turns a current save into what Phase 1 (save v1) wrote: no voyage/systems/interior, 3 stages. */
function asV1(file: ReturnType<SaveSystem['createSaveFile']>): Record<string, unknown> {
  const raw = JSON.parse(JSON.stringify(file)) as Record<string, any>;
  raw.version = 1;
  delete raw.interior;
  delete raw.simulation.voyage;
  delete raw.simulation.systems;
  raw.simulation.vehicle.stages = raw.simulation.vehicle.stages.filter((s: { index: number }) => s.index < 3);
  return raw;
}

describe('save migration v1 → v2', () => {
  it('loads a Phase 1 mid-flight save and continues flying', () => {
    const { sim, copilot } = midFlight();
    const v1 = asV1(new SaveSystem(new MemoryStorage()).createSaveFile(sim, copilot));
    const r = validateSave(v1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.save.version).toBe(SAVE_VERSION);
    expect(r.save.surface).toBeNull();
    expect(r.save.interior).toBeNull();
    expect(r.save.simulation.voyage.phase).toBe('ascent');
    expect(r.save.simulation.systems.fault).toBe('none');
    const idx = r.save.simulation.vehicle.stages.map((s) => s.index);
    expect(idx).toContain(3);
    const loaded = SaveSystem.instantiate(r.save);
    expect(loaded.interior).toBeNull();
    const alt0 = loaded.sim.vehicle.altitude();
    for (let i = 0; i < 600; i++) loaded.sim.step(DT);
    expect(loaded.sim.vehicle.destroyed).toBe(false);
    expect(loaded.sim.vehicle.altitude()).toBeGreaterThan(alt0);
  });

  it('puts a Phase 1 save that reached orbit into parking orbit', () => {
    const { sim, copilot } = midFlight();
    const v1 = asV1(new SaveSystem(new MemoryStorage()).createSaveFile(sim, copilot)) as Record<string, any>;
    v1.simulation.flags.orbitAchieved = true;
    const r = validateSave(v1);
    expect(r.ok && r.save.simulation.voyage.phase).toBe('parkingOrbit');
  });

  it('rejects a v2 save with a broken interior block', () => {
    const { sim, copilot } = midFlight();
    const good = new SaveSystem(new MemoryStorage()).createSaveFile(sim, copilot);
    expect(validateSave(good).ok).toBe(true);
    expect(validateSave({ ...good, interior: { player: 3 } }).ok).toBe(false);
  });
});

/** Turns a current save into what Phase 2 (save v2) wrote. */
function asV2(file: ReturnType<SaveSystem['createSaveFile']>): Record<string, any> {
  const raw = JSON.parse(JSON.stringify(file)) as Record<string, any>;
  raw.version = 2;
  delete raw.surface;
  delete raw.simulation.lander;
  for (const k of ['loiWindowAnnounced', 'loiMissed', 'loiStart', 'sites']) delete raw.simulation.voyage[k];
  const oldCaps = [400_000, 150_000, 36_000, 3_600];
  const newCaps = [520_000, 250_000, 44_000, 7_700];
  for (const st of raw.simulation.vehicle.stages) st.propellant = (st.propellant / newCaps[st.index]!) * oldCaps[st.index]!;
  return raw;
}

describe('save migration v2 → v3', () => {
  it('keeps stage fill fractions on the resized vehicle', () => {
    const { sim, copilot } = midFlight();
    const file = new SaveSystem(new MemoryStorage()).createSaveFile(sim, copilot);
    const r = validateSave(asV2(file));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.save.version).toBe(3);
    expect(r.save.surface).toBeNull();
    const a = file.simulation.vehicle.stages.map((s) => s.propellant);
    const b = r.save.simulation.vehicle.stages.map((s) => s.propellant);
    for (let i = 0; i < a.length; i++) expect(b[i]).toBeCloseTo(a[i]!, 3);
  });

  it("turns Phase 2's 'arrived' hold into a lunar approach hyperbola (perilune 110 km)", () => {
    const sim = readySim();
    const t = sim.clock;
    const a0 = sim.voyage.moonAngle0;
    const off = new Vec3(-21_000_000, 20_000_000, 0);
    sim.phase = 'flight';
    sim.vehicle.clamped = false;
    sim.vehicle.onGround = false;
    sim.vehicle.r = moonPosition(a0, t).add(off);
    sim.vehicle.v = moonVelocity(a0, t);
    sim.voyage.phase = 'arrived';
    sim.voyage.arrivedOffset = off.toArray();
    const file = new SaveSystem(new MemoryStorage()).createSaveFile(sim, new Copilot());
    const r = validateSave(asV2(file));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.save.simulation.voyage.phase).toBe('loiCoast');
    const loaded = SaveSystem.instantiate(r.save).sim;
    const rel = loaded.vehicle.r.sub(moonPosition(a0, t));
    const vrel = loaded.vehicle.v.sub(moonVelocity(a0, t));
    const c = conicInfo(rel, vrel);
    expect((c.periapsis - MOON_RADIUS) / 1000).toBeCloseTo(110, 0);
    expect(c.timeToPeriapsis).toBeGreaterThan(0);
    expect(loaded.voyageTelemetry().loi).not.toBeNull();
  });

  it('round-trips the lander and the surface/base state (v3)', () => {
    const sim = readySim();
    const site = generateLandingSites(1, 0, 7)[0]!;
    const r0 = new Vec3(Math.cos(site.longitude), Math.sin(site.longitude), 0).scale(MOON_RADIUS + 50_000);
    sim.lander = new LanderSim(site, { r: r0, v: new Vec3(0, 0, 1600), dryMass: 7100, propellant: 3000, propellantCapacity: 7700 });
    sim.autopilot = new LandingAutopilot();
    sim.voyage.phase = 'landed';
    const surface = new SurfaceSim(site, { x: 1, z: 2, yaw: 0.3 });
    surface.startEgress();
    surface.base.place('solar', 10, 0, 0, surface.placementContext());
    const store = new SaveSystem(new MemoryStorage());
    store.save(sim, new Copilot(), null, surface);
    const loaded = store.load()!;
    expect(loaded.sim.lander!.snapshot()).toEqual(sim.lander.snapshot());
    expect(loaded.surface!.snapshot()).toEqual(surface.snapshot());
    expect(validateSave({ ...JSON.parse(store.exportString()!), surface: { mode: 'x' } }).ok).toBe(false);
  });
});
