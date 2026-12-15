import { CONFIG, timeScaleFor, type TimeRegime } from './config';

export interface Steppable {
  timeRegime(): TimeRegime;
  step(dt: number): void;
}

/**
 * Advances a simulation from real (wall-clock) time. Every real fixed step of
 * CONFIG.sim.fixedDt advances the simulation by fixedDt × timeScale, where the time
 * scale comes from the simulation's own regime (re-evaluated before every step). So
 * the step count per real second is constant (120) and only the simulated step length
 * changes: 1/120 s in real time, 1.8 s during the translunar coast.
 */
export class SimClock {
  /** Accumulated real time not yet simulated (s). */
  private acc = 0;
  /** Simulated seconds advanced by the last call. */
  lastSimAdvance = 0;

  /**
   * @param warp player-chosen time acceleration (1 = normal). It multiplies the number of
   *   fixed steps, never their length, so physics and guidance stay exactly as accurate.
   */
  advance(sim: Steppable, realDt: number, warp = 1): number {
    const fixed = CONFIG.sim.fixedDt;
    const w = Math.max(1, warp);
    const maxSteps = CONFIG.sim.maxStepsPerFrame * w;
    this.acc += realDt * w;
    let steps = 0;
    this.lastSimAdvance = 0;
    while (this.acc >= fixed && steps < maxSteps) {
      const dt = fixed * timeScaleFor(sim.timeRegime());
      sim.step(dt);
      this.lastSimAdvance += dt;
      this.acc -= fixed;
      steps++;
    }
    if (steps >= maxSteps) this.acc = 0;
    return steps;
  }

  /** Interpolation factor between the previous and the current simulation step. */
  get alpha(): number {
    return this.acc / CONFIG.sim.fixedDt;
  }

  reset(): void {
    this.acc = 0;
  }
}
