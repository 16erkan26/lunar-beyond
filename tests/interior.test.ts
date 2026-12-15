import { describe, expect, it } from 'vitest';
import { InteriorSim } from '../src/interior/interiorSim';
import { angularMomentum, linearMomentum, makeBody, resolvePair, integrate } from '../src/interior/rigidBody';
import { deckFloor, roomAt, ROOMS, DOORS, INTERACTIONS } from '../src/interior/layout';

const still = { x: 0, y: 0, up: 0 };

describe('interior layout', () => {
  it('has every required room', () => {
    const ids = ROOMS.map((r) => r.id);
    for (const id of ['cockpit', 'commons', 'galley', 'dining', 'cabinA', 'lab', 'medical', 'engineering', 'observatory', 'storage', 'lifeSupport'])
      expect(ids).toContain(id);
    expect(DOORS.length).toBeGreaterThan(8);
    expect(INTERACTIONS.some((i) => i.kind === 'coffeeMachine')).toBe(true);
  });
});

describe('microgravity rigid bodies', () => {
  it('pair collision conserves linear and angular momentum', () => {
    const a = makeBody([0, 0, 0], 0.1, 0.4);
    const dir = [0.19, 0.05, 0.02];
    const dl = Math.hypot(...dir);
    // Exactly touching, so the contact point is shared and no positional correction applies.
    const b = makeBody([(dir[0]! / dl) * 0.19999999, (dir[1]! / dl) * 0.19999999, (dir[2]! / dl) * 0.19999999], 0.1, 1.1);
    a.v = [1.2, 0.3, -0.1];
    a.w = [0, 2, 1];
    b.v = [-0.4, 0, 0.2];
    b.w = [3, 0, 0];
    const p0 = linearMomentum([a, b]);
    const L0 = angularMomentum([a, b]);
    const j = resolvePair(a, b, 0.35, 0.45);
    expect(j).toBeGreaterThan(0);
    const p1 = linearMomentum([a, b]);
    const L1 = angularMomentum([a, b]);
    for (let i = 0; i < 3; i++) {
      expect(p1[i]).toBeCloseTo(p0[i]!, 9);
      expect(L1[i]).toBeCloseTo(L0[i]!, 6);
    }
  });

  it('a free object keeps its momentum with no gravity', () => {
    const a = makeBody([0, 0, 0], 0.1, 0.5);
    a.v = [0.3, -0.2, 0.1];
    for (let i = 0; i < 600; i++) integrate(a, 1 / 60, [0, 0, 0]);
    expect(a.p[0]).toBeCloseTo(3, 6);
    expect(a.v[1]).toBeCloseTo(-0.2, 9);
  });
});

describe('interior simulation', () => {
  it('starts seated in the cockpit and walks under 1 g', () => {
    const sim = new InteriorSim();
    expect(sim.seated).toBe(true);
    expect(roomAt(sim.player.centre()).id).toBe('cockpit');
    sim.standUp();
    for (let i = 0; i < 120; i++) sim.update(1 / 60, still, [0, -9.81, 0]);
    expect(sim.mode).toBe('walk');
    const floor = deckFloor(3);
    expect(sim.player.p[1]).toBeGreaterThan(floor - 0.02);
    expect(sim.player.p[1]).toBeLessThan(floor + 0.1);
  });

  it('props settle under acceleration and stay inside the hull', () => {
    const sim = new InteriorSim();
    for (let i = 0; i < 60 * 8; i++) sim.update(1 / 60, still, [0, -9.81, 0]);
    for (const p of sim.props) {
      expect(Math.abs(p.p[0])).toBeLessThan(4);
      expect(Math.abs(p.p[2])).toBeLessThan(4);
      expect(Math.hypot(...p.v)).toBeLessThan(0.05);
    }
    expect(sim.awakeCount()).toBeLessThanOrEqual(sim.activeCap);
  });

  it('floats in free fall and objects keep drifting', () => {
    const sim = new InteriorSim();
    sim.standUp();
    for (let i = 0; i < 30; i++) sim.update(1 / 60, still, [0, 0, 0]);
    expect(sim.mode).toBe('float');
    const free = sim.props.find((p) => p.state === 'free')!;
    free.asleep = false;
    free.p = [0, deckFloor(1) + 1.3, 0];
    free.v = [0, 0.05, 0.1];
    const z0 = free.p[2];
    for (let i = 0; i < 60; i++) sim.update(1 / 60, still, [0, 0, 0]);
    expect(free.p[2] - z0).toBeGreaterThan(0.08);
  });

  it('snapshot round-trips', () => {
    const sim = new InteriorSim();
    sim.standUp();
    for (let i = 0; i < 30; i++) sim.update(1 / 60, { x: 0, y: 1, up: 0 }, [0, -9.81, 0]);
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    const b = InteriorSim.fromSnapshot(snap);
    expect(b.player.p).toEqual(sim.player.p);
    expect(b.props.length).toBe(sim.props.length);
  });
});
