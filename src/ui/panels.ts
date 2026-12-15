import { LANGUAGES, t, type Language, type TranslationKey } from '../i18n/i18n';
import {
  effectiveOptions,
  MOBILE_PRESETS,
  PRESET_ORDER,
  type AntiAliasing,
  type GraphicsOptions,
  type ProfileId,
  type ShadowType,
} from '../render/profiles';
import type { GraphicsChoice, HudLayoutChoice, Palette, Settings, SettingsStore, SubtitleSize, TouchChoice } from '../save/settings';
import { button, el } from './dom';
import { tip } from './tooltip';

function choiceRow<T extends string | number>(
  label: string,
  options: { id: T; label: string }[],
  current: T,
  onPick: (id: T) => void,
): HTMLElement {
  const btns = options.map((o) => {
    const b = button(o.label, () => {
      btns.forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      onPick(o.id);
    });
    if (o.id === current) b.classList.add('selected');
    return b;
  });
  return el('div', { class: 'row' }, [el('span', { text: label }), el('div', { class: 'choices' }, btns)]);
}

function toggleRow(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  return choiceRow(
    label,
    [
      { id: 'on', label: t('common.on') },
      { id: 'off', label: t('common.off') },
    ],
    value ? 'on' : 'off',
    (id) => onChange(id === 'on'),
  );
}

function sliderRow(label: string, value: number, onInput: (v: number) => void, min = 0, max = 1, step = 0.05): HTMLElement {
  const input = el('input', {
    attrs: { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label },
  }) as HTMLInputElement;
  const out = el('span', { class: 'num slider-value', text: `${Math.round(value * 100)}%` });
  input.addEventListener('input', () => {
    out.textContent = `${Math.round(Number(input.value) * 100)}%`;
    onInput(Number(input.value));
  });
  return el('div', { class: 'row' }, [el('span', { text: label }), el('div', { class: 'slider' }, [input, out])]);
}

function section(title: string, children: (HTMLElement | null)[]): HTMLElement {
  return el('div', { class: 'section' }, [el('h3', { text: title }), ...children]);
}

export interface SettingsPanelDeps {
  settings: SettingsStore;
  speechAvailable: boolean;
  onLanguage(lang: Language): void;
  onExport(): void;
  onImport(file: File): void;
  onDeleteSave(): void;
  onControls(): void;
  hasSave: boolean;
  onClose(): void;
}

export function buildSettingsPanel(d: SettingsPanelDeps): HTMLElement {
  const s: Settings = d.settings.get();
  const fileInput = el('input', {
    attrs: { type: 'file', accept: 'application/json,.json' },
    class: 'hidden',
  }) as HTMLInputElement;
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) d.onImport(f);
    fileInput.value = '';
  });

  const exportBtn = button(t('settings.export'), d.onExport);
  const deleteBtn = button(t('settings.deleteSave'), d.onDeleteSave, 'danger');
  exportBtn.disabled = deleteBtn.disabled = !d.hasSave;
  tip(exportBtn, t('settings.exportTip'));

  return el('div', { class: 'overlay' }, [
    el('div', { class: 'panel wide' }, [
      el('h2', { text: t('settings.title') }),
      section(t('settings.general'), [
        choiceRow(
          t('settings.language'),
          LANGUAGES.map((l) => ({ id: l.id, label: l.label })),
          s.language,
          (id) => d.onLanguage(id),
        ),
        choiceRow<HudLayoutChoice>(
          t('settings.hudLayout'),
          [
            { id: 'auto', label: t('settings.touchAuto') },
            { id: 'mobile', label: t('settings.hudMobile') },
            { id: 'desktop', label: t('settings.hudDesktop') },
          ],
          s.hudLayout,
          (id) => d.settings.update({ hudLayout: id }),
        ),
        choiceRow<TouchChoice>(
          t('settings.touchControls'),
          [
            { id: 'auto', label: t('settings.touchAuto') },
            { id: 'on', label: t('common.on') },
            { id: 'off', label: t('common.off') },
          ],
          s.touchControls,
          (id) => d.settings.update({ touchControls: id }),
        ),
        toggleRow(t('settings.pauseOnBlur'), s.pauseOnBlur, (v) => d.settings.update({ pauseOnBlur: v })),
        el('div', { class: 'row' }, [
          el('span', { text: t('settings.controls') }),
          el('div', { class: 'choices' }, [button(t('settings.controlsOpen'), d.onControls)]),
        ]),
      ]),
      section(t('settings.audio'), [
        sliderRow(t('settings.volume'), s.volume, (v) => d.settings.update({ volume: v })),
        sliderRow(t('settings.sfxVolume'), s.sfxVolume, (v) => d.settings.update({ sfxVolume: v })),
        sliderRow(t('settings.musicVolume'), s.musicVolume, (v) => d.settings.update({ musicVolume: v })),
        sliderRow(t('settings.voiceVolume'), s.voiceVolume, (v) => d.settings.update({ voiceVolume: v })),
        toggleRow(t('settings.voice'), s.voice, (v) => d.settings.update({ voice: v })),
        d.speechAvailable ? null : el('div', { class: 'note', text: t('settings.voiceUnavailable') }),
      ]),
      section(t('settings.accessibility'), [
        toggleRow(t('settings.subtitles'), s.subtitles, (v) => d.settings.update({ subtitles: v })),
        choiceRow<SubtitleSize>(
          t('settings.subtitleSize'),
          [
            { id: 's', label: t('settings.sizeS') },
            { id: 'm', label: t('settings.sizeM') },
            { id: 'l', label: t('settings.sizeL') },
            { id: 'xl', label: t('settings.sizeXL') },
          ],
          s.subtitleSize,
          (id) => d.settings.update({ subtitleSize: id }),
        ),
        choiceRow<Palette>(
          t('settings.palette'),
          [
            { id: 'default', label: t('settings.paletteDefault') },
            { id: 'colorblind', label: t('settings.paletteCb') },
          ],
          s.palette,
          (id) => d.settings.update({ palette: id }),
        ),
        toggleRow(t('settings.reducedMotion'), s.reducedMotion, (v) => d.settings.update({ reducedMotion: v })),
        el('div', { class: 'note', text: t('settings.accessNote') }),
      ]),
      section(t('settings.save'), [
        el('div', { class: 'row' }, [
          el('span', { text: t('settings.saveTransfer') }),
          el('div', { class: 'choices' }, [exportBtn, button(t('settings.import'), () => fileInput.click()), deleteBtn, fileInput]),
        ]),
        el('div', { class: 'note', text: t('settings.transferNote') }),
      ]),
      el('div', { class: 'actions' }, [button(t('common.back'), d.onClose, 'primary')]),
    ]),
  ]);
}

export interface GraphicsPanelDeps {
  settings: SettingsStore;
  detected: ProfileId;
  mobile: boolean;
  webgpu: boolean;
  /** Preset actually running (after an automatic drop), for the status line. */
  running(): { preset: ProfileId; scale: number };
  onClose(): void;
}

const presetKey = (id: ProfileId): TranslationKey => `graphics.${id}` as TranslationKey;

/**
 * Graphics menu: preset (five on PC, LOW–HIGH on phones/tablets), every individual option
 * (changing one turns the preset into a custom set), automatic quality, the performance
 * overlay and honest notes about what a browser cannot do (vsync, TAA).
 */
export function buildGraphicsPanel(d: GraphicsPanelDeps): HTMLElement {
  const body = el('div');
  const panel = el('div', { class: 'panel wide graphics-panel' }, [el('h2', { text: t('graphics.title') }), body]);
  const root = el('div', { class: 'overlay' }, [panel]);
  const render = () => {
    const s = d.settings.get();
    const chosen: ProfileId = s.graphics === 'auto' ? d.detected : s.graphics;
    const o = effectiveOptions(chosen, s.graphicsOptions, d.mobile);
    const presets = d.mobile ? MOBILE_PRESETS : PRESET_ORDER;
    const custom = Object.keys(s.graphicsOptions).length > 0;
    const set = (patch: Partial<GraphicsOptions>) => {
      d.settings.update({ graphicsOptions: { ...d.settings.get().graphicsOptions, ...patch } });
      render();
    };
    const opt = <T extends string | number>(label: string, tipText: string, values: { id: T; label: string }[], cur: T, pick: (v: T) => void) =>
      tip(choiceRow(label, values, cur, pick), tipText);
    const bool = (label: string, tipText: string, cur: boolean, pick: (v: boolean) => void, disabled = false) => {
      const r = tip(toggleRow(label, cur, pick), tipText);
      if (disabled) r.querySelectorAll('button').forEach((b) => (b.disabled = true));
      return r;
    };
    const lvl = (n: number) => [t('graphics.lvlLow'), t('graphics.lvlMedium'), t('graphics.lvlHigh'), t('graphics.lvlUltra')].slice(0, n);
    const levels = (n: number, max: number) => lvl(n).map((label, i) => ({ id: i, label })).filter((x) => x.id <= max);
    const run = d.running();
    body.replaceChildren(
      choiceRow<GraphicsChoice>(
        t('graphics.profile'),
        [
          { id: 'auto', label: t('graphics.auto', { detected: t(presetKey(d.detected)) }) },
          ...presets.map((id) => ({ id: id as GraphicsChoice, label: t(presetKey(id)) })),
        ],
        s.graphics,
        (id) => {
          d.settings.update({ graphics: id, graphicsOptions: {} });
          render();
        },
      ),
      el('div', { class: 'note' }, [
        t('graphics.running', { preset: t(presetKey(run.preset)), scale: run.scale.toFixed(2) }),
        custom ? ` · ${t('graphics.custom')}` : '',
        d.mobile ? ` · ${t('graphics.mobileLimit')}` : '',
      ]),
      section(t('graphics.auto.title'), [
        bool(t('graphics.adaptive'), t('graphics.tip.adaptive'), s.adaptiveResolution, (v) => d.settings.update({ adaptiveResolution: v })),
        bool(t('graphics.autoPreset'), t('graphics.tip.autoPreset'), s.autoPreset, (v) => d.settings.update({ autoPreset: v })),
        bool(t('graphics.showFps'), t('graphics.tip.perf'), s.showFps, (v) => d.settings.update({ showFps: v })),
      ]),
      section(t('graphics.section.quality'), [
        opt(t('graphics.texture'), t('graphics.tip.texture'), levels(4, d.mobile ? 2 : 3), o.textureQuality, (v) => set({ textureQuality: v })),
        opt(
          t('graphics.shadows'),
          t('graphics.tip.shadows'),
          [
            { id: 0, label: t('common.off') },
            { id: 1024, label: '1024' },
            { id: 2048, label: '2048' },
            ...(d.mobile ? [] : [{ id: 4096, label: '4096' }]),
          ],
          o.shadowResolution,
          (v) => set({ shadowResolution: v }),
        ),
        opt<ShadowType>(
          t('graphics.shadowSoft'),
          t('graphics.tip.shadowSoft'),
          [
            { id: 'pcf', label: t('graphics.shadowHard') },
            { id: 'pcfsoft', label: t('graphics.shadowSoftPcf') },
            { id: 'vsm', label: t('graphics.shadowVsm') },
          ],
          o.shadowSoftness,
          (v) => set({ shadowSoftness: v }),
        ),
        opt<AntiAliasing>(
          t('graphics.aa'),
          t('graphics.tip.aa'),
          [
            { id: 'off', label: t('common.off') },
            { id: 'msaa', label: 'MSAA 4×' },
            { id: 'fxaa', label: 'FXAA' },
            ...(d.mobile ? [] : [{ id: 'smaa' as AntiAliasing, label: 'SMAA' }]),
          ],
          o.antialiasing,
          (v) => set({ antialiasing: v }),
        ),
        bool(t('graphics.post'), t('graphics.tip.post'), o.postProcessing, (v) => set({ postProcessing: v })),
        bool(t('graphics.ssao'), t('graphics.tip.ssao'), o.ssao, (v) => set({ ssao: v, postProcessing: v ? true : o.postProcessing }), d.mobile),
        bool(t('graphics.reflections'), t('graphics.tip.reflections'), o.reflections, (v) => set({ reflections: v })),
        bool(t('graphics.volumetrics'), t('graphics.tip.volumetrics'), o.volumetrics, (v) => set({ volumetrics: v }), d.mobile),
        opt(
          t('graphics.clouds'),
          t('graphics.tip.clouds'),
          [
            { id: 0, label: t('common.off') },
            { id: 1, label: t('graphics.lvlMedium') },
            { id: 2, label: t('graphics.lvlHigh') },
          ],
          o.cloudQuality,
          (v) => set({ cloudQuality: v }),
        ),
        opt(
          t('graphics.atmosphere'),
          t('graphics.tip.atmosphere'),
          [
            { id: 1, label: t('graphics.lvlMedium') },
            { id: 2, label: t('graphics.lvlHigh') },
          ],
          o.atmosphere,
          (v) => set({ atmosphere: v }),
        ),
      ]),
      section(t('graphics.section.detail'), [
        opt(
          t('graphics.particles'),
          t('graphics.tip.particles'),
          [0.5, 0.75, 1, 1.25, 1.5].filter((x) => !d.mobile || x <= 1).map((x) => ({ id: x, label: `${Math.round(x * 100)}%` })),
          o.particleDensity,
          (v) => set({ particleDensity: v }),
        ),
        opt(t('graphics.terrain'), t('graphics.tip.terrain'), levels(4, d.mobile ? 2 : 3), o.terrainDetail, (v) => set({ terrainDetail: v })),
        opt(t('graphics.satellites'), t('graphics.tip.satellites'), levels(4, d.mobile ? 2 : 3), o.satelliteDetail, (v) => set({ satelliteDetail: v })),
        opt(
          t('graphics.viewDistance'),
          t('graphics.tip.viewDistance'),
          [
            { id: 0, label: t('graphics.viewNear') },
            { id: 1, label: t('graphics.viewNormal') },
            ...(d.mobile ? [] : [{ id: 2, label: t('graphics.viewFar') }]),
          ],
          o.viewDistance,
          (v) => set({ viewDistance: v }),
        ),
      ]),
      section(t('graphics.section.display'), [
        opt(
          t('graphics.resScale'),
          t('graphics.tip.resScale'),
          [0.5, 0.75, 1, 1.25, 1.5, 2].filter((x) => !d.mobile || x <= 1).map((x) => ({ id: x, label: `${Math.round(x * 100)}%` })),
          o.resolutionScale,
          (v) => set({ resolutionScale: v }),
        ),
        opt(
          t('graphics.fpsCap'),
          t('graphics.tip.fpsCap'),
          [0, 30, 60, 90, 120, 144].map((x) => ({ id: x, label: x === 0 ? t('graphics.fpsUnlimited') : String(x) })),
          o.fpsCap,
          (v) => set({ fpsCap: v }),
        ),
        el('div', { class: 'row' }, [el('span', { text: t('graphics.vsync') }), el('span', { class: 'note', text: t('graphics.vsyncNote') })]),
        el('div', { class: 'note', text: t('graphics.taaNote') }),
        el('div', { class: 'note', text: d.webgpu ? t('graphics.webgpuYes') : t('graphics.webgpuNo') }),
      ]),
      el('div', { class: 'actions' }, [
        button(t('graphics.resetPreset'), () => {
          d.settings.update({ graphicsOptions: {} });
          render();
        }),
        button(t('common.back'), d.onClose, 'primary'),
      ]),
    );
  };
  render();
  return root;
}

export interface PauseDeps {
  onResume(): void;
  onSave(): void;
  onSettings(): void;
  onGraphics(): void;
  onMainMenu(): void;
}

export function buildPauseMenu(d: PauseDeps): HTMLElement {
  return el('div', { class: 'overlay' }, [
    el('div', { class: 'panel center' }, [
      el('h2', { text: t('pause.title') }),
      el('div', { class: 'actions' }, [
        button(t('pause.resume'), d.onResume, 'primary'),
        button(t('pause.save'), d.onSave),
        button(t('menu.settings'), d.onSettings),
        button(t('menu.graphics'), d.onGraphics),
        button(t('pause.mainMenu'), d.onMainMenu),
      ]),
    ]),
  ]);
}

export function buildResultOverlay(speed: number, onRetry: () => void, onMenu: () => void): HTMLElement {
  return el('div', { class: 'overlay' }, [
    el('div', { class: 'panel center' }, [
      el('h2', { class: 'crit', text: t('result.destroyed') }),
      el('p', { text: t('result.destroyedBody', { speed: Math.round(speed) }) }),
      el('div', { class: 'actions' }, [button(t('result.retry'), onRetry, 'primary'), button(t('pause.mainMenu'), onMenu)]),
    ]),
  ]);
}
