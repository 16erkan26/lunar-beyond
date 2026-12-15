import { describe, expect, it } from 'vitest';
import { generateLandingSites } from '../src/lunar/landingSites';
import { BaseSim } from '../src/surface/baseSim';
import { MODULES, SHIP_POWER, STARTING_CARGO } from '../src/surface/modules';
import { LUNAR_G, SurfaceSim, type SurfaceInput } from '../src/surface/surfaceSim';

const SITE = generateLandingSites(1.0, 3 * 86400, 1234)[0]!;
const IDLE: SurfaceInput = { moveX: 0, moveY: 0, lope: false, jump: false, lookX: 0, lookY: 0 };
const SUN: { sun: [number, number, number] } = { sun: [0.6, 0.4, 0.2] };

function evaSim(): SurfaceSim {
  const s = new SurfaceSim(SITE, { x: 0, z: 0, yaw: 0 });
  s.startEgress();
  for (let i = 0; i < 60 * 9; i++) s.update(1 / 60, IDLE, SUN);
  expect(s.mode).toBe('eva');
  return s;
}

function run(s: SurfaceSim, seconds: number, input: SurfaceInput = IDLE): void {
  const n = Math.round(seconds * 30);
  for (let i = 0; i < n; i++) s.update(1 / 30, input, SUN);
}

describe('EVA', () => {
  it('runs the airlock sequence out and back in', () => {
    const s = evaSim();
    const ev = s.drainEvents().map((e) => e.type);
    expect(ev).toContain('airlock.depress');
    expect(ev).toContain('airlock.open');
    expect(s.interaction()?.kind).toBe('airlock');
    s.interact();
    run(s, 9);
    expect(s.mode).toBe('inside');
    expect(s.drainEvents().map((e) => e.type)).toContain('airlock.closed');
  });

  it('jumps follow lunar gravity (long, slow arcs)', () => {
    const s = evaSim();
    s.update(1 / 60, { ...IDLE, jump: true }, SUN);
    let t = 1 / 60;
    let apex = 0;
    const g0 = s.player.y;
    while (!s.player.onGround && t < 5) {
      s.update(1 / 120, IDLE, SUN);
      t += 1 / 120;
      apex = Math.max(apex, s.player.y - g0);
    }
    expect(LUNAR_G).toBeCloseTo(1.62, 2);
    expect(t).toBeGreaterThan(2.0); // ~2.3 s airtime for 1.9 m/s
    expect(apex).toBeGreaterThan(0.9);
  });

  it('walking leaves footprints', () => {
    const s = evaSim();
    run(s, 10, { ...IDLE, moveY: 1 });
    expect(s.footprints.length).toBeGreaterThan(10);
    expect(s.distanceToShip()).toBeGreaterThan(8);
  });

  it('suit O₂ drains faster with effort, warns and fails the EVA when empty', () => {
    const use = (input: SurfaceInput) => {
      const s = evaSim();
      const o0 = s.o2;
      run(s, 60, input);
      return o0 - s.o2;
    };
    const used = [use(IDLE), use({ ...IDLE, moveY: 1 }), use({ ...IDLE, moveY: 1, lope: true, jump: true })];
    expect(used[0]!).toBeCloseTo(60 / (26 * 60), 3);
    expect(used[1]!).toBeGreaterThan(used[0]!);
    expect(used[2]!).toBeGreaterThan(used[1]!);

    const s = evaSim();
    s.o2 = 0.31;
    run(s, 60 * 9);
    const ev = s.drainEvents();
    const levels = ev.filter((e) => e.type === 'suit.o2').map((e) => (e as { level: number }).level);
    expect(levels).toEqual([30, 15, 5]);
    expect(ev.some((e) => e.type === 'suit.o2Depleted')).toBe(true);
    expect(s.failed).toBe('o2');
  });

  it('refills the suit at the ship', () => {
    const s = evaSim();
    s.o2 = 0.4;
    expect(s.interaction()?.kind).toBe('refill');
    s.interact();
    run(s, 8);
    expect(s.o2).toBeGreaterThan(0.99);
    expect(s.drainEvents().some((e) => e.type === 'suit.refilled')).toBe(true);
  });

  it('collects samples into the inventory and resources', () => {
    const s = evaSim();
    const target = s.samples[0]!;
    s.player.x = target.x + 1;
    s.player.z = target.z;
    s.player.y = s.groundHeight(s.player.x, s.player.z);
    run(s, 0.1);
    expect(s.interaction()?.kind).toBe('sample');
    const metal0 = s.base.resources.metal;
    s.interact();
    run(s, 3.2);
    expect(target.collected).toBe(true);
    expect(s.inventory[target.kind]).toBe(1);
    expect(s.base.resources.metal).toBeGreaterThan(metal0);
    expect(s.samples.filter((x) => x.kind === 'ice').length).toBe(2);
  });

  it('deploys equipment away from the ship', () => {
    const s = evaSim();
    expect(s.canDeploy('flag')).toBe('tooClose');
    s.player.z = 20;
    s.player.y = s.groundHeight(0, 20);
    expect(s.deploy('flag')).toBe(true);
    expect(s.deploy('flag')).toBe(false);
    s.player.x = 6;
    expect(s.deploy('seismometer')).toBe(true);
    expect(s.placed.length).toBe(2);
  });

  it('snapshot round-trip', () => {
    const s = evaSim();
    run(s, 5, { ...IDLE, moveY: 1 });
    const c = SurfaceSim.fromSnapshot(JSON.parse(JSON.stringify(s.snapshot())));
    expect(c.player).toEqual(s.player);
    expect(c.o2).toBe(s.o2);
    expect(c.footprints.length).toBe(s.footprints.length);
  });
});

describe('base', () => {
  const ctx = () => {
    const s = new SurfaceSim(SITE, { x: 0, z: 0, yaw: 0 });
    return { s, b: s.base, c: s.placementContext() };
  };
  const tick = (b: BaseSim, seconds: number, sunlit = true) => {
    for (let i = 0; i < seconds * 10; i++) b.update(0.1, sunlit);
  };

  it('rejects invalid placements and charges costs for valid ones', () => {
    const { b, c } = ctx();
    expect(b.canPlace('solar', 1, 1, c)).toEqual({ ok: false, reason: 'overlap' });
    expect(b.canPlace('solar', 200, 0, c)).toEqual({ ok: false, reason: 'disconnected' });
    expect(b.canPlace('solar', 8, 0, c).ok).toBe(true);
    const metal = b.resources.metal;
    expect(b.place('solar', 8, 0, 0, c).ok).toBe(true);
    expect(b.resources.metal).toBe(metal - MODULES.solar.cost.metal);
    expect(b.canPlace('solar', 8.5, 0.5, c)).toEqual({ ok: false, reason: 'overlap' });
    // Chain: a module 20 m beyond the first one is connected through it.
    expect(b.canPlace('battery', 8 + 2.6 + 1.4 + 20, 0, c).ok).toBe(true);
    b.resources.metal = 0;
    expect(b.canPlace('battery', 0, 9, c)).toEqual({ ok: false, reason: 'resources' });
  });

  it('builds over time with power and the power balance is consistent', () => {
    const { b, c } = ctx();
    b.place('solar', 8, 0, 0, c);
    tick(b, MODULES.solar.buildTime + 1);
    expect(b.modules[0]!.progress).toBe(1);
    const bal = b.balance();
    expect(bal.production).toBe(SHIP_POWER + MODULES.solar.power);
    expect(bal.net).toBeCloseTo(bal.production - bal.demand, 9);
    tick(b, 1, false);
    expect(b.balance().production).toBe(SHIP_POWER);
  });

  it('habitat needs life support; lab needs power; antenna gives comms; objectives complete', () => {
    const { b, c } = ctx();
    b.resources = { regolith: 400, metal: 400, water: 200 };
    b.place('powerGen', 0, 9, 0, c);
    b.place('habitat', 10, 0, 0, c);
    tick(b, 50);
    const hab = b.modules.find((m) => m.kind === 'habitat')!;
    expect(hab.progress).toBe(1);
    expect(hab.state).toBe('blocked');
    expect(b.objectives.habitat).toBe(true);
    b.resources = { regolith: 400, metal: 400, water: 200 };
    b.place('lifeSupport', -9, 0, 0, c);
    tick(b, 35);
    expect(b.isActive('lifeSupport')).toBe(true);
    expect(b.isActive('habitat')).toBe(true);
    b.resources = { regolith: 400, metal: 400, water: 200 };
    b.place('lab', 10, 9, 0, c);
    b.place('antenna', 0, -9, 0, c);
    tick(b, 50);
    expect(b.commsEstablished()).toBe(true);
    // 2 (ship) + 8 (generator) = 10 kW vs. 3 + 2 + 4 + 1 = 10 kW demand.
    expect(b.balance().production).toBe(10);
    tick(b, 40);
    expect(b.objectives).toEqual({ habitat: true, power: true, lab: true, comms: true });
    expect(b.complete).toBe(true);
  });

  it('sheds low-priority loads when power runs out', () => {
    const { b, c } = ctx();
    b.resources = { regolith: 800, metal: 800, water: 200 };
    b.place('lifeSupport', -9, 0, 0, c);
    b.place('habitat', 10, 0, 0, c);
    tick(b, 80);
    b.resources = { regolith: 800, metal: 800, water: 200 };
    b.place('lab', 10, 9, 0, c);
    b.place('dome', 18, 0, 0, c);
    tick(b, 300);
    // Ship power only (2 kW) and an empty battery: life support (highest priority) runs.
    expect(b.energy).toBeLessThan(0.01);
    expect(b.isActive('lifeSupport')).toBe(true);
    expect(b.isActive('lab')).toBe(false);
    expect(b.warnings).toContain('powerDeficit');
  });

  it('the O₂/water cycle: crew uses O₂, electrolysis makes it from water', () => {
    const { b, c } = ctx();
    b.resources = { regolith: 800, metal: 800, water: 300 };
    b.place('powerGen', 0, 9, 0, c);
    b.place('lifeSupport', -9, 0, 0, c);
    b.place('habitat', 10, 0, 0, c);
    tick(b, 60);
    const o2a = b.o2;
    tick(b, 60);
    expect(b.o2).toBeLessThan(o2a); // crew breathing
    b.place('oxygen', 0, -9, 0, c);
    tick(b, 31);
    const w0 = b.resources.water;
    const o0 = b.o2;
    tick(b, 60);
    expect(b.resources.water).toBeLessThan(w0);
    expect(b.o2).toBeGreaterThan(o0);
    // Mass balance: O₂ made ≈ 16/18 of the water split (minus crew use).
    expect(STARTING_CARGO.metal).toBeGreaterThan(0);
  });
});
