import * as THREE from 'three';
import { padGasCollider } from './padCollider';
import { emitParams, ParticlePool } from './particlePool';
import { PlumeCone } from './plume';

export interface ExhaustFrame {
  dt: number;
  time: number;
  /** Nozzle exit centres in the pad frame. */
  nozzles: THREE.Vector3[];
  nozzleRadius: number;
  /** Unit exhaust direction (opposite to thrust) in the pad frame. */
  dir: THREE.Vector3;
  /** Vehicle velocity in the pad frame (m/s). */
  velocity: THREE.Vector3;
  /** Actual thrust level 0..1. */
  level: number;
  /** Ambient pressure ratio 0..1 (1 = sea level). */
  pressureRatio: number;
}

const MAX_NOZZLES = 5;

/**
 * Layered engine exhaust: shader flame cones (one per nozzle), a hot core particle
 * layer, an outer glow layer and an atmospheric smoke trail. Every visual quantity
 * (length, brightness, density, expansion) is driven by the thrust level and ambient pressure.
 */
export class ExhaustEffect {
  readonly group = new THREE.Group();
  private readonly core: ParticlePool;
  private readonly outer: ParticlePool;
  private readonly smoke: ParticlePool;
  private readonly cones: PlumeCone[] = [];
  /** Volumetric option: a wide, faint outer shell per nozzle (layered "volume" look). */
  private readonly halos: PlumeCone[] = [];
  private readonly coneGeo = PlumeCone.geometry();
  readonly light: THREE.PointLight | null;
  private readonly e = emitParams();
  private acc = { core: 0, outer: 0, smoke: 0 };
  private readonly rates: { core: number; outer: number; smoke: number };
  private readonly tmp = new THREE.Vector3();
  private readonly perp1 = new THREE.Vector3();
  private readonly perp2 = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly down = new THREE.Vector3(0, -1, 0);

  constructor(budget: number, withCones: boolean, withLight: boolean, volumetric = false) {
    const coreCap = Math.floor(budget * 0.22);
    const outerCap = Math.floor(budget * 0.14);
    const smokeCap = Math.floor(budget * 0.34);
    this.core = new ParticlePool(coreCap, { additive: true });
    this.outer = new ParticlePool(outerCap, { additive: true });
    this.smoke = new ParticlePool(smokeCap, { additive: false, billow: true });
    this.smoke.uniforms.uGlowRange.value = 25;
    this.smoke.uniforms.uGlowColor.value.setRGB(0, 0, 0);
    this.rates = { core: (coreCap / 0.22) * 0.85, outer: (outerCap / 0.4) * 0.85, smoke: smokeCap / 7 };
    this.group.add(this.smoke.points, this.outer.points, this.core.points);
    if (withCones) {
      for (let i = 0; i < MAX_NOZZLES; i++) {
        const c = new PlumeCone(this.coneGeo);
        this.cones.push(c);
        this.group.add(c.mesh);
        if (volumetric) {
          const h = new PlumeCone(this.coneGeo);
          h.mesh.renderOrder = 1;
          this.halos.push(h);
          this.group.add(h.mesh);
        }
      }
    }
    this.light = withLight ? new THREE.PointLight(0xffa040, 0, 0, 2) : null;
    if (this.light) this.group.add(this.light);
  }

  setScale(heightPx: number, fov: number): void {
    for (const p of [this.core, this.outer, this.smoke]) p.setScale(heightPx, fov);
  }

  update(f: ExhaustFrame): void {
    const { dt, level, pressureRatio: pr } = f;
    const vac = 1 - pr;
    const n = Math.max(1, f.nozzles.length);
    // Perpendicular basis for spread.
    this.perp1.set(1, 0, 0);
    if (Math.abs(f.dir.x) > 0.9) this.perp1.set(0, 0, 1);
    this.perp1.cross(f.dir).normalize();
    this.perp2.crossVectors(f.dir, this.perp1).normalize();

    const exhaustSpeed = 120 + 160 * level;
    // Vacuum plumes expand, but they are thin and faint: keep the size bounded and the
    // brightness down so the bloom does not turn them into a screen-filling fireball.
    const spread = 0.06 + 0.22 * vac;
    const R = f.nozzleRadius;
    const e = this.e;

    // ---------------- flame cones
    const coneLen = R * (14 + 70 * level) * (1 + 0.35 * vac);
    this.cones.forEach((c, i) => {
      const nz = f.nozzles[i];
      const on = !!nz && level > 0.01;
      c.mesh.visible = on;
      if (!on || !nz) return;
      c.mesh.position.copy(nz);
      this.q.setFromUnitVectors(this.down, f.dir);
      c.mesh.quaternion.copy(this.q);
      c.uniforms.uLength.value = coneLen;
      c.uniforms.uR0.value = R * 0.92;
      c.uniforms.uR1.value = R * (2.8 + 2.2 * vac);
      c.uniforms.uIntensity.value = Math.min(1, level * 1.2) * (0.42 + 0.58 * pr);
      c.uniforms.uTime.value = f.time;
      c.uniforms.uDiamonds.value = pr;
      const h = this.halos[i];
      if (h) {
        h.mesh.visible = true;
        h.mesh.position.copy(nz);
        h.mesh.quaternion.copy(this.q);
        h.uniforms.uLength.value = coneLen * 1.25;
        h.uniforms.uR0.value = R * 1.3;
        h.uniforms.uR1.value = R * (5 + 3.5 * vac);
        h.uniforms.uIntensity.value = c.uniforms.uIntensity.value * (0.3 - 0.15 * vac);
        h.uniforms.uTime.value = f.time * 0.7;
        h.uniforms.uDiamonds.value = 0;
      }
    });
    this.halos.forEach((h, i) => {
      if (!this.cones[i]?.mesh.visible) h.mesh.visible = false;
    });

    // ---------------- particles
    const emit = (pool: ParticlePool, count: number, cb: (nz: THREE.Vector3) => void) => {
      for (let k = 0; k < count; k++) {
        const nz = f.nozzles[k % n];
        if (!nz) break;
        cb(nz);
        if (!pool.emit(e)) break;
      }
    };
    const jitter = (s: number) => (Math.random() * 2 - 1) * s;
    const setVel = (speed: number, spr: number, inherit: number) => {
      const a = jitter(spr);
      const b = jitter(spr);
      this.tmp
        .copy(f.dir)
        .addScaledVector(this.perp1, a)
        .addScaledVector(this.perp2, b)
        .normalize()
        .multiplyScalar(speed);
      e.vx = this.tmp.x + f.velocity.x * inherit;
      e.vy = this.tmp.y + f.velocity.y * inherit;
      e.vz = this.tmp.z + f.velocity.z * inherit;
    };
    const setPos = (nz: THREE.Vector3, back: number, r: number) => {
      e.x = nz.x + f.dir.x * back + jitter(r);
      e.y = nz.y + f.dir.y * back + jitter(r);
      e.z = nz.z + f.dir.z * back + jitter(r);
    };

    if (level > 0.01) {
      this.acc.core += this.rates.core * level * dt;
      const coreN = Math.floor(this.acc.core);
      this.acc.core -= coreN;
      emit(this.core, coreN, (nz) => {
        setPos(nz, Math.random() * coneLen * 0.15, R * 0.4);
        setVel(exhaustSpeed * (0.7 + Math.random() * 0.4), spread * 0.6, 1);
        e.life = 0.12 + Math.random() * 0.16 * (0.5 + level);
        e.size0 = R * 3.2;
        e.size1 = R * (7 + 3 * vac);
        e.r0 = 1; e.g0 = 0.9; e.b0 = 0.7; e.a0 = 0.55 * (0.3 + 0.7 * pr) + 0.1;
        e.r1 = 1; e.g1 = 0.45; e.b1 = 0.12; e.a1 = 0;
        e.drag = 0.5 + 4 * pr;
        e.gravity = 0;
      });

      this.acc.outer += this.rates.outer * level * dt;
      const outerN = Math.floor(this.acc.outer);
      this.acc.outer -= outerN;
      emit(this.outer, outerN, (nz) => {
        setPos(nz, coneLen * (0.1 + Math.random() * 0.4), R * 0.8);
        setVel(exhaustSpeed * 0.5, spread * 1.2, 1);
        e.life = 0.25 + Math.random() * 0.3;
        e.size0 = R * 7;
        e.size1 = R * (16 + 5 * vac);
        e.r0 = 1; e.g0 = 0.55; e.b0 = 0.18; e.a0 = (0.3 + 0.12 * pr) * (0.3 + 0.7 * pr);
        e.r1 = 0.6; e.g1 = 0.12; e.b1 = 0.04; e.a1 = 0;
        e.drag = 1 + 3 * pr;
        e.gravity = 0;
      });

      // Smoke only where there is air to carry it.
      if (pr > 0.02) {
        this.acc.smoke += this.rates.smoke * level * Math.min(1, pr * 2) * dt;
        const smokeN = Math.floor(this.acc.smoke);
        this.acc.smoke -= smokeN;
        emit(this.smoke, smokeN, (nz) => {
          setPos(nz, coneLen * (0.6 + Math.random() * 0.5), R * 1.5);
          setVel(exhaustSpeed * 0.35, 0.25, 0.85);
          e.life = 4 + Math.random() * 4;
          e.size0 = R * 5;
          e.size1 = R * 30 + 20;
          const g = 0.72 + Math.random() * 0.12;
          e.r0 = g; e.g0 = g * 0.97; e.b0 = g * 0.94; e.a0 = 0.32 * pr + 0.08;
          e.r1 = 0.85; e.g1 = 0.85; e.b1 = 0.86; e.a1 = 0;
          e.drag = 1.6;
          e.gravity = 0.4;
        });
      }
    }

    this.core.update(dt, padGasCollider);
    this.outer.update(dt, padGasCollider);
    this.smoke.update(dt, padGasCollider);

    // Flame-lit smoke and a flickering light at the plume.
    const glow = this.smoke.uniforms;
    const anchor = f.nozzles[0];
    if (anchor) {
      glow.uGlowPos.value.copy(anchor).addScaledVector(f.dir, coneLen * 0.5);
      glow.uGlowColor.value.setRGB(0.9, 0.42, 0.12).multiplyScalar(level * (0.85 + 0.15 * Math.random()));
      if (this.light) {
        this.light.position.copy(glow.uGlowPos.value);
        this.light.intensity = level * 60000 * (0.85 + 0.3 * Math.random()) * (0.3 + 0.7 * pr);
      }
    } else if (this.light) {
      this.light.intensity = 0;
    }
  }

  /** Fireball and smoke when the vehicle is destroyed (pad frame position). */
  burst(at: THREE.Vector3): void {
    const e = this.e;
    const rnd = (s: number) => (Math.random() * 2 - 1) * s;
    for (let i = 0; i < 160; i++) {
      e.x = at.x + rnd(4);
      e.y = at.y + Math.random() * 6;
      e.z = at.z + rnd(4);
      e.vx = rnd(45);
      e.vy = Math.random() * 50;
      e.vz = rnd(45);
      e.life = 0.6 + Math.random() * 1.2;
      e.size0 = 6;
      e.size1 = 30;
      e.r0 = 1; e.g0 = 0.7; e.b0 = 0.3; e.a0 = 0.6;
      e.r1 = 0.8; e.g1 = 0.2; e.b1 = 0.05; e.a1 = 0;
      e.drag = 2;
      e.gravity = 2;
      if (!this.outer.emit(e)) break;
    }
    for (let i = 0; i < 120; i++) {
      e.x = at.x + rnd(6);
      e.y = at.y + Math.random() * 10;
      e.z = at.z + rnd(6);
      e.vx = rnd(20);
      e.vy = 5 + Math.random() * 25;
      e.vz = rnd(20);
      e.life = 6 + Math.random() * 6;
      e.size0 = 10;
      e.size1 = 60;
      e.r0 = 0.2; e.g0 = 0.18; e.b0 = 0.16; e.a0 = 0.7;
      e.r1 = 0.35; e.g1 = 0.33; e.b1 = 0.32; e.a1 = 0;
      e.drag = 1;
      e.gravity = 3;
      if (!this.smoke.emit(e)) break;
    }
  }

  clear(): void {
    this.core.clear();
    this.outer.clear();
    this.smoke.clear();
  }

  dispose(): void {
    this.core.dispose();
    this.outer.dispose();
    this.smoke.dispose();
    this.cones.forEach((c) => c.dispose());
    this.halos.forEach((c) => c.dispose());
    this.coneGeo.dispose();
    this.light?.dispose();
  }
}
