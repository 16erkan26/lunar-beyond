/**
 * Headless full-mission integration test (Phase 4): launch → parking orbit → TLI → lunar
 * orbit → autopilot landing → EVA → base module built. Physics, the mission state machine
 * and the save system run exactly as in the game (no renderer, no DOM). At every autosave
 * event the run continues from a save/load round trip, like a player who quits and resumes.
 *
 * Run alone with: npm run test:mission
 */
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/core/config';
import { SimClock } from '../src/core/simClock';
import { Copilot } from '../src/mission/copilot';
import type { Simulation } from '../src/mission/simulation';
import { Vec3 } from '../src/physics/vec3';
import { SaveSystem } from '../src/save/saveSystem';
import { MemoryStorage } from '../src/save/storage';
import { SurfaceSim, type SurfaceInput } from '../src/surface/surfaceSim';
import { readySim } from './helpers';

const IDLE: SurfaceInput = { moveX: 0, moveY: 0, lope: false, jump: false, lookX: 0, lookY: 0 };
const SUN = { sun: [0.6, 0.4, 0.2] as [number, number, number] };
/** Autosave points that the loop reloads from (a subset of CONFIG.autosaveEvents + landing). */
const RELOAD_AT = new Set(['stage.separated', 'orbit.achieved', 'tli.complete', 'loi.complete', 'lander.landed']);

describe('headless mission loop', () => {
  it('launch → orbit → landing → EVA → build, surviving save/load at every key event', () => {
    const storage = new MemoryStorage();
    const saves = new SaveSystem(storage);
    let sim: Simulation = readySim();
    let copilot = new Copilot();
    const clock = new SimClock();
    sim.command({ type: 'setThrottle', value: 0.92 });
    sim.command({ type: 'startCountdown' });
    const order: string[] = [];
    let reloads = 0;
    let real = 0;
    let outcome: string | null = null;

    for (const e of CONFIG.autosaveEvents) expect(typeof e).toBe('string');
    expect(CONFIG.autosaveEvents).toContain('stage.separated');

    while (real < 5400 && outcome === null && sim.voyage.phase !== 'lost' && sim.phase !== 'destroyed') {
      clock.advance(sim, 1 / 60);
      real += 1 / 60;
      let reload = false;
      // Player commands are issued after the autosave/reload, as the game does (the save
      // is written while handling the event; the player reacts on a later frame).
      const cmds: Parameters<Simulation['command']>[0][] = [];
      for (const e of sim.drainEvents()) {
        copilot.handle(e);
        if (!order.includes(e.type)) order.push(e.type);
        if (e.type === 'stage.empty') cmds.push({ type: 'stage' });
        if (e.type === 'tli.windowSoon') cmds.push({ type: 'burn' });
        if (e.type === 'tli.complete') cmds.push({ type: 'stage' });
        if (e.type === 'course.deviation') cmds.push({ type: 'burn' });
        if (e.type === 'approach.prep') cmds.push({ type: 'systemsTest' });
        if (e.type === 'systems.failure') cmds.push({ type: 'repairCoolant' });
        if (e.type === 'loi.windowSoon') cmds.push({ type: 'burn' });
        if (e.type === 'loi.complete') cmds.push({ type: 'startDescent', site: 0, method: 'auto' });
        if (e.type === 'lander.landed') outcome = e.outcome;
        if (RELOAD_AT.has(e.type)) reload = true;
      }
      if (reload) {
        // Autosave, then continue from the stored copy (exactly what "Devam Et" does).
        saves.save(sim, copilot);
        const loaded = saves.load()!;
        expect(JSON.stringify(loaded.sim.snapshot())).toBe(JSON.stringify(sim.snapshot()));
        sim = loaded.sim;
        copilot = loaded.copilot;
        reloads++;
      }
      for (const c of cmds) sim.command(c);
    }

    // Mission state machine order.
    const idx = (k: string) => order.indexOf(k);
    for (const k of ['liftoff', 'stage.separated', 'orbit.achieved', 'tli.complete', 'soi.enter', 'loi.complete', 'descent.start', 'lander.landed']) {
      expect(idx(k), k).toBeGreaterThanOrEqual(0);
    }
    expect(idx('liftoff')).toBeLessThan(idx('orbit.achieved'));
    expect(idx('orbit.achieved')).toBeLessThan(idx('tli.complete'));
    expect(idx('tli.complete')).toBeLessThan(idx('loi.complete'));
    expect(idx('loi.complete')).toBeLessThan(idx('lander.landed'));
    expect(outcome).toBe('soft');
    expect(sim.voyage.phase).toBe('landed');
    expect(reloads).toBeGreaterThanOrEqual(5);

    // Surface: created from the landed vehicle the same way the game does.
    const l = sim.lander!;
    expect(l.canEva()).toBe(true);
    const a = l.frame.arc(l.r);
    const up = l.up();
    const E = new Vec3(0, 0, 1).cross(up).normalize();
    const N = up.cross(E);
    const d = l.q.rotate(new Vec3(1, 0, 0));
    let surface = new SurfaceSim(l.site, { x: a.ax, z: a.az, yaw: Math.atan2(d.dot(E), d.dot(N)) });
    expect(surface.startEgress()).toBe(true);
    for (let i = 0; i < 60 * 10 && surface.mode !== 'eva'; i++) surface.update(1 / 60, IDLE, SUN);
    expect(surface.mode).toBe('eva');

    // Build a solar panel next to the ship.
    const ctx = surface.placementContext();
    let spot: { x: number; z: number } | null = null;
    for (let r = 7; r < 20 && !spot; r += 1) {
      for (let k = 0; k < 16 && !spot; k++) {
        const x = ctx.ship.x + Math.cos((k / 16) * Math.PI * 2) * r;
        const z = ctx.ship.z + Math.sin((k / 16) * Math.PI * 2) * r;
        if (surface.canBuild('solar', x, z).ok) spot = { x, z };
      }
    }
    expect(spot).not.toBeNull();
    expect(surface.build('solar', spot!.x, spot!.z, 0).ok).toBe(true);
    let built = false;
    for (let i = 0; i < 30 * 120 && !built; i++) {
      surface.update(1 / 30, IDLE, SUN);
      for (const e of surface.drainEvents()) {
        if (e.type === 'base.built') built = true;
      }
    }
    expect(built).toBe(true);

    // Module built is an autosave event: the full game (vehicle + surface + base) round-trips.
    saves.save(sim, copilot, null, surface);
    const final = saves.load()!;
    expect(final.surface).not.toBeNull();
    expect(JSON.stringify(final.surface!.snapshot())).toBe(JSON.stringify(surface.snapshot()));
    surface = final.surface!;
    expect(surface.base.modules.some((m) => m.kind === 'solar' && m.progress === 1)).toBe(true);
  }, 300_000);
});
