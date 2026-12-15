/**
 * A TLI burn held at full throttle overheats the engine. The burn must end (no panel stuck
 * open), the engine can be restarted once cool, and the mission can still reach the Moon.
 */
import { describe, expect, it } from 'vitest';
import { SimClock } from '../src/core/simClock';
import { MissionAutopilot } from '../src/mission/missionAutopilot';
import { EngineState } from '../src/rocket/engine';
import { readySim } from './helpers';

describe('engine failure and repair', () => {
  it('a failed engine can only be repaired once cool, and comes back at reduced health', () => {
    const e = new EngineState();
    e.status = 'failed';
    e.health = 0;
    e.temperature = 800;
    expect(e.repair()).toBe(false);
    e.temperature = 120;
    expect(e.repair()).toBe(true);
    expect(e.status).toBe('off');
    expect(e.health).toBeCloseTo(0.4);
  });

  it('full-throttle TLI failure ends the burn; repair lets the auto mission reach the Moon', () => {
    const sim = readySim();
    const ap = new MissionAutopilot();
    ap.engage(sim);
    const clock = new SimClock();
    const seen = new Set<string>();
    let forced = false;
    let stuck = 0;
    let real = 0;
    while (real < 900 && !seen.has('loi.complete') && sim.phase !== 'destroyed') {
      ap.update(sim, 1 / 60);
      // The pilot shoves the throttle to 100% mid-TLI: a nearly worn engine fails at once.
      if (!forced && sim.voyage.phase === 'tliBurn' && sim.vehicle.active?.engine.status === 'running') {
        forced = true;
        ap.disengage();
        sim.command({ type: 'setThrottle', value: 1 });
        const eng = sim.vehicle.active.engine;
        eng.health = 0.001;
        eng.temperature = 1010;
      }
      clock.advance(sim, 1 / 60, 20);
      real += 1 / 60;
      for (const e of sim.drainEvents()) {
        seen.add(e.type);
        ap.onEvent(e);
        if (e.type === 'engine.failed') {
          expect(sim.vehicle.throttle).toBe(0);
        }
      }
      if (seen.has('engine.failed') && !ap.enabled) {
        // The burn must fall back to waiting for the window instead of hanging in tliBurn.
        if (sim.voyage.phase === 'tliBurn') stuck += 1 / 60;
        if (sim.voyage.phase !== 'tliBurn' || stuck > 5) ap.engage(sim);
      }
    }
    expect(forced).toBe(true);
    expect(seen.has('engine.failed')).toBe(true);
    expect(stuck).toBeLessThan(5);
    expect(seen.has('engine.repaired')).toBe(true);
    expect(seen.has('tli.complete')).toBe(true);
    expect(seen.has('loi.complete')).toBe(true);
  }, 300_000);
});
