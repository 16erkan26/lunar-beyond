/**
 * "Otomatik görev": the mission autopilot alone flies launch → lunar landing, and the
 * pilot can take over and hand back control mid-flight.
 */
import { describe, expect, it } from 'vitest';
import { SimClock } from '../src/core/simClock';
import { MissionAutopilot } from '../src/mission/missionAutopilot';
import { readySim } from './helpers';

describe('mission autopilot', () => {
  it('flies from the pad to a soft lunar landing without player input', () => {
    const sim = readySim();
    const ap = new MissionAutopilot();
    ap.engage(sim);
    const clock = new SimClock();
    let outcome: string | null = null;
    const seen = new Set<string>();
    let real = 0;
    while (real < 5400 && outcome === null && sim.voyage.phase !== 'lost' && sim.phase !== 'destroyed') {
      ap.update(sim, 1 / 60);
      clock.advance(sim, 1 / 60);
      real += 1 / 60;
      for (const e of sim.drainEvents()) {
        seen.add(e.type);
        ap.onEvent(e);
        if (e.type === 'lander.landed') outcome = e.outcome;
      }
    }
    for (const k of ['liftoff', 'orbit.achieved', 'tli.complete', 'loi.complete', 'descent.start']) expect(seen.has(k), k).toBe(true);
    expect(outcome).toBe('soft');
  }, 300_000);

  it('disengages on request and re-engages from the current state', () => {
    const sim = readySim();
    const ap = new MissionAutopilot();
    ap.engage(sim);
    expect(ap.step(sim)).toBe('launch');
    ap.disengage();
    expect(ap.step(sim)).toBe('off');
    ap.update(sim, 1);
    sim.step(0.02);
    expect(sim.phase).toBe('ready');
    ap.engage(sim);
    ap.update(sim, 1);
    sim.step(0.02);
    ap.update(sim, 2);
    sim.step(0.02);
    expect(sim.vehicle.throttle).toBeCloseTo(0.92);
    expect(sim.phase).toBe('countdown');
  });

  it('time acceleration: the same mission lands softly at 8× and at 50× (≈ 1 real minute)', () => {
    const realTime = (warp: number) => {
      const sim = readySim();
      const ap = new MissionAutopilot();
      ap.engage(sim);
      const clock = new SimClock();
      let outcome: string | null = null;
      let real = 0;
      while (real < 3600 && outcome === null && sim.phase !== 'destroyed') {
        ap.update(sim, 1 / 60);
        clock.advance(sim, 1 / 60, warp);
        real += 1 / 60;
        for (const e of sim.drainEvents()) {
          ap.onEvent(e);
          if (e.type === 'lander.landed') outcome = e.outcome;
        }
      }
      return { real, outcome };
    };
    const w8 = realTime(8);
    expect(w8.outcome).toBe('soft');
    expect(w8.real).toBeLessThan(9 * 60);
    const w50 = realTime(50);
    expect(w50.outcome).toBe('soft');
    expect(w50.real).toBeLessThan(90);
  }, 300_000);
});
