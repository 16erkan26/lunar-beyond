import * as THREE from 'three';
import { delugeNozzles, PAD } from '../objects/padLayout';
import { padGasCollider, padWaterCollider } from './padCollider';
import { emitParams, ParticlePool } from './particlePool';

export interface DelugeFrame {
  dt: number;
  /** Water flow 0..1 from the simulation. */
  flow: number;
  /** Steam production 0..1 from the simulation (water flow × thrust × exhaust reach). */
  steam: number;
  /** 0..1: exhaust energy hitting the pad (thrust × reach); raises dust where there is no water. */
  dust: number;
}

/**
 * Sound-suppression water spray plus the steam/ground cloud produced when exhaust
 * meets the water. Steam output = flow × thrust × reach (from the simulation);
 * without water the exhaust raises a darker dust cloud instead.
 */
export class DelugeEffect {
  readonly group = new THREE.Group();
  private readonly water: ParticlePool;
  private readonly steam: ParticlePool;
  private readonly nozzles = delugeNozzles();
  private readonly e = emitParams();
  private accWater = 0;
  private accSteam = 0;
  private readonly waterRate: number;
  private readonly steamRate: number;

  constructor(budget: number) {
    const waterCap = Math.floor(budget * 0.12);
    const steamCap = Math.floor(budget * 0.18);
    this.water = new ParticlePool(waterCap, { additive: false });
    this.steam = new ParticlePool(steamCap, { additive: false, billow: true });
    this.waterRate = (waterCap / 1.4) * 0.9;
    this.steamRate = (steamCap / 7.5) * 0.95;
    this.group.add(this.water.points, this.steam.points);
  }

  setScale(heightPx: number, fov: number): void {
    this.water.setScale(heightPx, fov);
    this.steam.setScale(heightPx, fov);
  }

  update(f: DelugeFrame): void {
    const e = this.e;
    const rnd = (s: number) => (Math.random() * 2 - 1) * s;

    // Water jets.
    this.accWater += this.waterRate * f.flow * f.dt;
    let nW = Math.floor(this.accWater);
    this.accWater -= nW;
    while (nW-- > 0) {
      const nz = this.nozzles[Math.floor(Math.random() * this.nozzles.length)]!;
      const speed = 14 + Math.random() * 6;
      e.x = nz.pos.x;
      e.y = nz.pos.y;
      e.z = nz.pos.z;
      e.vx = (nz.dir.x + rnd(0.15)) * speed;
      e.vy = (nz.dir.y + rnd(0.15)) * speed;
      e.vz = (nz.dir.z + rnd(0.15)) * speed;
      e.life = 1.0 + Math.random() * 0.6;
      e.size0 = 0.35;
      e.size1 = 1.4;
      e.r0 = 0.78; e.g0 = 0.86; e.b0 = 0.95; e.a0 = 0.55;
      e.r1 = 0.9; e.g1 = 0.94; e.b1 = 1; e.a1 = 0.1;
      e.drag = 0.2;
      e.gravity = -9.8;
      if (!this.water.emit(e)) break;
    }

    // Steam (white) or dust (tan) where the exhaust hits the pad.
    const dust = f.dust * Math.max(0, 1 - f.flow) * 0.35;
    const total = f.steam + dust;
    const steamFrac = total > 0 ? f.steam / total : 1;
    this.accSteam += this.steamRate * Math.min(1, total) * f.dt;
    let nS = Math.floor(this.accSteam);
    this.accSteam -= nS;
    while (nS-- > 0) {
      const outTrench = Math.random() < 0.6;
      if (outTrench) {
        e.x = rnd(PAD.trenchHalfWidth * 0.8);
        e.y = PAD.groundY + 1 + Math.random() * 3;
        e.z = 6 + Math.random() * 20;
        e.vx = rnd(4);
        e.vy = 2 + Math.random() * 6;
        e.vz = 30 + Math.random() * 25 * f.dust;
      } else {
        const a = Math.random() * Math.PI * 2;
        e.x = Math.cos(a) * 4;
        e.y = PAD.deckY + 0.5;
        e.z = Math.sin(a) * 4;
        const s = 10 + Math.random() * 14 * f.dust;
        e.vx = Math.cos(a) * s;
        e.vy = 3 + Math.random() * 5;
        e.vz = Math.sin(a) * s;
      }
      e.life = 5 + Math.random() * 4;
      e.size0 = 4;
      e.size1 = 26 + Math.random() * 14;
      const white = steamFrac;
      e.r0 = 0.95 * white + 0.55 * (1 - white);
      e.g0 = 0.95 * white + 0.48 * (1 - white);
      e.b0 = 0.97 * white + 0.40 * (1 - white);
      e.a0 = 0.5;
      e.r1 = e.r0; e.g1 = e.g0; e.b1 = e.b0; e.a1 = 0;
      e.drag = 0.7;
      e.gravity = 0.9 * white + 0.1;
      if (!this.steam.emit(e)) break;
    }

    this.water.update(f.dt, padWaterCollider);
    this.steam.update(f.dt, padGasCollider);
  }

  clear(): void {
    this.water.clear();
    this.steam.clear();
  }

  dispose(): void {
    this.water.dispose();
    this.steam.dispose();
  }
}
