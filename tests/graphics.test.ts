import { describe, expect, it } from 'vitest';
import {
  AutoQuality,
  buildProfile,
  detectProfile,
  droppedPreset,
  effectiveOptions,
  limitOptions,
  MOBILE_PRESETS,
  presetOptions,
  PRESET_ORDER,
  PROFILES,
  type DeviceInfo,
} from '../src/render/profiles';
import { estimateGpuMemory, FrameTimer, VRAM_BUDGET_MB } from '../src/render/perfMonitor';
import { conicPoints } from '../src/ui/desktopHud';
import { EARTH_MU, EARTH_RADIUS } from '../src/physics/constants';
import * as THREE from 'three';

const PC: DeviceInfo = { isIOS: false, isMobile: false, hardwareConcurrency: 12, maxTextureSize: 16384, gpu: 'ANGLE (NVIDIA GeForce RTX 4050 Laptop GPU)' };

describe('graphics presets', () => {
  it('five presets on PC, increasing cost; mobile offers LOW–HIGH only', () => {
    expect(PRESET_ORDER).toEqual(['low', 'medium', 'high', 'ultra', 'cinematic']);
    expect(MOBILE_PRESETS).toEqual(['low', 'medium', 'high']);
    const p = PRESET_ORDER.map((id) => buildProfile(id));
    for (let i = 1; i < p.length; i++) {
      expect(p[i]!.particleBudget).toBeGreaterThanOrEqual(p[i - 1]!.particleBudget);
      expect(p[i]!.shadowMapSize).toBeGreaterThanOrEqual(p[i - 1]!.shadowMapSize);
      expect(p[i]!.sphereSegments).toBeGreaterThanOrEqual(p[i - 1]!.sphereSegments);
    }
    // A phone asking for ULTRA / CINEMATIC gets HIGH.
    expect(buildProfile('ultra', {}, true).id).toBe('high');
    expect(buildProfile('cinematic', {}, true).id).toBe('high');
  });

  it('mobile LOW–HIGH keep the Phase 3 look: no post-processing, hard PCF shadows', () => {
    for (const id of MOBILE_PRESETS) {
      const m = buildProfile(id, {}, true);
      expect(m).toEqual(PROFILES[id]);
      expect(m.post).toBe(false);
      expect(m.ssao).toBe(false);
      expect(m.shadowType).toBe('pcf');
      expect(m.cloudQuality).toBe(1);
      expect(m.atmosphereQuality).toBe(1);
      expect(m.textureScale).toBe(1);
    }
    expect(PROFILES.low.shadows).toBe(false);
  });

  it('PC HIGH: soft shadows, post-processing (bloom, ACES chain), MSAA; ULTRA adds SSAO / SMAA / reflections', () => {
    const h = buildProfile('high');
    expect(h.shadowType).toBe('pcfsoft');
    expect(h.post).toBe(true);
    expect(h.aa).toBe('msaa');
    const u = buildProfile('ultra');
    expect(u.ssao && u.reflections && u.volumetric).toBe(true);
    expect(u.aa).toBe('smaa');
    expect(u.shadowMapSize).toBe(4096);
    expect(buildProfile('cinematic').shadowType).toBe('vsm');
  });

  it('platform limits clamp heavy options on phones and keep options consistent', () => {
    const o = limitOptions({ ...presetOptions('ultra'), particleDensity: 9, resolutionScale: 3, fpsCap: 77 }, true);
    expect(o.ssao).toBe(false);
    expect(o.volumetrics).toBe(false);
    expect(o.shadowResolution).toBeLessThanOrEqual(2048);
    expect(o.antialiasing).toBe('fxaa');
    expect(o.particleDensity).toBe(1);
    expect(o.resolutionScale).toBe(1);
    expect(o.fpsCap).toBe(0);
    // SSAO / FXAA / SMAA need the post chain.
    const noPost = limitOptions({ ...presetOptions('ultra'), postProcessing: false }, false);
    expect(noPost.ssao).toBe(false);
    expect(noPost.antialiasing).toBe('msaa');
  });

  it('player overrides apply on top of the preset', () => {
    const p = buildProfile('high', { shadowResolution: 4096, terrainDetail: 3, particleDensity: 1.5, fpsCap: 60 });
    expect(p.shadowMapSize).toBe(4096);
    expect(p.rockInstances).toBe(buildProfile('ultra').rockInstances);
    expect(p.particleBudget).toBe(Math.round(buildProfile('high').particleBudget * 1.5));
    expect(p.fpsCap).toBe(60);
    expect(effectiveOptions('high', { ssao: true }).ssao).toBe(true);
  });

  it('auto-detection: RTX 4050 laptop starts on HIGH, never ULTRA automatically', () => {
    expect(detectProfile(PC)).toBe('high');
    expect(detectProfile({ ...PC, gpu: 'ANGLE (NVIDIA GeForce RTX 4090)' })).toBe('high');
    expect(detectProfile({ ...PC, gpu: 'Intel(R) Arc(TM) A770' })).toBe('high');
    expect(detectProfile({ ...PC, gpu: 'Microsoft Basic Render Driver' })).toBe('low');
  });
});

describe('automatic quality (hysteresis)', () => {
  const run = (q: AutoQuality, seconds: number, frameDt: number, allow = true) => {
    let down = 0;
    let up = 0;
    for (let t = 0; t < seconds; t += frameDt) {
      const c = q.update(frameDt, allow);
      if (c.presetStep < 0) down++;
      if (c.presetStep > 0) up++;
    }
    return { down, up };
  };

  it('slow frames lower the resolution first, then one preset at a time with a cooldown', () => {
    const q = new AutoQuality();
    q.setTarget(0);
    const r = run(q, 6, 1 / 30);
    expect(q.scale).toBeLessThan(1);
    expect(r.down).toBeLessThanOrEqual(1);
    const r2 = run(q, 60, 1 / 30);
    expect(q.presetDrop).toBe(2); // capped at maxDrop
    expect(r.down + r2.down).toBe(2);
  });

  it('no preset change when not allowed; fast frames recover slowly', () => {
    const q = new AutoQuality();
    run(q, 60, 1 / 25, false);
    expect(q.presetDrop).toBe(0);
    const q2 = new AutoQuality();
    run(q2, 40, 1 / 25);
    const dropped = q2.presetDrop;
    expect(dropped).toBeGreaterThan(0);
    // A few fast seconds are not enough to come back (no oscillation)…
    run(q2, 3, 1 / 120);
    expect(q2.presetDrop).toBe(dropped);
    // …sustained headroom is.
    run(q2, 120, 1 / 120);
    expect(q2.presetDrop).toBeLessThan(dropped);
  });

  it('the drop is relative to the chosen preset and never goes below LOW', () => {
    expect(droppedPreset('ultra', 1)).toBe('high');
    expect(droppedPreset('medium', 2)).toBe('low');
    expect(droppedPreset('low', 1)).toBe('low');
  });
});

describe('measuring tools', () => {
  it('frame timer reports FPS, average and worst frame', () => {
    const f = new FrameTimer(10);
    for (let i = 0; i < 9; i++) f.push(1 / 60);
    f.push(0.05);
    const s = f.stats();
    expect(s.worstMs).toBeCloseTo(50);
    expect(s.fps).toBeGreaterThan(40);
    expect(s.fps).toBeLessThan(60);
  });
  it('GPU memory estimate counts geometry, textures and frame buffers; budgets grow with presets', () => {
    const scene = new THREE.Scene();
    const tex = new THREE.DataTexture(new Uint8Array(256 * 256 * 4), 256, 256);
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshStandardMaterial({ map: tex })));
    const frame = { width: 1920, height: 1080, msaa: false, post: false, shadowMaps: 1, shadowSize: 2048 };
    const base = estimateGpuMemory([], frame);
    const withScene = estimateGpuMemory([scene], frame);
    expect(withScene - base).toBeGreaterThan(0.25); // 256² RGBA ≈ 0.25 MB + vertices
    expect(estimateGpuMemory([], { ...frame, post: true })).toBeGreaterThan(base);
    for (let i = 1; i < PRESET_ORDER.length; i++) {
      expect(VRAM_BUDGET_MB[PRESET_ORDER[i]!]).toBeGreaterThan(VRAM_BUDGET_MB[PRESET_ORDER[i - 1]!]);
    }
  });
});

describe('orbit map conic', () => {
  it('a circular orbit samples at constant radius; a hyperbola is cut before its asymptotes', () => {
    const r0 = EARTH_RADIUS + 200_000;
    const v0 = Math.sqrt(EARTH_MU / r0);
    const pts = conicPoints({ x: r0, y: 0 }, { x: 0, y: v0 }, EARTH_MU, 1e9);
    expect(pts.length).toBeGreaterThan(100);
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeCloseTo(r0, -1);
    const hyp = conicPoints({ x: r0, y: 0 }, { x: 0, y: v0 * 1.6 }, EARTH_MU, 5e8);
    expect(hyp.length).toBeGreaterThan(10);
    for (const p of hyp) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(5e8);
  });
});
