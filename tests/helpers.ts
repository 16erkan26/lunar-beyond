import { CONFIG } from '../src/core/config';
import type { SimEvent } from '../src/mission/events';
import { Simulation } from '../src/mission/simulation';

export const DT = CONFIG.sim.fixedDt;

/** Steps the sim for `seconds`, collecting events. */
export function run(sim: Simulation, seconds: number, onEvent?: (e: SimEvent) => void): SimEvent[] {
  const all: SimEvent[] = [];
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    sim.step(DT);
    for (const e of sim.drainEvents()) {
      all.push(e);
      onEvent?.(e);
    }
  }
  return all;
}

/** Runs until a predicate holds or a timeout (simulated seconds) elapses. */
export function runUntil(sim: Simulation, pred: () => boolean, maxSeconds: number): SimEvent[] {
  const all: SimEvent[] = [];
  const n = Math.round(maxSeconds / DT);
  for (let i = 0; i < n && !pred(); i++) {
    sim.step(DT);
    all.push(...sim.drainEvents());
  }
  return all;
}

/** A fresh sim advanced through propellant loading and checks to the 'ready' phase. */
export function readySim(): Simulation {
  const sim = new Simulation();
  runUntil(sim, () => sim.phase === 'ready', 60);
  sim.drainEvents();
  return sim;
}
