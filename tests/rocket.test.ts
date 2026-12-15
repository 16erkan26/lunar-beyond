import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/core/config';
import { G0 } from '../src/physics/constants';
import { rk4Step } from '../src/physics/integrator';
import { Vec3 } from '../src/physics/vec3';
import { massFlowMax, SELENE_3, thrustAtPressure } from '../src/rocket/definitions';
import { EngineState } from '../src/rocket/engine';

const S1 = SELENE_3.stages[0]!;

describe('engine performance', () => {
  it('thrust follows Isp between sea level and vacuum with constant mass flow', () => {
    const mdot = massFlowMax(S1.engine);
    expect(thrustAtPressure(S1.engine, 0)).toBeCloseTo(S1.engine.thrustVac, 3);
    expect(thrustAtPressure(S1.engine, 1)).toBeCloseTo(mdot * S1.engine.ispSL * G0, 3);
    expect(thrustAtPressure(S1.engine, 1)).toBeLessThan(thrustAtPressure(S1.engine, 0.5));
  });

  it('obeys the Tsiolkovsky rocket equation in vacuum without gravity', () => {
    const e = S1.engine;
    const mdot = massFlowMax(e);
    const m0 = 100_000;
    const prop = 60_000;
    const burn = prop / mdot;
    const thrust = thrustAtPressure(e, 0);
    let s = { r: Vec3.ZERO, v: Vec3.ZERO, m: m0 };
    const dt = 1 / 120;
    let t = 0;
    while (t < burn - 1e-9) {
      const h = Math.min(dt, burn - t);
      s = rk4Step(s, h, mdot, (_r, _v, m) => new Vec3(0, thrust / m, 0));
      t += h;
    }
    const expected = e.ispVac * G0 * Math.log(m0 / (m0 - prop));
    expect(s.m).toBeCloseTo(m0 - prop, 3);
    expect(Math.abs(s.v.y - expected) / expected).toBeLessThan(1e-6);
  });
});

describe('engine state', () => {
  it('ignites, spools toward the throttle and heats up', () => {
    const e = new EngineState();
    expect(e.ignite()).toBe(true);
    expect(e.ignite()).toBe(false);
    const events: string[] = [];
    for (let i = 0; i < 120 * 10; i++) events.push(...e.update(1 / 120, 0.8, true, 0.6));
    expect(events).toContain('running');
    expect(e.level).toBeCloseTo(0.8, 3);
    expect(e.temperature).toBeGreaterThan(CONFIG.engine.ambientTempC + 100);
  });

  it('flames out without propellant and tails off', () => {
    const e = new EngineState();
    e.ignite();
    for (let i = 0; i < 300; i++) e.update(1 / 120, 1, true, 1);
    const ev = e.update(1 / 120, 1, false, 1);
    expect(ev).toContain('flameout');
    for (let i = 0; i < 240; i++) e.update(1 / 120, 1, false, 1);
    expect(e.level).toBe(0);
  });

  it('is damaged and eventually fails when run hot for too long', () => {
    const e = new EngineState();
    e.ignite();
    let failed = false;
    for (let i = 0; i < 120 * 1200 && !failed; i++) failed = e.update(1 / 120, 1, true, 1).includes('failed');
    expect(failed).toBe(true);
    expect(e.health).toBe(0);
  });

  it('runs indefinitely at 90% throttle (below the damage threshold)', () => {
    const e = new EngineState();
    e.ignite();
    for (let i = 0; i < 120 * 600; i++) e.update(1 / 120, 0.9, true, 1);
    expect(e.health).toBe(1);
    expect(e.temperature).toBeLessThan(CONFIG.engine.damageTempC);
  });
});
