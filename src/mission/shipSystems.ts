import { clamp } from '../core/math';
import { EARTH_RADIUS } from '../physics/constants';
import type { Vec3 } from '../physics/vec3';

const SUN_LEN = Math.hypot(0.5, 0.72, 0.62);
/** Fixed inertial Sun direction (unit vector, shared with the renderer). */
export const SUN_DIR = Object.freeze({ x: 0.5 / SUN_LEN, y: 0.72 / SUN_LEN, z: 0.62 / SUN_LEN });

/** True when the point is inside Earth's cylindrical shadow. */
export function inEarthShadow(r: Vec3): boolean {
  const d = r.x * SUN_DIR.x + r.y * SUN_DIR.y + r.z * SUN_DIR.z;
  if (d >= 0) return false;
  const px = r.x - SUN_DIR.x * d;
  const py = r.y - SUN_DIR.y * d;
  const pz = r.z - SUN_DIR.z * d;
  return px * px + py * py + pz * pz < EARTH_RADIUS * EARTH_RADIUS;
}

export const SYSTEMS = {
  batteryCapacityKWh: 40,
  solarKW: 3.4,
  baseLoadKW: 1.9,
  pumpLoadKW: 0.35,
  crew: 2,
  /** O₂ consumption per crew member (kg/s) ≈ 0.84 kg/day. */
  o2PerCrew: 0.84 / 86_400,
  o2CapacityKg: 120,
  nominalPressureKPa: 101.3,
  /** Cabin leak (kPa/s), made up from the O₂/N₂ supply. */
  leakKPaPerS: 0.01 / 3600,
  coolantNominalC: 18,
  coolantFailedC: 52,
  /** Coolant temperature time constant after a pump failure (s). */
  coolantFailTau: 6 * 3600,
  coolantRepairTau: 1800,
  coolantWarnC: 28,
  coolantCritC: 40,
};

export type SystemFault = 'none' | 'coolantPump';

export interface SystemsSnapshot {
  battery: number;
  o2: number;
  pressure: number;
  coolant: number;
  fault: SystemFault;
  faultTime: number | null;
  warned: boolean;
  critical: boolean;
  panels: boolean;
}

export type SystemsEvent =
  | { type: 'systems.failure'; system: 'coolant' }
  | { type: 'systems.warning'; system: 'coolant'; value: number }
  | { type: 'systems.critical'; system: 'coolant' }
  | { type: 'systems.repaired'; system: 'coolant' }
  | { type: 'systems.panels' };

export interface SystemsStatus {
  batteryFraction: number;
  solarKW: number;
  loadKW: number;
  sunlit: boolean;
  o2Kg: number;
  o2Fraction: number;
  pressureKPa: number;
  coolantC: number;
  cabinC: number;
  fault: SystemFault;
  critical: boolean;
  nominal: boolean;
}

/**
 * Spacecraft housekeeping: power (battery + solar panels, Earth shadow), life support
 * (oxygen, cabin pressure) and the thermal control loop. Values drift slowly with
 * simulated time; one scheduled coolant-pump failure requires the player to switch to
 * the backup pump in the engineering room.
 */
export class ShipSystems {
  battery = 1;
  o2 = SYSTEMS.o2CapacityKg;
  pressure = SYSTEMS.nominalPressureKPa;
  coolant = SYSTEMS.coolantNominalC;
  fault: SystemFault = 'none';
  /** Absolute sim time at which the pump failure will occur (null = none scheduled). */
  faultTime: number | null = null;
  warned = false;
  critical = false;
  /** Solar panels deployed (after orbit insertion). */
  panels = false;
  sunlit = true;
  private loadKW = SYSTEMS.baseLoadKW;
  private solarKW = 0;

  /** @param onGround ground power keeps the battery topped up on the pad. */
  update(dt: number, clock: number, r: Vec3, onGround: boolean, emit: (e: SystemsEvent) => void): void {
    this.sunlit = !inEarthShadow(r);
    this.solarKW = this.panels && this.sunlit ? SYSTEMS.solarKW : 0;
    this.loadKW = SYSTEMS.baseLoadKW + SYSTEMS.pumpLoadKW + (this.fault === 'coolantPump' ? 0.5 : 0);
    if (onGround) this.battery = 1;
    else {
      const net = this.solarKW - this.loadKW;
      this.battery = clamp(this.battery + (net * dt) / 3600 / SYSTEMS.batteryCapacityKWh, 0, 1);
    }

    const breath = SYSTEMS.crew * SYSTEMS.o2PerCrew * dt;
    const makeup = SYSTEMS.leakKPaPerS * dt * 0.05; // kg of gas to compensate the leak
    if (this.o2 > 0) {
      this.o2 = Math.max(0, this.o2 - breath - makeup);
      this.pressure += (SYSTEMS.nominalPressureKPa - this.pressure) * Math.min(1, dt / 600);
    } else {
      this.pressure = Math.max(0, this.pressure - SYSTEMS.leakKPaPerS * dt);
    }

    if (this.faultTime !== null && this.fault === 'none' && clock >= this.faultTime) {
      this.fault = 'coolantPump';
      this.faultTime = null;
      emit({ type: 'systems.failure', system: 'coolant' });
    }
    const target = this.fault === 'coolantPump' ? SYSTEMS.coolantFailedC : SYSTEMS.coolantNominalC;
    const tau = this.fault === 'coolantPump' ? SYSTEMS.coolantFailTau : SYSTEMS.coolantRepairTau;
    this.coolant += (target - this.coolant) * Math.min(1, dt / tau);
    if (!this.warned && this.coolant > SYSTEMS.coolantWarnC) {
      this.warned = true;
      emit({ type: 'systems.warning', system: 'coolant', value: this.coolant });
    }
    if (!this.critical && this.coolant > SYSTEMS.coolantCritC) {
      this.critical = true;
      emit({ type: 'systems.critical', system: 'coolant' });
    }
    if (this.critical && this.coolant < SYSTEMS.coolantWarnC) this.critical = false;
    if (this.warned && this.fault === 'none' && this.coolant < SYSTEMS.coolantWarnC - 3) this.warned = false;
  }

  deployPanels(emit: (e: SystemsEvent) => void): void {
    if (this.panels) return;
    this.panels = true;
    emit({ type: 'systems.panels' });
  }

  /** Switches the thermal loop to the backup pump. Returns false if nothing was wrong. */
  repairCoolant(emit: (e: SystemsEvent) => void): boolean {
    if (this.fault !== 'coolantPump') return false;
    this.fault = 'none';
    emit({ type: 'systems.repaired', system: 'coolant' });
    return true;
  }

  status(): SystemsStatus {
    return {
      batteryFraction: this.battery,
      solarKW: this.solarKW,
      loadKW: this.loadKW,
      sunlit: this.sunlit,
      o2Kg: this.o2,
      o2Fraction: this.o2 / SYSTEMS.o2CapacityKg,
      pressureKPa: this.pressure,
      coolantC: this.coolant,
      cabinC: 21 + 0.35 * (this.coolant - SYSTEMS.coolantNominalC),
      fault: this.fault,
      critical: this.critical,
      nominal: this.fault === 'none' && this.coolant < SYSTEMS.coolantWarnC && this.battery > 0.15 && this.o2 > 10,
    };
  }

  snapshot(): SystemsSnapshot {
    return {
      battery: this.battery,
      o2: this.o2,
      pressure: this.pressure,
      coolant: this.coolant,
      fault: this.fault,
      faultTime: this.faultTime,
      warned: this.warned,
      critical: this.critical,
      panels: this.panels,
    };
  }

  static fromSnapshot(s: SystemsSnapshot): ShipSystems {
    const x = new ShipSystems();
    x.battery = s.battery;
    x.o2 = s.o2;
    x.pressure = s.pressure;
    x.coolant = s.coolant;
    x.fault = s.fault;
    x.faultTime = s.faultTime;
    x.warned = s.warned;
    x.critical = s.critical;
    x.panels = s.panels;
    return x;
  }
}
