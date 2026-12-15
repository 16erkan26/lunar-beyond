import { describe, expect, it } from 'vitest';
import { InputManager, type InputSource } from '../src/input/inputManager';
import { AdaptiveResolution, detectProfile, PROFILES, type DeviceInfo } from '../src/render/profiles';
import { formatClock } from '../src/ui/hud';

describe('input abstraction', () => {
  it('merges actions and axes from several sources into one frame, then resets', () => {
    const m = new InputManager();
    const fakePad: InputSource = { poll: (into) => into.addThrottleRate(0.6), dispose: () => undefined };
    const fakeKeys: InputSource = { poll: (into) => into.addThrottleRate(0.5), dispose: () => undefined };
    m.addSource(fakePad);
    m.addSource(fakeKeys);
    m.trigger('stage');
    m.setThrottle(0.4); // touch slider
    m.setTouchPitch(-1);
    m.addLook(0.1, 0);
    const f = m.frame();
    expect(f.actions).toEqual(['stage']);
    expect(f.throttleAbsolute).toBe(0.4);
    expect(f.throttleRate).toBe(1); // clamped
    expect(f.pitch).toBe(-1);
    expect(f.lookX).toBeCloseTo(0.1);
    const g = m.frame();
    expect(g.actions).toEqual([]);
    expect(g.throttleAbsolute).toBeNull();
    expect(g.lookX).toBe(0);
    expect(g.pitch).toBe(-1); // held touch pitch persists until released
  });

  it('drops actions while disabled', () => {
    const m = new InputManager();
    m.enabled = false;
    m.trigger('stage');
    expect(m.frame().actions).toEqual([]);
  });
});

describe('graphics profiles', () => {
  const base: DeviceInfo = { isIOS: false, isMobile: false, hardwareConcurrency: 8, maxTextureSize: 16384, gpu: '' };
  it('picks sensible defaults', () => {
    expect(detectProfile({ ...base, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' })).toBe('high');
    expect(detectProfile({ ...base, gpu: 'ANGLE (Intel(R) UHD Graphics 620)' })).toBe('medium');
    expect(detectProfile({ ...base, gpu: 'Google SwiftShader' })).toBe('low');
    expect(detectProfile({ ...base, isIOS: true, isMobile: true, hardwareConcurrency: 6, gpu: 'Apple GPU' })).toBe('medium');
    expect(detectProfile({ ...base, isMobile: true, deviceMemory: 2, hardwareConcurrency: 4 })).toBe('low');
  });

  it('low profile disables shadows and has the smallest particle budget', () => {
    expect(PROFILES.low.shadows).toBe(false);
    expect(PROFILES.low.particleBudget).toBeLessThan(PROFILES.medium.particleBudget);
    expect(PROFILES.medium.particleBudget).toBeLessThan(PROFILES.high.particleBudget);
  });
});

describe('adaptive resolution', () => {
  it('drops resolution under sustained slow frames and recovers with headroom', () => {
    const a = new AdaptiveResolution();
    for (let i = 0; i < 30 * 4; i++) a.update(1 / 30);
    expect(a.scale).toBeLessThan(1);
    expect(a.scale).toBeGreaterThanOrEqual(a.minScale);
    const low = a.scale;
    for (let i = 0; i < 60 * 20; i++) a.update(1 / 60);
    expect(a.scale).toBeGreaterThan(low);
    expect(a.scale).toBeLessThanOrEqual(1);
  });

  it('never goes below the minimum', () => {
    const a = new AdaptiveResolution();
    for (let i = 0; i < 10_000; i++) a.update(1 / 10);
    expect(a.scale).toBe(a.minScale);
  });
});

describe('hud formatting', () => {
  it('formats mission clocks', () => {
    expect(formatClock(9.7)).toBe('00:09');
    expect(formatClock(125)).toBe('02:05');
    expect(formatClock(3725)).toBe('01:02:05');
  });
});
