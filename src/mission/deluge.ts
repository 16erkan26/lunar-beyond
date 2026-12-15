import { CONFIG } from '../core/config';
import { approach } from '../core/math';

export interface DelugeSnapshot {
  valveOpen: boolean;
  flow: number;
  shutoffTimer: number | null;
}

/**
 * Sound-suppression water deluge. Valves open at T-5; flow ramps up; valves close
 * a while after liftoff (or after an abort).
 */
export class DelugeSystem {
  valveOpen = false;
  /** Normalised water flow 0..1. */
  flow = 0;
  shutoffTimer: number | null = null;

  open(): void {
    this.valveOpen = true;
    this.shutoffTimer = null;
  }

  close(): void {
    this.valveOpen = false;
    this.shutoffTimer = null;
  }

  scheduleShutoff(delay: number): void {
    if (this.valveOpen) this.shutoffTimer = delay;
  }

  update(dt: number): void {
    if (this.shutoffTimer !== null) {
      this.shutoffTimer -= dt;
      if (this.shutoffTimer <= 0) this.close();
    }
    const cfg = CONFIG.deluge;
    this.flow = this.valveOpen
      ? approach(this.flow, 1, cfg.rampUpRate * dt)
      : approach(this.flow, 0, cfg.rampDownRate * dt);
  }

  /**
   * Steam production 0..1: water flash-boiling in the exhaust. Grows with both water
   * flow and engine power, and only while the exhaust actually reaches the pad.
   */
  steamRate(thrustFraction: number, exhaustReachesPad: number): number {
    return this.flow * thrustFraction * exhaustReachesPad;
  }

  snapshot(): DelugeSnapshot {
    return { valveOpen: this.valveOpen, flow: this.flow, shutoffTimer: this.shutoffTimer };
  }

  static fromSnapshot(s: DelugeSnapshot): DelugeSystem {
    const d = new DelugeSystem();
    d.valveOpen = s.valveOpen;
    d.flow = s.flow;
    d.shutoffTimer = s.shutoffTimer;
    return d;
  }
}
