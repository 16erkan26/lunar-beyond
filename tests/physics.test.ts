import { describe, expect, it } from 'vitest';
import { sampleAtmosphere } from '../src/physics/atmosphere';
import { ATMOSPHERE_TOP, EARTH_MU, EARTH_RADIUS } from '../src/physics/constants';
import { dragForce } from '../src/physics/drag';
import { gravityAccel, gravityAtAltitude } from '../src/physics/gravity';
import { rk4Step } from '../src/physics/integrator';
import { orbitSummary } from '../src/physics/orbit';
import { Vec3 } from '../src/physics/vec3';

describe('gravity', () => {
  it('is ~9.82 m/s² at the surface and decreases with altitude (inverse square)', () => {
    expect(gravityAtAltitude(0)).toBeCloseTo(9.82, 2);
    expect(gravityAtAltitude(400_000)).toBeCloseTo(8.69, 2);
    const g1 = gravityAtAltitude(EARTH_RADIUS); // r doubled
    expect(g1).toBeCloseTo(gravityAtAltitude(0) / 4, 6);
  });

  it('points toward the centre', () => {
    const a = gravityAccel(new Vec3(0, EARTH_RADIUS, 0));
    expect(a.x).toBeCloseTo(0, 9);
    expect(a.y).toBeLessThan(0);
  });
});

describe('atmosphere', () => {
  it('is densest at sea level, monotonic, and vacuum above the top', () => {
    const s0 = sampleAtmosphere(0);
    expect(s0.density).toBeCloseTo(1.225, 3);
    expect(s0.pressureRatio).toBe(1);
    let prev = s0.density;
    for (let h = 1000; h < ATMOSPHERE_TOP; h += 1000) {
      const d = sampleAtmosphere(h).density;
      expect(d).toBeLessThan(prev);
      prev = d;
    }
    expect(sampleAtmosphere(ATMOSPHERE_TOP).density).toBe(0);
    expect(sampleAtmosphere(300_000).pressureRatio).toBe(0);
  });

  it('drag opposes velocity and scales with v² and density', () => {
    const v = new Vec3(100, 0, 0);
    const f = dragForce(v, 1.2, 0.5, 10);
    expect(f.x).toBeCloseTo(-0.5 * 1.2 * 100 * 100 * 0.5 * 10, 6);
    const f2 = dragForce(v.scale(2), 1.2, 0.5, 10);
    expect(f2.x / f.x).toBeCloseTo(4, 9);
    expect(dragForce(v, 0, 0.5, 10).length()).toBe(0);
  });
});

describe('integrator + orbit', () => {
  it('keeps a circular orbit circular (RK4 energy conservation)', () => {
    const r0 = EARTH_RADIUS + 200_000;
    const vc = Math.sqrt(EARTH_MU / r0);
    let s = { r: new Vec3(0, r0, 0), v: new Vec3(vc, 0, 0), m: 1 };
    const period = 2 * Math.PI * Math.sqrt(r0 ** 3 / EARTH_MU);
    const dt = 0.5;
    for (let t = 0; t < period; t += dt) s = rk4Step(s, dt, 0, (r) => gravityAccel(r));
    expect(Math.abs(s.r.length() - r0)).toBeLessThan(50);
    const o = orbitSummary(s.r, s.v);
    expect(o.bound).toBe(true);
    expect(o.eccentricity).toBeLessThan(1e-4);
    expect(o.periapsisAltitude).toBeGreaterThan(199_000);
  });

  it('reports escape trajectories as unbound', () => {
    const r0 = EARTH_RADIUS + 200_000;
    const ve = Math.sqrt((2 * EARTH_MU) / r0);
    expect(orbitSummary(new Vec3(0, r0, 0), new Vec3(ve * 1.01, 0, 0)).bound).toBe(false);
  });
});
