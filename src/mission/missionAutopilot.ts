import type { SimCommand, SimEvent } from './events';
import type { Simulation } from './simulation';
import { LOI_REALTIME_LEAD, SAFE_BURN_THROTTLE, TLI_REALTIME_LEAD } from './voyage';

/** Launch throttle: comfortably above lift-off, below the engine damage threshold. */
const LAUNCH_THROTTLE = 0.92;
/** Delay before the automatic descent once lunar orbit is reached (real seconds). */
const DESCENT_DELAY = 6;
/** Minimum real time between two identical commands (s). */
const REPEAT = 1.5;

export type MissionAutoStep =
  | 'off'
  | 'launch'
  | 'ascent'
  | 'parking'
  | 'tli'
  | 'coast'
  | 'loi'
  | 'orbit'
  | 'landing'
  | 'done';

/**
 * "Otomatik görev": flies the whole Earth → Moon mission by issuing the same commands a
 * player would (countdown, staging, burns, systems test, repairs, descent with the landing
 * autopilot). It never touches the physics directly, so the player can take over at any
 * moment: any flight input disengages it (see Game), and it can be re-engaged from any
 * phase because it works from the simulation state, not from a script position.
 */
export class MissionAutopilot {
  enabled = false;
  private realTime = 0;
  private readonly last = new Map<string, number>();
  private descentAt: number | null = null;
  private pendingStage = false;

  engage(sim: Simulation): void {
    this.enabled = true;
    this.last.clear();
    this.descentAt = sim.voyage.phase === 'lunarOrbit' ? this.realTime + 2 : null;
    // Hand the attitude back to the guidance program (ascent pitch program / burn pointing).
    if (sim.phase === 'flight' && !sim.lander && sim.vehicle.guidance !== 'program') {
      sim.command({ type: 'guidance', mode: 'program' });
    }
  }

  disengage(): void {
    this.enabled = false;
    this.descentAt = null;
    this.pendingStage = false;
  }

  /** What the autopilot is currently doing (HUD label). */
  step(sim: Simulation): MissionAutoStep {
    if (!this.enabled) return 'off';
    if (sim.phase !== 'flight') return 'launch';
    switch (sim.voyage.phase) {
      case 'ascent':
        return 'ascent';
      case 'parkingOrbit':
        return 'parking';
      case 'tliBurn':
        return 'tli';
      case 'translunar':
      case 'approach':
        return 'coast';
      case 'arrived':
      case 'loiCoast':
      case 'loiBurn':
        return 'loi';
      case 'lunarOrbit':
        return 'orbit';
      case 'descent':
        return 'landing';
      default:
        return 'done';
    }
  }

  onEvent(e: SimEvent): void {
    if (!this.enabled) return;
    switch (e.type) {
      case 'tli.complete':
        // The spent transfer stage is dropped right after the TLI burn.
        this.pendingStage = true;
        break;
      case 'loi.complete':
        this.descentAt = this.realTime + DESCENT_DELAY;
        break;
      case 'lunar.escape':
      case 'vehicle.destroyed':
        this.disengage();
        break;
      default:
        break;
    }
  }

  /** Issues the commands the current situation needs. `dt` is real (wall) time. */
  update(sim: Simulation, dt: number): void {
    this.realTime += dt;
    if (!this.enabled) return;
    const v = sim.vehicle;
    if (v.destroyed || sim.phase === 'destroyed') {
      this.disengage();
      return;
    }
    const send = (key: string, c: SimCommand) => {
      const t = this.last.get(key);
      if (t !== undefined && this.realTime - t < REPEAT) return;
      this.last.set(key, this.realTime);
      sim.command(c);
    };

    // ---------------- on the pad
    if (sim.phase === 'ready') {
      if (Math.abs(v.throttle - LAUNCH_THROTTLE) > 0.01) send('throttle', { type: 'setThrottle', value: LAUNCH_THROTTLE });
      else send('countdown', { type: 'startCountdown' });
      return;
    }
    if (sim.phase === 'countdown' || sim.phase === 'released') {
      if (Math.abs(v.throttle - LAUNCH_THROTTLE) > 0.01) send('throttle', { type: 'setThrottle', value: LAUNCH_THROTTLE });
      return;
    }
    if (sim.phase !== 'flight') return;

    const voy = sim.voyage;
    const phase = voy.phase;
    if (phase === 'lost' || phase === 'landed') {
      if (phase === 'lost') this.disengage();
      return;
    }
    if (phase === 'descent') return; // the landing autopilot (or the pilot) flies the lander

    const st = v.active;
    const burning = !!st && st.engine.isBurning && st.engine.level > 0;
    const empty = !!st && st.propellant <= 0;

    // Staging: a spent stage, or the transfer stage after TLI.
    if (v.stages.length >= 2 && (empty || (this.pendingStage && !burning))) {
      send('stage', { type: 'stage' });
      this.pendingStage = false;
      return;
    }
    if (v.guidance !== 'program') send('guidance', { type: 'guidance', mode: 'program' });
    // A failed engine is restarted as soon as it has cooled (repeats until it takes).
    if (v.active && v.active.engine.status === 'failed') {
      send('repairEngine', { type: 'repairEngine' });
      return;
    }
    // Voyage burns run below the overheat line, even if the pilot left the throttle at full.
    if (phase !== 'ascent' && burning && v.throttle > SAFE_BURN_THROTTLE + 0.01) {
      send('throttle', { type: 'setThrottle', value: SAFE_BURN_THROTTLE });
    }

    switch (phase) {
      case 'ascent':
        // Full power overheats the engine: hold the launch setting until orbit insertion.
        if (!sim.flags.orbitAchieved && !empty && (v.throttle < 0.5 || v.throttle > LAUNCH_THROTTLE + 0.01)) {
          send('throttle', { type: 'setThrottle', value: LAUNCH_THROTTLE });
        }
        break;
      case 'parkingOrbit': {
        const plan = voy.tliPlan(sim.host);
        if (plan && !voy.burnArmed && !burning && plan.timeToIgnition < TLI_REALTIME_LEAD - 5) send('burn', { type: 'burn' });
        break;
      }
      case 'translunar':
      case 'approach': {
        if (sim.systems.fault !== 'none') send('repair', { type: 'repairCoolant' });
        if (voy.correction && !voy.burnArmed && !burning) send('burn', { type: 'burn' });
        if (phase === 'approach' && voy.systemsTest === 'pending') send('test', { type: 'systemsTest' });
        break;
      }
      case 'arrived':
      case 'loiCoast': {
        if (sim.systems.fault !== 'none') send('repair', { type: 'repairCoolant' });
        if (voy.burnArmed || burning) break;
        if (voy.correction) {
          send('burn', { type: 'burn' });
          break;
        }
        const plan = voy.loiPlan(sim.host);
        if (plan && !plan.captured && plan.timeToIgnition < LOI_REALTIME_LEAD - 5) send('burn', { type: 'burn' });
        break;
      }
      case 'lunarOrbit': {
        if (this.descentAt === null) this.descentAt = this.realTime + DESCENT_DELAY;
        if (this.realTime >= this.descentAt && voy.sites && voy.sites.length > 0) {
          const site = voy.sites.find((s) => s.difficulty === 'easy') ?? voy.sites[0]!;
          send('descent', { type: 'startDescent', site: site.index, method: 'auto' });
        }
        break;
      }
      default:
        break;
    }
  }
}
