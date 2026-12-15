import { describe, expect, it } from 'vitest';
import { Copilot } from '../src/mission/copilot';

describe('copilot', () => {
  it('says one-off lines only once per journey', () => {
    const c = new Copilot();
    expect(c.handle({ type: 'liftoff' })?.key).toBe('copilot.liftoff');
    expect(c.handle({ type: 'liftoff' })).toBeNull();
    expect(c.handle({ type: 'stage.empty', stage: 1 })?.key).toBe('copilot.stageEmpty');
    expect(c.handle({ type: 'stage.empty', stage: 1 })).toBeNull();
    expect(c.handle({ type: 'stage.empty', stage: 2 })?.params).toEqual({ stage: 2 });
  });

  it('applies cooldowns to repeatable warnings', () => {
    const c = new Copilot();
    const w = { type: 'engine.tempWarning', stage: 1, temperature: 945.4 } as const;
    expect(c.handle(w)?.params).toEqual({ temp: 945 });
    c.tick(10);
    expect(c.handle(w)).toBeNull();
    c.tick(40);
    expect(c.handle(w)).not.toBeNull();
  });

  it('stays silent for routine events (countdown ticks, debris)', () => {
    const c = new Copilot();
    expect(c.handle({ type: 'countdown.tick', t: 7 })).toBeNull();
    expect(c.handle({ type: 'debris.impact', debrisId: 1 })).toBeNull();
    expect(c.handle({ type: 'engine.running', stage: 1 })).toBeNull();
  });

  it('remembers what it already said across save/load', () => {
    const c = new Copilot();
    c.handle({ type: 'liftoff' });
    const restored = Copilot.fromSnapshot(c.snapshot());
    expect(restored.handle({ type: 'liftoff' })).toBeNull();
  });

  it('formats numbers the Turkish way', () => {
    const c = new Copilot();
    expect(c.handle({ type: 'liftoff.insufficient', twr: 0.876 })?.params).toEqual({ twr: '0,88' });
  });
});

describe('copilot — Phase 3 (landing and surface)', () => {
  const outcomes = ['soft', 'hard', 'tipped', 'fuelOut', 'crash'] as const;

  it('gives distinct feedback for every landing outcome', () => {
    const keys = outcomes.map(
      (outcome) => new Copilot().handle({ type: 'lander.landed', outcome, vImpact: 1, hImpact: 0, tiltDeg: 0 })?.key,
    );
    expect(keys.every((k) => typeof k === 'string')).toBe(true);
    expect(new Set(keys).size).toBe(outcomes.length);
  });

  it('reports the landing outcome once per landing', () => {
    const c = new Copilot();
    const e = { type: 'lander.landed', outcome: 'soft', vImpact: 1, hImpact: 0, tiltDeg: 0 } as const;
    expect(c.handle(e)).not.toBeNull();
    expect(c.handle(e)).toBeNull();
  });

  it('escalates suit O2 warnings by level and does not spam them', () => {
    const c = new Copilot();
    const k30 = c.handle({ type: 'suit.o2', level: 30 });
    expect(c.handle({ type: 'suit.o2', level: 30 })).toBeNull();
    const k15 = c.handle({ type: 'suit.o2', level: 15 });
    const k5 = c.handle({ type: 'suit.o2', level: 5 });
    expect(new Set([k30?.key, k15?.key, k5?.key]).size).toBe(3);
    expect(k5!.priority).toBeGreaterThan(k30!.priority);
  });
});
