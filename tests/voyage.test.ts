import { describe, expect, it } from 'vitest';
import { CONFIG, TRANSLUNAR_TIME_SCALE, timeScaleFor } from '../src/core/config';
import { SimClock } from '../src/core/simClock';
import { predictEncounter, planTli, solveCorrection } from '../src/mission/navigation';
import { EARTH_MU, EARTH_RADIUS } from '../src/physics/constants';
import { orbitalEnergy, positionFromElements, propagateKepler } from '../src/physics/kepler';
import { moonAngleForSeed } from '../src/physics/moonEphemeris';
import { satelliteCatalog } from '../src/physics/satelliteCatalog';
import { Vec3 } from '../src/physics/vec3';
import { Simulation, type SimSnapshot } from '../src/mission/simulation';
import { readySim } from './helpers';

/** Reference RK4 two-body integration. */
function rk4(r: Vec3, v: Vec3, dt: number, steps: number): { r: Vec3; v: Vec3 } {
  const acc = (p: Vec3) => p.scale(-EARTH_MU / Math.pow(p.length(), 3));
  for (let i = 0; i < steps; i++) {
    const k1v = acc(r);
    const k1r = v;
    const k2v = acc(r.addScaled(k1r, dt / 2));
    const k2r = v.addScaled(k1v, dt / 2);
    const k3v = acc(r.addScaled(k2r, dt / 2));
    const k3r = v.addScaled(k2v, dt / 2);
    const k4v = acc(r.addScaled(k3r, dt));
    const k4r = v.addScaled(k3v, dt);
    r = r.add(k1r.add(k2r.scale(2)).add(k3r.scale(2)).add(k4r).scale(dt / 6));
    v = v.add(k1v.add(k2v.scale(2)).add(k3v.scale(2)).add(k4v).scale(dt / 6));
  }
  return { r, v };
}

describe('orbital mechanics', () => {
  it('universal-variable Kepler propagation matches RK4 and conserves energy', () => {
    const r0 = new Vec3(0, EARTH_RADIUS + 300_000, 0);
    const v0 = new Vec3(8600, 300, 0); // elliptical
    const ref = rk4(r0, v0, 1, 7200);
    const k = propagateKepler(r0, v0, 7200);
    expect(k.r.sub(ref.r).length()).toBeLessThan(50);
    const e0 = orbitalEnergy(r0, v0);
    expect(Math.abs(orbitalEnergy(k.r, k.v) - e0) / Math.abs(e0)).toBeLessThan(1e-9);
  });

  it('satellites sit on bound Kepler orbits above the parking orbit', () => {
    const sats = satelliteCatalog(64);
    expect(sats.length).toBe(64);
    const p = [0, 0, 0];
    for (const s of sats) {
      const el = s.elements;
      expect(el.a * (1 - el.e)).toBeGreaterThan(EARTH_RADIUS + 400_000);
      // Radius at two epochs stays within [periapsis, apoapsis].
      for (const t of [0, 12345]) {
        positionFromElements(el, t, p);
        const r = Math.hypot(p[0]!, p[1]!, p[2]!);
        expect(r).toBeGreaterThan(el.a * (1 - el.e) - 1);
        expect(r).toBeLessThan(el.a * (1 + el.e) + 1);
      }
    }
  });
});

describe('course correction', () => {
  it('finds a small Δv that removes a trajectory deviation', () => {
    const moon0 = moonAngleForSeed(0x5eed1e);
    const rp = EARTH_RADIUS + 185_000;
    const r0 = new Vec3(0, rp, 0);
    const v0 = new Vec3(Math.sqrt(EARTH_MU / rp), 0, 0);
    const plan = planTli(r0, v0, 0, moon0, { mass: 40_000, thrust: 300_000, isp: 450 });
    const atIgn = propagateKepler(r0, v0, plan.ignitionTime);
    const vTli = atIgn.v.add(atIgn.v.normalize().scale(plan.dv));
    // Coast 10 h, then add a 3 m/s disturbance.
    const s = propagateKepler(atIgn.r, vTli, 36_000);
    const t = plan.ignitionTime + 36_000;
    // The impulsive approximation of the finite TLI burn misses a little: trim it first so
    // the reference trajectory is on target, then disturb it.
    const trim = solveCorrection(s.r, s.v, t, moon0);
    expect(trim.converged).toBe(true);
    const nominal = s.v.add(trim.dv);
    const disturbed = nominal.add(new Vec3(1.8, -2.4, 0));
    const before = predictEncounter(s.r, disturbed, t, moon0);
    expect(before.encounter).toBe(true);
    expect(Math.abs(before.deviation)).toBeGreaterThan(60_000);
    const sol = solveCorrection(s.r, disturbed, t, moon0);
    expect(sol.converged).toBe(true);
    expect(sol.magnitude).toBeLessThan(30);
    const after = predictEncounter(s.r, disturbed.add(sol.dv), t, moon0);
    expect(Math.abs(after.deviation)).toBeLessThan(2_000);
  });
});

describe('Earth–Moon journey (full scripted run)', () => {
  it('reaches the Moon in ~3 game days / ~20 real minutes, captures into lunar orbit and lands', () => {
    const sim = readySim();
    const clock = new SimClock();
    sim.command({ type: 'setThrottle', value: 0.92 });
    sim.command({ type: 'startCountdown' });
    let real = 0;
    let tliReal = -1;
    let tliClock = 0;
    let arrivalClock = -1;
    let arrivalReal = -1;
    let corrections = 0;
    let loiDvAtArrival = 0;
    let stageDvAtArrival = 0;
    let outcome: string | null = null;
    let orbitSnap: SimSnapshot | null = null;
    const seen = new Set<string>();
    while (real < 5400 && outcome === null && sim.voyage.phase !== 'lost' && sim.phase !== 'destroyed') {
      // One rendered "frame" of 1/60 s; the clock decides the simulated step lengths.
      clock.advance(sim, 1 / 60);
      real += 1 / 60;
      for (const e of sim.drainEvents()) {
        seen.add(e.type);
        if (e.type === 'stage.empty') sim.command({ type: 'stage' });
        if (e.type === 'tli.windowSoon') sim.command({ type: 'burn' });
        if (e.type === 'tli.complete') {
          sim.command({ type: 'stage' });
          tliReal = real;
          tliClock = sim.clock;
        }
        if (e.type === 'course.deviation') sim.command({ type: 'burn' });
        if (e.type === 'course.corrected') corrections++;
        if (e.type === 'approach.prep') sim.command({ type: 'systemsTest' });
        if (e.type === 'systems.failure') sim.command({ type: 'repairCoolant' });
        if (e.type === 'approach.arrived') {
          arrivalClock = sim.clock;
          arrivalReal = real;
          const vt = sim.voyageTelemetry();
          loiDvAtArrival = vt.loi?.dv ?? 0;
          stageDvAtArrival = vt.stageDv;
        }
        if (e.type === 'loi.windowSoon') sim.command({ type: 'burn' });
        if (e.type === 'loi.complete') {
          orbitSnap = JSON.parse(JSON.stringify(sim.snapshot())) as SimSnapshot;
          sim.command({ type: 'startDescent', site: 0, method: 'auto' });
        }
        if (e.type === 'lander.landed') outcome = e.outcome;
      }
    }
    expect(sim.phase).toBe('flight');
    for (const k of [
      'orbit.achieved',
      'tli.complete',
      'systems.failure',
      'systems.repaired',
      'approach.checklistComplete',
      'approach.arrived',
      'loi.start',
      'loi.complete',
      'descent.start',
      'ap.doi',
      'ap.pdi',
      'ap.gear',
      'ap.contact',
    ]) {
      expect(seen.has(k), k).toBe(true);
    }
    expect(corrections).toBeGreaterThanOrEqual(2);
    const gameDays = (arrivalClock - tliClock) / 86400;
    const realMin = (arrivalReal - tliReal) / 60;
    expect(gameDays).toBeGreaterThan(2.5);
    expect(gameDays).toBeLessThan(3.5);
    expect(realMin).toBeGreaterThan(16);
    expect(realMin).toBeLessThan(25);
    // Enough Δv left for lunar orbit insertion.
    expect(loiDvAtArrival).toBeGreaterThan(600);
    expect(stageDvAtArrival).toBeGreaterThan(loiDvAtArrival + 1800);
    expect(outcome).toBe('soft');
    expect(sim.voyage.phase).toBe('landed');
    // From lunar arrival to touchdown in a playable real time.
    expect((real - arrivalReal) / 60).toBeLessThan(25);

    // From the same lunar orbit, a trajectory that intersects the surface ends in an
    // impact (no passing through the Moon): cancel the orbital velocity and let it fall.
    expect(orbitSnap).not.toBeNull();
    const fall = Simulation.fromSnapshot(orbitSnap!);
    fall.vehicle.v = fall.voyage.moonVel(fall.clock);
    const fallClock = new SimClock();
    let impact = false;
    for (let i = 0; i < 60 * 900 && !impact; i++) {
      fallClock.advance(fall, 1 / 60);
      for (const e of fall.drainEvents()) if (e.type === 'vehicle.destroyed') impact = true;
    }
    expect(impact).toBe(true);
    expect(fall.phase).toBe('destroyed');
  }, 300_000);

  it('the coast compression is a fixed config value and real time is used otherwise', () => {
    expect(TRANSLUNAR_TIME_SCALE).toBeCloseTo((3 * 86400) / (20 * 60), 6);
    expect(timeScaleFor('realtime')).toBe(1);
    const sim = readySim();
    const clock = new SimClock();
    const c0 = sim.clock;
    for (let i = 0; i < 60; i++) clock.advance(sim, 1 / 60);
    expect(sim.clock - c0).toBeCloseTo(1, 6);
    expect(CONFIG.sim.fixedDt * TRANSLUNAR_TIME_SCALE).toBeCloseTo(1.8, 6);
  });
});
