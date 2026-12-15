import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/random';
import { LANDER, LanderSim, type ActuatorCommand } from '../src/lunar/landerSim';
import { LandingAutopilot, periluneRadius } from '../src/lunar/landingAutopilot';
import { generateLandingSites, type LandingSite } from '../src/lunar/landingSites';
import { MOON_OMEGA, SiteFrame, fixedToInertial, inertialToFixed } from '../src/lunar/moonFrame';
import { Terrain } from '../src/lunar/terrain';
import { MOON_MU, MOON_RADIUS } from '../src/physics/constants';
import { Quat } from '../src/physics/quat';
import { Vec3 } from '../src/physics/vec3';
import { SELENE_3 } from '../src/rocket/definitions';

const SITES = generateLandingSites(1.0, 3 * 86400, 1234);
const SM = SELENE_3.stages[SELENE_3.stages.length - 1]!;
const DRY = SELENE_3.payload.mass + SM.dryMass;
const OFF: ActuatorCommand = { throttle: 0, torque: Vec3.ZERO };

/** Lander at rest pose above the site: upright, `h` metres of foot clearance. */
function hovering(site: LandingSite, h: number, opts: { ax?: number; az?: number; v?: Vec3; tiltDeg?: number; prop?: number } = {}): LanderSim {
  const f = new SiteFrame(site.longitude);
  const t = new Terrain(site.terrain);
  const ax = opts.ax ?? 0;
  const az = opts.az ?? 0;
  const ground = t.height(ax, az, true);
  const r = f.point(ax, ground + h + LANDER.cgHeight, az);
  const up = r.normalize();
  // Body: +Y up, −Z north (heading north).
  let q = Quat.fromBasis(f.E, up, f.N.scale(-1));
  if (opts.tiltDeg) q = Quat.fromAxisAngle(f.N, (opts.tiltDeg * Math.PI) / 180).mul(q);
  const l = new LanderSim(site, { r, v: opts.v ?? Vec3.ZERO, q, dryMass: DRY, propellant: opts.prop ?? 2500, propellantCapacity: SM.propellantMass });
  l.gearCmd = true;
  l.gear = 1;
  return l;
}

function runUntilDone(l: LanderSim, ctrl: (l: LanderSim) => ActuatorCommand, maxT = 1500): number {
  let t = 0;
  while (l.phase === 'flight' && t < maxT) {
    l.step(1 / 30, ctrl);
    t += 1 / 30;
  }
  return t;
}

describe('lunar frame', () => {
  it('converts between the inertial and the Moon-fixed rotating frame', () => {
    const r = new Vec3(1e8, 3.5e8, 2e5);
    const v = new Vec3(900, -300, 10);
    const f = inertialToFixed(0.7, 12345, r, v);
    const back = fixedToInertial(0.7, 12345, f.r, f.v);
    expect(back.r.sub(r).length()).toBeLessThan(1e-3);
    expect(back.v.sub(v).length()).toBeLessThan(1e-9);
  });

  it('site arc coordinates round-trip', () => {
    const f = new SiteFrame(0.4);
    const p = f.point(1234, 56, -789);
    const a = f.arc(p);
    expect(a.ax).toBeCloseTo(1234, 6);
    expect(a.az).toBeCloseTo(-789, 6);
    expect(p.length() - MOON_RADIUS).toBeCloseTo(56, 6);
  });
});

describe('landing sites and terrain', () => {
  it('offers three sites of increasing difficulty', () => {
    expect(SITES.map((s) => s.difficulty)).toEqual(['easy', 'medium', 'hard']);
    for (const s of SITES) expect(s.sunElevation).toBeGreaterThan(0);
    const slope = SITES.map((s) => new Terrain(s.terrain).slopeAt(0, 0, 5));
    expect(slope[0]!).toBeLessThan(slope[2]!);
    expect(SITES[0]!.rockCover).toBeLessThan(SITES[2]!.rockCover);
  });

  it('terrain is deterministic and continuous', () => {
    const a = new Terrain(SITES[1]!.terrain);
    const b = new Terrain(SITES[1]!.terrain);
    for (let i = 0; i < 50; i++) {
      const x = i * 137.3 - 3000;
      const z = i * 71.9 - 1500;
      expect(a.height(x, z, true)).toBe(b.height(x, z, true));
      expect(Math.abs(a.height(x + 0.05, z) - a.height(x, z))).toBeLessThan(0.5);
    }
  });
});

describe('landing physics', () => {
  it('falls with lunar gravity (≈1.62 m/s²) and no atmosphere', () => {
    const l = hovering(SITES[0]!, 2000);
    l.step(2, () => OFF);
    const a = (-l.v.dot(l.up()) * 2) / (2 * 2); // v = a·t → a = v/t
    expect(a).toBeGreaterThan(1.6);
    expect(a).toBeLessThan(1.64);
    expect(MOON_MU / (MOON_RADIUS * MOON_RADIUS)).toBeCloseTo(1.62, 2);
  });

  it('burns propellant at the rate the specific impulse implies', () => {
    const l = hovering(SITES[0]!, 3000);
    const m0 = l.mass();
    const t = 20;
    l.step(t, () => ({ throttle: 1, torque: Vec3.ZERO }));
    const used = m0 - l.mass();
    const expected = (LANDER.thrustMax / (LANDER.isp * 9.80665)) * (t - LANDER.ignitionDelay - 1 / LANDER.spoolRate / 2);
    expect(Math.abs(used - expected) / expected).toBeLessThan(0.05);
    expect(LANDER.thrustMax).toBe(SM.engine.thrustVac);
    expect(LANDER.isp).toBe(SM.engine.ispVac);
  });

  it('a gentle touchdown compresses the legs, settles and is soft', () => {
    const l = hovering(SITES[0]!, 0.6, { v: new Vec3(0, 0, 0) });
    runUntilDone(l, () => OFF);
    expect(l.phase).toBe('landed');
    expect(l.outcome).toBe('soft');
    expect(l.legs.every((g) => g.contact)).toBe(true);
    const c = l.legs.map((g) => g.compression);
    expect(Math.max(...c)).toBeLessThan(LANDER.stroke);
    expect(Math.min(...c)).toBeGreaterThan(0.01);
  });

  it('a 4.5 m/s impact is a hard landing (damage), 12 m/s is a crash', () => {
    const hard = hovering(SITES[0]!, 0.3);
    hard.v = hard.up().scale(-4.5);
    runUntilDone(hard, () => OFF);
    expect(hard.outcome).toBe('hard');
    expect(hard.health).toBeLessThan(1);
    expect(hard.canEva()).toBe(true);

    const crash = hovering(SITES[0]!, 0.3);
    crash.v = crash.up().scale(-12);
    runUntilDone(crash, () => OFF);
    expect(crash.outcome).toBe('crash');
    expect(crash.phase).toBe('destroyed');
  });

  it('sideways drift on touchdown can tip the vehicle over', () => {
    const l = hovering(SITES[2]!, 0.3, { tiltDeg: 20 });
    const f = new SiteFrame(SITES[2]!.longitude);
    l.v = l.up().scale(-2).add(f.E.scale(6));
    runUntilDone(l, () => OFF);
    expect(l.outcome).toBe('tipped');
    expect(l.canEva()).toBe(false);
  });

  it('landing with the gear retracted damages the hull', () => {
    const l = hovering(SITES[0]!, 1.5);
    l.gear = 0;
    l.gearCmd = false;
    l.v = l.up().scale(-2);
    runUntilDone(l, () => OFF);
    expect(['hard', 'crash']).toContain(l.outcome);
    expect(l.health).toBeLessThan(1);
  });

  it('running out of propellant in the air is reported', () => {
    const l = hovering(SITES[0]!, 60, { prop: 15 });
    runUntilDone(l, () => ({ throttle: 0.3, torque: Vec3.ZERO }));
    expect(l.fuelOutInFlight).toBe(true);
    expect(l.outcome).toBe('fuelOut');
  });

  it('snapshot round-trip preserves the state', () => {
    const l = hovering(SITES[1]!, 400, { v: new Vec3(3, -1, 2) });
    l.step(1, () => ({ throttle: 0.4, torque: new Vec3(0.2, 0, 0) }));
    const c = LanderSim.fromSnapshot(JSON.parse(JSON.stringify(l.snapshot())));
    expect(c.r.sub(l.r).length()).toBe(0);
    expect(c.propellant).toBe(l.propellant);
    expect(c.telemetry().altitude).toBeCloseTo(l.telemetry().altitude, 9);
  });
});

describe('landing autopilot', () => {
  it('lands softly from lunar orbit on every site, in both orbit directions', () => {
    for (const site of SITES) {
      for (const s of [1, -1]) {
        const r0 = MOON_RADIUS + 110_000;
        const th = site.longitude + 2.0;
        const r = new Vec3(Math.cos(th) * r0, Math.sin(th) * r0, 0);
        const vc = Math.sqrt(MOON_MU / r0);
        const vin = new Vec3(-Math.sin(th) * s * vc, Math.cos(th) * s * vc, 0);
        const v = vin.sub(MOON_OMEGA.cross(r));
        expect(periluneRadius(r, v)).toBeCloseTo(r0, -2);
        const l = new LanderSim(site, { r, v, dryMass: DRY, propellant: 4880, propellantCapacity: SM.propellantMass });
        const ap = new LandingAutopilot();
        const seen = new Set<string>();
        let t = 0;
        while (l.phase === 'flight' && t < 20_000) {
          l.step(l.altitude() > 5000 && !l.engineOn ? 1 : 1 / 30, (x) => ap.update(x));
          t += l.altitude() > 5000 && !l.engineOn ? 1 : 1 / 30;
          for (const e of ap.drainEvents()) seen.add(e.type);
        }
        expect(l.outcome).toBe('soft');
        expect(l.telemetry().distanceToSite).toBeLessThan(60);
        for (const k of ['ap.doi', 'ap.doiDone', 'ap.pdi', 'ap.gear', 'ap.approach', 'ap.contact']) expect(seen.has(k)).toBe(true);
        expect(l.propellant).toBeGreaterThan(200);
      }
    }
  }, 120_000);

  it('recovers from varied initial conditions near the site (Monte Carlo)', () => {
    const rng = new Rng(42);
    let soft = 0;
    const N = 30;
    for (let i = 0; i < N; i++) {
      const site = SITES[i % 3]!;
      const f = new SiteFrame(site.longitude);
      const h = rng.range(300, 2500);
      const l = hovering(site, h, {
        ax: rng.range(-800, 800),
        az: rng.range(-800, 800),
        tiltDeg: rng.range(-15, 15),
        prop: 1500,
      });
      l.v = l.up().scale(rng.range(-35, 0)).add(f.E.scale(rng.range(-40, 40))).add(f.N.scale(rng.range(-20, 20)));
      l.gear = 0;
      l.gearCmd = false;
      const ap = new LandingAutopilot();
      ap.mode = 'approach';
      ap.pdiDone = true;
      runUntilDone(l, (x) => ap.update(x));
      if (l.outcome === 'soft') soft++;
    }
    expect(soft / N).toBeGreaterThanOrEqual(0.95);
  }, 120_000);

  it('hands over to the pilot at the approach gate for a manual landing, and resumes on request', () => {
    const l = hovering(SITES[0]!, 1500, { prop: 1500, v: new Vec3(0, 0, 0) });
    const ap = new LandingAutopilot();
    ap.mode = 'approach';
    ap.pdiDone = true;
    ap.handover = true;
    let t = 0;
    while (l.control === 'auto' && t < 600) {
      l.step(1 / 30, (x) => ap.update(x));
      t += 1 / 30;
    }
    expect(l.control).toBe('manual');
    expect(ap.drainEvents().some((e) => e.type === 'ap.handover')).toBe(true);
    // Pilot gives control back: the autopilot lands from wherever the vehicle is.
    l.setControl('auto');
    ap.resume(l);
    runUntilDone(l, (x) => (x.control === 'auto' ? ap.update(x) : OFF));
    expect(l.outcome).toBe('soft');
  });
});
