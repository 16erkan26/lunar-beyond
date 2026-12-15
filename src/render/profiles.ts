/**
 * Graphics quality: presets (LOW … CINEMATIC), per-option overrides, platform limits,
 * automatic detection and the adaptive quality controller.
 * Pure TypeScript (no three.js import) so it can be unit-tested.
 */
export type ProfileId = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

export const PRESET_ORDER: readonly ProfileId[] = ['low', 'medium', 'high', 'ultra', 'cinematic'];
/** Presets offered on phones and tablets. */
export const MOBILE_PRESETS: readonly ProfileId[] = ['low', 'medium', 'high'];

export type ShadowType = 'pcf' | 'pcfsoft' | 'vsm';
export type AntiAliasing = 'off' | 'fxaa' | 'smaa' | 'msaa';

export interface GraphicsProfile {
  id: ProfileId;
  /** Upper bound on devicePixelRatio used for rendering. */
  maxPixelRatio: number;
  /** Context-level MSAA (needs a reload to change). */
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  /** Total live particles across all effects. */
  particleBudget: number;
  starCount: number;
  sphereSegments: number;
  /** Shader plume cones in addition to particles. */
  plumeCones: boolean;
  /** Point light from the exhaust. */
  exhaustLight: boolean;
  /** Satellites on Kepler orbits (the spec asks for ≥ 30; the low profile uses fewer). */
  satelliteCount: number;
  /** Nearby satellites get instanced 3D meshes (otherwise points only). */
  satelliteMeshes: boolean;
  /** Maximum simultaneously simulated interior objects (the rest sleep). */
  interiorActiveProps: number;
  /** Extra Earth detail octaves, Moon normal perturbation, specular breakup. */
  surfaceDetail: boolean;
  /** Simple lens flare for the Sun. */
  lensFlare: boolean;
  /** Lunar surface: max simultaneously live dust particles (Phase 3). */
  dustParticles: number;
  /** Lunar surface: terrain chunk vertex resolution (segments per side). */
  chunkSegments: number;
  /** Lunar surface: chunks built per frame at most. */
  chunkBuildsPerFrame: number;
  /** Lunar surface: rendered rock instances at most. */
  rockInstances: number;
  /** Lunar surface: number of LOD rings around the camera. */
  terrainRings: number;
  // ---- Phase 4 (PC) additions. The LOW–HIGH values reproduce the Phase 3 look.
  /** Procedural texture resolution multiplier. */
  textureScale: number;
  anisotropy: number;
  shadowType: ShadowType;
  /** Post-processing chain (bloom, tone-mapping pass, AA/SSAO passes). */
  post: boolean;
  aa: AntiAliasing;
  ssao: boolean;
  bloomStrength: number;
  /** Image-based reflections on metal surfaces (procedural environment map). */
  reflections: boolean;
  /** Layered exhaust / dust "volume" rendering. */
  volumetric: boolean;
  /** 0 basic, 1 standard, 2 high (extra cloud octave and cloud shading). */
  cloudQuality: number;
  /** 1 standard, 2 high (Mie forward lobe, multi-scattering tint). */
  atmosphereQuality: number;
  /** Render resolution multiplier on top of the pixel ratio (super-sampling > 1). */
  renderScale: number;
  /** 0 = unlimited (vsync). */
  fpsCap: number;
  /** Lunar rock field reach multiplier (view distance). */
  viewScale: number;
}

/** User-facing options; every preset fills all of them. */
export interface GraphicsOptions {
  /** 0 low … 3 ultra. */
  textureQuality: number;
  /** 0 (off), 1024, 2048, 4096. */
  shadowResolution: number;
  shadowSoftness: ShadowType;
  ssao: boolean;
  antialiasing: AntiAliasing;
  reflections: boolean;
  volumetrics: boolean;
  cloudQuality: number;
  atmosphere: number;
  /** 0.5 … 1.5 × the preset's particle budget. */
  particleDensity: number;
  /** 0 low … 3 ultra (Earth/Moon sphere, lunar terrain, rocks). */
  terrainDetail: number;
  /** 0 … 3. */
  satelliteDetail: number;
  /** 0 near, 1 normal, 2 far. */
  viewDistance: number;
  postProcessing: boolean;
  /** 0.5 … 2. */
  resolutionScale: number;
  fpsCap: number;
}

const TERRAIN_LEVELS = [
  { sphereSegments: 48, chunkSegments: 24, rockInstances: 1500, surfaceDetail: false },
  { sphereSegments: 80, chunkSegments: 32, rockInstances: 3500, surfaceDetail: false },
  { sphereSegments: 128, chunkSegments: 48, rockInstances: 7000, surfaceDetail: true },
  { sphereSegments: 160, chunkSegments: 64, rockInstances: 12000, surfaceDetail: true },
];
const SATELLITE_LEVELS = [
  { satelliteCount: 18, satelliteMeshes: false },
  { satelliteCount: 36, satelliteMeshes: true },
  { satelliteCount: 64, satelliteMeshes: true },
  { satelliteCount: 96, satelliteMeshes: true },
];
const VIEW_LEVELS = [
  { terrainRings: 4, viewScale: 0.8 },
  { terrainRings: 5, viewScale: 1 },
  { terrainRings: 6, viewScale: 1.4 },
];
const TEXTURE_LEVELS = [
  { textureScale: 1, anisotropy: 1 },
  { textureScale: 1, anisotropy: 4 },
  { textureScale: 1, anisotropy: 4 },
  { textureScale: 2, anisotropy: 16 },
];

/** Base values per preset that are not exposed as individual options. */
const BASE: Record<ProfileId, { maxPixelRatio: number; particleBudget: number; dustParticles: number; starCount: number; interiorActiveProps: number; chunkBuildsPerFrame: number; exhaustLight: boolean; lensFlare: boolean; bloomStrength: number }> = {
  low: { maxPixelRatio: 1, particleBudget: 900, dustParticles: 500, starCount: 1500, interiorActiveProps: 10, chunkBuildsPerFrame: 1, exhaustLight: false, lensFlare: false, bloomStrength: 0.3 },
  medium: { maxPixelRatio: 1.5, particleBudget: 2400, dustParticles: 1200, starCount: 3000, interiorActiveProps: 18, chunkBuildsPerFrame: 2, exhaustLight: true, lensFlare: false, bloomStrength: 0.3 },
  high: { maxPixelRatio: 2, particleBudget: 5000, dustParticles: 2500, starCount: 6000, interiorActiveProps: 32, chunkBuildsPerFrame: 3, exhaustLight: true, lensFlare: true, bloomStrength: 0.35 },
  ultra: { maxPixelRatio: 2, particleBudget: 8000, dustParticles: 4000, starCount: 9000, interiorActiveProps: 48, chunkBuildsPerFrame: 4, exhaustLight: true, lensFlare: true, bloomStrength: 0.45 },
  cinematic: { maxPixelRatio: 2.5, particleBudget: 12000, dustParticles: 6000, starCount: 12000, interiorActiveProps: 64, chunkBuildsPerFrame: 6, exhaustLight: true, lensFlare: true, bloomStrength: 0.55 },
};

/** Preset → options. Mobile presets keep the Phase 1–3 look (no post-processing). */
export function presetOptions(id: ProfileId, mobile = false): GraphicsOptions {
  const o: Record<ProfileId, GraphicsOptions> = {
    low: {
      textureQuality: 0,
      shadowResolution: 0,
      shadowSoftness: 'pcf',
      ssao: false,
      antialiasing: 'off',
      reflections: false,
      volumetrics: false,
      cloudQuality: 1,
      atmosphere: 1,
      particleDensity: 1,
      terrainDetail: 0,
      satelliteDetail: 0,
      viewDistance: 0,
      postProcessing: false,
      resolutionScale: 1,
      fpsCap: 0,
    },
    medium: {
      textureQuality: 1,
      shadowResolution: 1024,
      shadowSoftness: 'pcf',
      ssao: false,
      antialiasing: 'off',
      reflections: false,
      volumetrics: false,
      cloudQuality: 1,
      atmosphere: 1,
      particleDensity: 1,
      terrainDetail: 1,
      satelliteDetail: 1,
      viewDistance: 1,
      postProcessing: false,
      resolutionScale: 1,
      fpsCap: 0,
    },
    high: {
      textureQuality: 2,
      shadowResolution: 2048,
      shadowSoftness: mobile ? 'pcf' : 'pcfsoft',
      ssao: false,
      antialiasing: 'msaa',
      reflections: false,
      volumetrics: false,
      cloudQuality: mobile ? 1 : 2,
      atmosphere: mobile ? 1 : 2,
      particleDensity: 1,
      terrainDetail: 2,
      satelliteDetail: 2,
      viewDistance: 1,
      postProcessing: !mobile,
      resolutionScale: 1,
      fpsCap: 0,
    },
    ultra: {
      textureQuality: 3,
      shadowResolution: 4096,
      shadowSoftness: 'pcfsoft',
      ssao: true,
      antialiasing: 'smaa',
      reflections: true,
      volumetrics: true,
      cloudQuality: 2,
      atmosphere: 2,
      particleDensity: 1,
      terrainDetail: 3,
      satelliteDetail: 3,
      viewDistance: 2,
      postProcessing: true,
      resolutionScale: 1,
      fpsCap: 0,
    },
    cinematic: {
      textureQuality: 3,
      shadowResolution: 4096,
      shadowSoftness: 'vsm',
      ssao: true,
      antialiasing: 'smaa',
      reflections: true,
      volumetrics: true,
      cloudQuality: 2,
      atmosphere: 2,
      particleDensity: 1.5,
      terrainDetail: 3,
      satelliteDetail: 3,
      viewDistance: 2,
      postProcessing: true,
      resolutionScale: 1.25,
      fpsCap: 0,
    },
  };
  return { ...o[id] };
}

const clampInt = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Applies platform limits (phones/tablets cannot pick the heaviest settings). */
export function limitOptions(o: GraphicsOptions, mobile: boolean): GraphicsOptions {
  const r = { ...o };
  r.textureQuality = clampInt(r.textureQuality, 0, mobile ? 2 : 3);
  r.shadowResolution = [0, 1024, 2048, 4096].includes(r.shadowResolution) ? r.shadowResolution : 2048;
  if (mobile) r.shadowResolution = Math.min(r.shadowResolution, 2048);
  if (!['pcf', 'pcfsoft', 'vsm'].includes(r.shadowSoftness)) r.shadowSoftness = 'pcf';
  if (!['off', 'fxaa', 'smaa', 'msaa'].includes(r.antialiasing)) r.antialiasing = 'off';
  r.cloudQuality = clampInt(r.cloudQuality, 0, 2);
  r.atmosphere = clampInt(r.atmosphere, 1, 2);
  r.particleDensity = clamp(r.particleDensity, 0.5, mobile ? 1 : 1.5);
  r.terrainDetail = clampInt(r.terrainDetail, 0, mobile ? 2 : 3);
  r.satelliteDetail = clampInt(r.satelliteDetail, 0, mobile ? 2 : 3);
  r.viewDistance = clampInt(r.viewDistance, 0, mobile ? 1 : 2);
  r.resolutionScale = clamp(r.resolutionScale, 0.5, mobile ? 1 : 2);
  r.fpsCap = [0, 30, 60, 90, 120, 144].includes(r.fpsCap) ? r.fpsCap : 0;
  if (mobile) {
    r.ssao = false;
    r.volumetrics = false;
    if (r.antialiasing === 'smaa') r.antialiasing = 'fxaa';
  }
  // SSAO, FXAA and SMAA are passes of the post-processing chain.
  if (!r.postProcessing) {
    r.ssao = false;
    if (r.antialiasing === 'fxaa' || r.antialiasing === 'smaa') r.antialiasing = 'msaa';
  }
  return r;
}

/** Final render profile for a preset plus the player's overrides, within platform limits. */
export function buildProfile(id: ProfileId, overrides: Partial<GraphicsOptions> = {}, mobile = false): GraphicsProfile {
  const preset = mobile && !MOBILE_PRESETS.includes(id) ? 'high' : id;
  const o = limitOptions({ ...presetOptions(preset, mobile), ...overrides }, mobile);
  const b = BASE[preset];
  const terrain = TERRAIN_LEVELS[o.terrainDetail]!;
  const sat = SATELLITE_LEVELS[o.satelliteDetail]!;
  const view = VIEW_LEVELS[o.viewDistance]!;
  const tex = TEXTURE_LEVELS[o.textureQuality]!;
  return {
    id: preset,
    maxPixelRatio: b.maxPixelRatio,
    antialias: o.antialiasing === 'msaa',
    shadows: o.shadowResolution > 0,
    shadowMapSize: o.shadowResolution,
    particleBudget: Math.round(b.particleBudget * o.particleDensity),
    starCount: b.starCount,
    sphereSegments: terrain.sphereSegments,
    plumeCones: true,
    exhaustLight: b.exhaustLight,
    satelliteCount: sat.satelliteCount,
    satelliteMeshes: sat.satelliteMeshes,
    interiorActiveProps: b.interiorActiveProps,
    surfaceDetail: terrain.surfaceDetail,
    lensFlare: b.lensFlare,
    dustParticles: Math.round(b.dustParticles * o.particleDensity),
    chunkSegments: terrain.chunkSegments,
    chunkBuildsPerFrame: b.chunkBuildsPerFrame,
    rockInstances: terrain.rockInstances,
    terrainRings: view.terrainRings,
    textureScale: tex.textureScale,
    anisotropy: tex.anisotropy,
    shadowType: o.shadowSoftness,
    post: o.postProcessing,
    aa: o.antialiasing,
    ssao: o.ssao,
    bloomStrength: b.bloomStrength,
    reflections: o.reflections,
    volumetric: o.volumetrics,
    cloudQuality: o.cloudQuality,
    atmosphereQuality: o.atmosphere,
    renderScale: o.resolutionScale,
    fpsCap: o.fpsCap,
    viewScale: view.viewScale,
  };
}

/** The resolved options a profile was built from (for the settings panel). */
export function effectiveOptions(id: ProfileId, overrides: Partial<GraphicsOptions> = {}, mobile = false): GraphicsOptions {
  const preset = mobile && !MOBILE_PRESETS.includes(id) ? 'high' : id;
  return limitOptions({ ...presetOptions(preset, mobile), ...overrides }, mobile);
}

/** Desktop presets with their default options (LOW–HIGH equal the Phase 3 profiles). */
export const PROFILES: Record<ProfileId, GraphicsProfile> = {
  low: buildProfile('low', {}, true),
  medium: buildProfile('medium', {}, true),
  high: buildProfile('high', {}, true),
  ultra: buildProfile('ultra'),
  cinematic: buildProfile('cinematic'),
};

export interface DeviceInfo {
  isIOS: boolean;
  isMobile: boolean;
  hardwareConcurrency: number;
  /** navigator.deviceMemory (GB) when exposed (Chromium only). */
  deviceMemory?: number;
  maxTextureSize: number;
  /** Unmasked GL renderer string when available. */
  gpu: string;
}

/**
 * Starting preset. ULTRA and CINEMATIC are never chosen automatically; a strong desktop
 * GPU (e.g. an RTX 4050 Laptop) starts on HIGH, the stated 60 FPS target.
 */
export function detectProfile(d: DeviceInfo): ProfileId {
  const gpu = d.gpu.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'low';
  if (d.maxTextureSize < 8192) return 'low';
  if (d.isIOS) {
    // iOS hides the exact GPU ("Apple GPU"). Medium + adaptive resolution is a safe default.
    return d.hardwareConcurrency >= 4 ? 'medium' : 'low';
  }
  if (d.isMobile) {
    if ((d.deviceMemory ?? 4) <= 3 || d.hardwareConcurrency <= 4) return 'low';
    return 'medium';
  }
  if (/nvidia|geforce|rtx|radeon|amd|apple m\d|apple gpu/.test(gpu)) return 'high';
  if (/intel/.test(gpu)) return /arc/.test(gpu) ? 'high' : 'medium';
  return d.hardwareConcurrency >= 8 ? 'high' : 'medium';
}

/**
 * Lowers the render resolution when frames are slow and raises it again when there is
 * headroom. Call `update()` once per rendered frame with the real frame time.
 */
export class AdaptiveResolution {
  scale = 1;
  private acc = 0;
  private frames = 0;
  private goodWindows = 0;

  constructor(
    readonly minScale = 0.55,
    readonly maxScale = 1,
    /** Frame time above which resolution drops (s). */
    public slowFrame = 1 / 50,
    /** Frame time below which resolution may rise (s). */
    public fastFrame = 1 / 58,
    readonly window = 0.75,
  ) {}

  /** Returns true when the scale changed. */
  update(frameDt: number): boolean {
    return this.feed(frameDt) !== null;
  }

  /**
   * Like `update`, but reports the window verdict: 'slow' / 'fast' / 'ok' when a window
   * closed (scale may have changed), null otherwise.
   */
  feed(frameDt: number): 'slow' | 'fast' | 'ok' | null {
    this.acc += Math.min(frameDt, 0.25);
    this.frames++;
    if (this.acc < this.window) return null;
    const avg = this.acc / this.frames;
    this.acc = 0;
    this.frames = 0;
    if (avg > this.slowFrame) {
      this.goodWindows = 0;
      this.scale = Math.max(this.minScale, +(this.scale - 0.1).toFixed(3));
      return 'slow';
    }
    if (avg < this.fastFrame) {
      this.goodWindows++;
      if (this.goodWindows >= 4) {
        this.goodWindows = 0;
        this.scale = Math.min(this.maxScale, +(this.scale + 0.05).toFixed(3));
      }
      return 'fast';
    }
    this.goodWindows = 0;
    return 'ok';
  }

  reset(): void {
    this.scale = this.maxScale;
    this.acc = 0;
    this.frames = 0;
    this.goodWindows = 0;
  }
}

export interface AutoQualityChange {
  scaleChanged: boolean;
  /** −1 (one preset lower), +1 (one step back up), or 0. */
  presetStep: number;
}

/**
 * Automatic quality: first the resolution scale moves (fast, small steps); only when the
 * scale is pinned at its limit for a sustained time does the preset change, one step at
 * a time, never above the player's chosen preset. Hysteresis: separate slow/fast
 * thresholds, several consecutive windows, and a cooldown after every preset change.
 */
export class AutoQuality {
  readonly res = new AdaptiveResolution();
  /** How many presets below the chosen one we currently run (0 = as chosen). */
  presetDrop = 0;
  private slowAtMin = 0;
  private fastAtMax = 0;
  private cooldown = 0;

  constructor(
    /** Lowest index in PRESET_ORDER the controller may drop to. */
    public maxDrop = 2,
    readonly downWindows = 4,
    readonly upWindows = 24,
    readonly cooldownSeconds = 12,
  ) {}

  /** Frame-time target from the FPS cap (0 = 60 FPS target). */
  setTarget(fpsCap: number): void {
    const fps = fpsCap > 0 ? Math.min(fpsCap, 60) : 60;
    this.res.slowFrame = 1 / (fps * 0.83);
    this.res.fastFrame = 1 / (fps * 0.97);
  }

  get scale(): number {
    return this.res.scale;
  }

  update(frameDt: number, allowPresetChange: boolean): AutoQualityChange {
    const before = this.res.scale;
    this.cooldown = Math.max(0, this.cooldown - Math.min(frameDt, 0.25));
    const v = this.res.feed(frameDt);
    const out: AutoQualityChange = { scaleChanged: this.res.scale !== before, presetStep: 0 };
    if (v === null) return out;
    const atMin = this.res.scale <= this.res.minScale;
    const atMax = this.res.scale >= this.res.maxScale;
    this.slowAtMin = v === 'slow' && atMin ? this.slowAtMin + 1 : 0;
    this.fastAtMax = v === 'fast' && atMax ? this.fastAtMax + 1 : v === 'fast' ? this.fastAtMax : 0;
    if (!allowPresetChange || this.cooldown > 0) return out;
    if (this.slowAtMin >= this.downWindows && this.presetDrop < this.maxDrop) {
      this.presetDrop++;
      this.afterPresetChange(0.85);
      out.presetStep = -1;
      out.scaleChanged = true;
    } else if (this.fastAtMax >= this.upWindows && this.presetDrop > 0) {
      this.presetDrop--;
      this.afterPresetChange(0.85);
      out.presetStep = 1;
      out.scaleChanged = true;
    }
    return out;
  }

  private afterPresetChange(scale: number): void {
    this.slowAtMin = 0;
    this.fastAtMax = 0;
    this.cooldown = this.cooldownSeconds;
    this.res.reset();
    this.res.scale = scale;
  }

  reset(): void {
    this.res.reset();
    this.presetDrop = 0;
    this.slowAtMin = 0;
    this.fastAtMax = 0;
    this.cooldown = 0;
  }
}

/** The preset actually in use after the automatic drop. */
export function droppedPreset(chosen: ProfileId, drop: number): ProfileId {
  const i = PRESET_ORDER.indexOf(chosen);
  return PRESET_ORDER[Math.max(0, i - drop)]!;
}
