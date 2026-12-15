import { CONFIG } from '../core/config';
import { approach, clamp } from '../core/math';

export type EngineStatus = 'off' | 'igniting' | 'running' | 'flameout' | 'failed';

export interface EngineSnapshot {
  status: EngineStatus;
  level: number;
  temperature: number;
  health: number;
  ignitionTimer: number;
}

export type EngineEvent = 'running' | 'flameout' | 'failed';

const TAIL_OFF_RATE = 2.5;

/** Engine runtime state: ignition sequence, spool (actual thrust level), temperature and health. */
export class EngineState {
  status: EngineStatus = 'off';
  /** Actual thrust level 0..1 (lags behind the commanded throttle). */
  level = 0;
  temperature = CONFIG.engine.ambientTempC;
  health = 1;
  ignitionTimer = 0;

  get isBurning(): boolean {
    return this.status === 'igniting' || this.status === 'running';
  }

  /** Starts the ignition sequence. Returns false if the engine cannot be lit. */
  ignite(): boolean {
    if (this.status !== 'off') return false;
    this.status = 'igniting';
    this.ignitionTimer = 0;
    return true;
  }

  /**
   * Field restart of a failed engine once it has cooled: it comes back at reduced health,
   * so a second overheat fails it sooner. Returns false while it is still too hot.
   */
  repair(): boolean {
    if (this.status !== 'failed' || this.temperature > CONFIG.engine.repairMaxTempC) return false;
    this.status = 'off';
    this.level = 0;
    this.health = Math.max(this.health, CONFIG.engine.repairHealth);
    return true;
  }

  shutdown(): void {
    if (this.isBurning) this.status = 'off';
  }

  update(dt: number, throttle: number, hasFuel: boolean, spoolRate: number): EngineEvent[] {
    const events: EngineEvent[] = [];
    const cfg = CONFIG.engine;

    if (this.isBurning && !hasFuel) {
      this.status = 'flameout';
      events.push('flameout');
    }

    if (this.status === 'igniting') {
      this.ignitionTimer += dt;
      // During ignition thrust builds smoothly toward the commanded value.
      const cap = clamp(this.ignitionTimer / cfg.ignitionDuration, 0, 1);
      this.level = approach(this.level, Math.min(throttle, cap), spoolRate * 2 * dt);
      if (this.ignitionTimer >= cfg.ignitionDuration) {
        this.status = 'running';
        events.push('running');
      }
    } else if (this.status === 'running') {
      this.level = approach(this.level, clamp(throttle, 0, 1), spoolRate * dt);
    } else {
      this.level = approach(this.level, 0, TAIL_OFF_RATE * dt);
    }

    // First-order thermal model: equilibrium temperature proportional to thrust level.
    const tEq = cfg.ambientTempC + this.level * cfg.fullThrustTempRiseC;
    this.temperature += ((tEq - this.temperature) * dt) / cfg.thermalTimeConstant;

    if (this.temperature > cfg.damageTempC && this.status !== 'failed') {
      this.health -= (this.temperature - cfg.damageTempC) * cfg.damagePerDegreeSecond * dt;
      if (this.health <= 0) {
        this.health = 0;
        this.status = 'failed';
        events.push('failed');
      }
    }
    return events;
  }

  snapshot(): EngineSnapshot {
    return {
      status: this.status,
      level: this.level,
      temperature: this.temperature,
      health: this.health,
      ignitionTimer: this.ignitionTimer,
    };
  }

  static fromSnapshot(s: EngineSnapshot): EngineState {
    const e = new EngineState();
    e.status = s.status;
    e.level = s.level;
    e.temperature = s.temperature;
    e.health = s.health;
    e.ignitionTimer = s.ignitionTimer;
    return e;
  }
}
