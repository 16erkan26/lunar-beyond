import type { Language } from '../i18n/i18n';
import type { GraphicsOptions, ProfileId } from '../render/profiles';
import type { KeyValueStorage } from './storage';

export type GraphicsChoice = 'auto' | ProfileId;
export type TouchChoice = 'auto' | 'on' | 'off';
export type HudLayoutChoice = 'auto' | 'mobile' | 'desktop';
export type SubtitleSize = 's' | 'm' | 'l' | 'xl';
export type Palette = 'default' | 'colorblind';

/**
 * Player preferences (separate from the save game; never exported with it).
 * v1 (Phases 1–3) → v2 (Phase 4): audio buses, graphics options, accessibility, layout.
 */
export interface Settings {
  version: 2;
  language: Language;
  voice: boolean;
  subtitles: boolean;
  /** Master volume. */
  volume: number;
  sfxVolume: number;
  musicVolume: number;
  /** Copilot speech volume. */
  voiceVolume: number;
  graphics: GraphicsChoice;
  /** Per-option overrides on top of the preset. */
  graphicsOptions: Partial<GraphicsOptions>;
  /** Automatic quality: adaptive resolution (and preset steps on desktop). */
  adaptiveResolution: boolean;
  /** Allow the automatic quality controller to lower / restore the preset. */
  autoPreset: boolean;
  /** Performance overlay (FPS, frame time, draw calls, triangles, memory). */
  showFps: boolean;
  touchControls: TouchChoice;
  hudLayout: HudLayoutChoice;
  subtitleSize: SubtitleSize;
  palette: Palette;
  /** No camera shake, gentler camera motion. */
  reducedMotion: boolean;
  /** Pause when the window loses focus. */
  pauseOnBlur: boolean;
  /** Tutorial cards already shown. */
  tutorials: TutorialId[];
}

export type TutorialId = 'flight' | 'interior' | 'float' | 'landing' | 'eva' | 'build';
const TUTORIAL_IDS: TutorialId[] = ['flight', 'interior', 'float', 'landing', 'eva', 'build'];
const GRAPHICS_CHOICES: GraphicsChoice[] = ['auto', 'low', 'medium', 'high', 'ultra', 'cinematic'];

export const SETTINGS_KEY = 'lunar-beyond.settings';

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  version: 2,
  language: 'tr',
  voice: true,
  subtitles: true,
  volume: 0.8,
  sfxVolume: 1,
  musicVolume: 0.7,
  voiceVolume: 1,
  graphics: 'auto',
  graphicsOptions: {},
  adaptiveResolution: true,
  autoPreset: true,
  showFps: false,
  touchControls: 'auto',
  hudLayout: 'auto',
  subtitleSize: 'm',
  palette: 'default',
  reducedMotion: false,
  pauseOnBlur: true,
  tutorials: [],
}) as Settings;

const unit = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;

/** Only known option keys with sane primitive values survive. */
function parseGraphicsOptions(v: unknown): Partial<GraphicsOptions> {
  if (!v || typeof v !== 'object') return {};
  const src = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const nums = ['textureQuality', 'shadowResolution', 'cloudQuality', 'atmosphere', 'particleDensity', 'terrainDetail', 'satelliteDetail', 'viewDistance', 'resolutionScale', 'fpsCap'];
  const bools = ['ssao', 'reflections', 'volumetrics', 'postProcessing'];
  for (const k of nums) if (typeof src[k] === 'number' && Number.isFinite(src[k])) out[k] = src[k];
  for (const k of bools) if (typeof src[k] === 'boolean') out[k] = src[k];
  if (['pcf', 'pcfsoft', 'vsm'].includes(src.shadowSoftness as string)) out.shadowSoftness = src.shadowSoftness;
  if (['off', 'fxaa', 'smaa', 'msaa'].includes(src.antialiasing as string)) out.antialiasing = src.antialiasing;
  return out as Partial<GraphicsOptions>;
}

export class SettingsStore {
  private value: Settings;
  private listeners = new Set<(s: Settings) => void>();

  constructor(private readonly storage: KeyValueStorage) {
    this.value = SettingsStore.parse(storage.getItem(SETTINGS_KEY));
  }

  get(): Settings {
    return this.value;
  }

  update(patch: Partial<Omit<Settings, 'version'>>): Settings {
    this.value = { ...this.value, ...patch };
    try {
      this.storage.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      /* storage unavailable: keep the in-memory value */
    }
    this.listeners.forEach((l) => l(this.value));
    return this.value;
  }

  onChange(l: (s: Settings) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Lenient: unknown/invalid fields fall back to defaults; v1 files migrate to v2. */
  static parse(raw: string | null): Settings {
    const s: Settings = { ...DEFAULT_SETTINGS, graphicsOptions: {}, tutorials: [], reducedMotion: prefersReducedMotion() };
    if (!raw) return s;
    let d: Record<string, unknown>;
    try {
      d = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return s;
    }
    if (!d || typeof d !== 'object') return s;
    if (d.language === 'tr' || d.language === 'en') s.language = d.language;
    if (typeof d.voice === 'boolean') s.voice = d.voice;
    if (typeof d.subtitles === 'boolean') s.subtitles = d.subtitles;
    if (unit(d.volume)) s.volume = d.volume;
    if (unit(d.sfxVolume)) s.sfxVolume = d.sfxVolume;
    if (unit(d.musicVolume)) s.musicVolume = d.musicVolume;
    if (unit(d.voiceVolume)) s.voiceVolume = d.voiceVolume;
    if (GRAPHICS_CHOICES.includes(d.graphics as GraphicsChoice)) s.graphics = d.graphics as GraphicsChoice;
    s.graphicsOptions = parseGraphicsOptions(d.graphicsOptions);
    if (typeof d.adaptiveResolution === 'boolean') s.adaptiveResolution = d.adaptiveResolution;
    if (typeof d.autoPreset === 'boolean') s.autoPreset = d.autoPreset;
    if (typeof d.showFps === 'boolean') s.showFps = d.showFps;
    if (['auto', 'on', 'off'].includes(d.touchControls as string)) s.touchControls = d.touchControls as TouchChoice;
    if (['auto', 'mobile', 'desktop'].includes(d.hudLayout as string)) s.hudLayout = d.hudLayout as HudLayoutChoice;
    if (['s', 'm', 'l', 'xl'].includes(d.subtitleSize as string)) s.subtitleSize = d.subtitleSize as SubtitleSize;
    if (d.palette === 'default' || d.palette === 'colorblind') s.palette = d.palette;
    if (typeof d.reducedMotion === 'boolean') s.reducedMotion = d.reducedMotion;
    if (typeof d.pauseOnBlur === 'boolean') s.pauseOnBlur = d.pauseOnBlur;
    s.tutorials = Array.isArray(d.tutorials) ? TUTORIAL_IDS.filter((id) => (d.tutorials as unknown[]).includes(id)) : [];
    return s;
  }
}
