import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/core/config';
import { Simulation } from '../src/mission/simulation';
import { SELENE_3 } from '../src/rocket/definitions';
import { DT, readySim, run, runUntil } from './helpers';

describe('preparation', () => {
  it('loads propellant, runs checks, retracts the arm and becomes ready', () => {
    const sim = new Simulation();
    expect(sim.drainEvents().map((e) => e.type)).toEqual(['prep.start']);
    expect(sim.vehicle.stages[0]!.propellant).toBe(0);
    const events = runUntil(sim, () => sim.phase === 'ready', 60);
    expect(events.map((e) => e.type)).toEqual(['prep.step', 'prep.step', 'prep.complete']);
    expect(sim.armRetraction).toBe(1);
    sim.vehicle.stages.forEach((s) => expect(s.propellant).toBeCloseTo(s.def.propellantMass, 6));
  });

  it('ignores countdown requests before preparation is complete', () => {
    const sim = new Simulation();
    sim.command({ type: 'startCountdown' });
    sim.step(DT);
    expect(sim.phase).toBe('prep');
  });
});

describe('countdown and deluge', () => {
  it('ticks T-10 → T-0, opens the deluge at T-5 and ignites at T-3', () => {
    const sim = readySim();
    sim.command({ type: 'startCountdown' });
    const events = run(sim, 10.5);
    const ticks = events.filter((e) => e.type === 'countdown.tick').map((e) => (e as { t: number }).t);
    expect(ticks).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    const types = events.map((e) => e.type);
    expect(types.indexOf('deluge.on')).toBeGreaterThan(ticks.indexOf(5));
    expect(types.indexOf('deluge.on')).toBeLessThan(types.indexOf('engine.ignition'));
    expect(types).toContain('clamps.release');
    expect(sim.deluge.flow).toBeGreaterThan(0.5);
  });

  it('deluge is closed before T-5', () => {
    const sim = readySim();
    sim.command({ type: 'startCountdown' });
    run(sim, 4.9);
    expect(sim.deluge.valveOpen).toBe(false);
    run(sim, 0.2);
    expect(sim.deluge.valveOpen).toBe(true);
  });

  it('steam output reacts to engine power', () => {
    const sim = readySim();
    sim.command({ type: 'startCountdown' });
    run(sim, 6);
    expect(sim.deluge.steamRate(0, 1)).toBe(0);
    expect(sim.deluge.steamRate(1, 1)).toBeGreaterThan(sim.deluge.steamRate(0.3, 1));
  });
});

describe('liftoff condition', () => {
  it('does NOT lift off when thrust is below weight, even after T-0', () => {
    const sim = readySim();
    const twr = sim.padTwrAt(0.65);
    expect(twr).toBeLessThan(1);
    sim.command({ type: 'setThrottle', value: 0.65 });
    sim.command({ type: 'startCountdown' });
    const events = run(sim, 10 + 10);
    expect(events.some((e) => e.type === 'liftoff')).toBe(false);
    expect(events.some((e) => e.type === 'liftoff.insufficient')).toBe(true);
    expect(sim.phase).toBe('released');
    expect(sim.vehicle.altitude()).toBeCloseTo(0, 6);
    expect(sim.vehicle.v.length()).toBe(0);
    // Propellant is still burned on the pad.
    expect(sim.vehicle.stages[0]!.propellant).toBeLessThan(SELENE_3.stages[0]!.propellantMass);
  });

  it('lifts off as soon as the player raises thrust above weight', () => {
    const sim = readySim();
    sim.command({ type: 'setThrottle', value: 0.65 });
    sim.command({ type: 'startCountdown' });
    run(sim, 15);
    sim.command({ type: 'setThrottle', value: 1 });
    const events = runUntil(sim, () => sim.phase === 'flight', 10);
    expect(events.some((e) => e.type === 'liftoff')).toBe(true);
    run(sim, 5);
    expect(sim.vehicle.altitude()).toBeGreaterThan(10);
  });

  it('the hold-down clamps keep the vehicle down before T-0 even at full thrust', () => {
    const sim = readySim();
    sim.command({ type: 'setThrottle', value: 1 });
    sim.command({ type: 'startCountdown' });
    run(sim, 9.9); // T-0.1, engines at ~full thrust
    expect(sim.vehicle.thrust(1)).toBeGreaterThan(sim.vehicle.mass() * 9.81);
    expect(sim.vehicle.altitude()).toBe(0);
    expect(sim.phase).toBe('countdown');
    run(sim, 1);
    expect(sim.phase).toBe('flight');
  });

  it('the timer alone does not cause liftoff (engine failure at the pad → no liftoff)', () => {
    const sim = readySim();
    sim.command({ type: 'setThrottle', value: 0 });
    sim.command({ type: 'startCountdown' });
    const events = run(sim, 14);
    expect(events.some((e) => e.type === 'liftoff')).toBe(false);
    expect(sim.vehicle.altitude()).toBe(0);
  });

  it('abort before liftoff shuts down and returns to ready', () => {
    const sim = readySim();
    sim.command({ type: 'setThrottle', value: 0.5 });
    sim.command({ type: 'startCountdown' });
    run(sim, 12);
    sim.command({ type: 'abort' });
    const ev = run(sim, 0.1);
    expect(ev.some((e) => e.type === 'countdown.abort')).toBe(true);
    expect(sim.phase).toBe('ready');
    expect(sim.vehicle.active!.engine.isBurning).toBe(false);
  });
});

describe('fuel and mass', () => {
  it('mass decreases by the integrated mass flow while burning', () => {
    const sim = readySim();
    const m0 = sim.vehicle.mass();
    sim.command({ type: 'startCountdown' });
    run(sim, 10);
    const m1 = sim.vehicle.mass();
    run(sim, 20);
    const m2 = sim.vehicle.mass();
    expect(m1).toBeLessThan(m0);
    // ~20 s at near-full flow
    const mdot = SELENE_3.stages[0]!.engine.thrustVac / (SELENE_3.stages[0]!.engine.ispVac * 9.80665);
    expect(m1 - m2).toBeGreaterThan(mdot * 20 * 0.95);
    expect(m1 - m2).toBeLessThanOrEqual(mdot * 20 + 1e-6);
  });
});

describe('staging', () => {
  function flyToEmpty() {
    const sim = readySim();
    sim.command({ type: 'setThrottle', value: 0.92 });
    sim.command({ type: 'startCountdown' });
    const events = runUntil(sim, () => sim.vehicle.active!.propellant <= 0, 300);
    events.push(...run(sim, 0.5));
    return { sim, events };
  }

  it('warns of low fuel and an empty stage, and only separates on command', () => {
    const { sim, events } = flyToEmpty();
    const types = events.map((e) => e.type);
    expect(types).toContain('fuel.low');
    expect(types).toContain('stage.empty');
    run(sim, 2);
    expect(sim.vehicle.stages.length).toBe(SELENE_3.stages.length);
    expect(sim.debris.length).toBe(0);
  });

  it('separated stage becomes an independent ballistic body', () => {
    const { sim } = flyToEmpty();
    const massBefore = sim.vehicle.mass();
    sim.command({ type: 'stage' });
    const ev = run(sim, DT);
    expect(ev.some((e) => e.type === 'stage.separated')).toBe(true);
    expect(sim.vehicle.stages.length).toBe(SELENE_3.stages.length - 1);
    expect(sim.vehicle.mass()).toBeLessThan(massBefore - SELENE_3.stages[0]!.dryMass + 1);
    expect(sim.debris.length).toBe(1);
    const d = sim.debris[0]!;
    const ev2 = run(sim, 5);
    expect(ev2.some((e) => e.type === 'engine.ignition')).toBe(true);
    // Vehicle under power accelerates away from the coasting stage.
    expect(sim.vehicle.r.sub(d.r).length()).toBeGreaterThan(60);
    const tel = sim.telemetry();
    expect(tel.activeStage).toBe(2);
    // The booster eventually falls back and impacts.
    const ev3 = runUntil(sim, () => sim.debris.length === 0, 900);
    expect(ev3.some((e) => e.type === 'debris.impact')).toBe(true);
  });

  it('reaches orbit with the automatic program at 92% throttle and manual staging', () => {
    const sim = readySim();
    sim.command({ type: 'setThrottle', value: 0.92 });
    sim.command({ type: 'startCountdown' });
    let orbit = false;
    const n = Math.round(1200 / DT);
    for (let i = 0; i < n && !orbit && sim.phase !== 'destroyed'; i++) {
      sim.step(DT);
      for (const e of sim.drainEvents()) {
        if (e.type === 'stage.empty') sim.command({ type: 'stage' });
        if (e.type === 'orbit.achieved') orbit = true;
      }
    }
    expect(orbit).toBe(true);
    expect(sim.flags.maxQPassed).toBe(true);
    expect(sim.flags.spaceReached).toBe(true);
  });

  it('cannot separate on the pad', () => {
    const sim = readySim();
    sim.command({ type: 'stage' });
    sim.step(DT);
    expect(sim.vehicle.stages.length).toBe(SELENE_3.stages.length);
  });
});

describe('time scale', () => {
  it('Phase 1 runs in real time', () => {
    expect(new Simulation().timeRegime()).toBe('realtime');
    expect(CONFIG.sim.fixedDt).toBeCloseTo(1 / 120, 9);
  });
});

describe('delta-v budget', () => {
  it('sums the ideal rocket equation over all remaining stages', () => {
    const sim = readySim();
    const g0 = 9.80665;
    let upper = SELENE_3.payload.mass;
    let expected = 0;
    for (const s of [...SELENE_3.stages].reverse()) {
      const m1 = upper + s.dryMass;
      const m0 = m1 + s.propellantMass;
      expected += s.engine.ispVac * g0 * Math.log(m0 / m1);
      upper = m0;
    }
    expect(sim.deltaVRemaining()).toBeCloseTo(expected, 6);
    expect(sim.deltaVRemaining()).toBeGreaterThan(9_400); // enough for low Earth orbit with losses
  });
});
