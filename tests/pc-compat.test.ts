import { describe, expect, it } from 'vitest';
import { InteriorSim } from '../src/interior/interiorSim';
import { PLAYER } from '../src/interior/player';
import { Copilot } from '../src/mission/copilot';
import { QUICK_SAVE_KEY, SAVE_KEY, SaveSystem } from '../src/save/saveSystem';
import { DEFAULT_SETTINGS, SETTINGS_KEY, SettingsStore } from '../src/save/settings';
import { MemoryStorage } from '../src/save/storage';
import { run, readySim } from './helpers';

describe('settings v1 → v2 (Phase 4)', () => {
  it('keeps every Phase 1–3 choice and adds the new PC / accessibility fields with defaults', () => {
    const storage = new MemoryStorage();
    const v1 = {
      version: 1,
      language: 'en',
      voice: false,
      subtitles: true,
      volume: 0.4,
      graphics: 'medium',
      adaptiveResolution: false,
      showFps: true,
      touchControls: 'off',
      tutorials: ['flight', 'eva', 'nonsense'],
    };
    storage.setItem(SETTINGS_KEY, JSON.stringify(v1));
    const s = new SettingsStore(storage).get();
    expect(s.version).toBe(2);
    expect(s.language).toBe('en');
    expect(s.voice).toBe(false);
    expect(s.volume).toBe(0.4);
    expect(s.graphics).toBe('medium');
    expect(s.adaptiveResolution).toBe(false);
    expect(s.showFps).toBe(true);
    expect(s.touchControls).toBe('off');
    expect(s.tutorials).toEqual(['flight', 'eva']);
    expect(s.sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
    expect(s.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
    expect(s.subtitleSize).toBe('m');
    expect(s.palette).toBe('default');
    expect(s.pauseOnBlur).toBe(true);
    expect(s.graphicsOptions).toEqual({});
  });

  it('accepts the PC presets and validates per-option overrides', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ version: 2, graphics: 'cinematic', graphicsOptions: { ssao: true, fpsCap: 60, antialiasing: 'taa', evil: 1, shadowResolution: 'x' } }),
    );
    const s = new SettingsStore(storage).get();
    expect(s.graphics).toBe('cinematic');
    expect(s.graphicsOptions).toEqual({ ssao: true, fpsCap: 60 });
    storage.setItem(SETTINGS_KEY, JSON.stringify({ graphics: 'extreme' }));
    expect(new SettingsStore(storage).get().graphics).toBe('auto');
  });
});

describe('one save format for phone and PC', () => {
  it('a phone export imports on PC unchanged; the quick-save slot is separate', () => {
    const phone = new MemoryStorage();
    const sim = readySim();
    sim.command({ type: 'setThrottle', value: 0.95 });
    sim.command({ type: 'startCountdown' });
    run(sim, 30);
    new SaveSystem(phone).save(sim, new Copilot(), new InteriorSim());
    const text = new SaveSystem(phone).exportString()!;

    const pc = new MemoryStorage();
    const main = new SaveSystem(pc);
    const quick = new SaveSystem(pc, QUICK_SAVE_KEY);
    expect(main.importString(text).ok).toBe(true);
    const a = main.load()!;
    expect(JSON.stringify(a.sim.snapshot())).toBe(JSON.stringify(sim.snapshot()));
    expect(quick.hasSave()).toBe(false);
    quick.save(a.sim, a.copilot, a.interior);
    expect(pc.getItem(QUICK_SAVE_KEY)).not.toBeNull();
    expect(QUICK_SAVE_KEY).not.toBe(SAVE_KEY);
    // Quick save is a full, valid save (it can be exported to the phone too).
    expect(SaveSystem.parse(pc.getItem(QUICK_SAVE_KEY)!).ok).toBe(true);
    quick.clear();
    expect(main.hasSave()).toBe(true);
  });
});

describe('interior walking on PC (crouch / jump)', () => {
  const standing = () => {
    const s = new InteriorSim();
    s.standUp();
    const g: [number, number, number] = [0, -9.81, 0];
    for (let i = 0; i < 60; i++) s.update(1 / 60, { x: 0, y: 0, up: 0 }, g);
    return { s, g };
  };

  it('Ctrl crouches (lower eye), releasing stands up again', () => {
    const { s, g } = standing();
    expect(s.player.grounded).toBe(true);
    const eye0 = s.player.eye()[1];
    for (let i = 0; i < 60; i++) s.update(1 / 60, { x: 0, y: 0, up: -1 }, g);
    expect(s.player.crouch).toBeGreaterThan(0.9);
    expect(eye0 - s.player.eye()[1]).toBeCloseTo(PLAYER.eye - PLAYER.crouchEye, 1);
    for (let i = 0; i < 60; i++) s.update(1 / 60, { x: 0, y: 0, up: 0 }, g);
    expect(s.player.crouch).toBeLessThan(0.1);
  });

  it('Space jumps once per press under gravity and lands again', () => {
    const { s, g } = standing();
    const y0 = s.player.p[1];
    let maxY = y0;
    for (let i = 0; i < 90; i++) {
      s.update(1 / 60, { x: 0, y: 0, up: 1 }, g);
      maxY = Math.max(maxY, s.player.p[1]);
    }
    expect(maxY - y0).toBeGreaterThan(0.1);
    // Held key: no bunny hopping — back on the floor and staying there.
    expect(s.player.p[1]).toBeCloseTo(y0, 2);
  });
});
