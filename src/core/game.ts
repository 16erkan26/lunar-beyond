import * as THREE from 'three';
import { GameAudio } from '../audio/gameAudio';
import { SpeechService } from '../audio/speech';
import { formatNumber, languageInfo, setLanguage, t, type TranslationKey } from '../i18n/i18n';
import { CONTROLS_KEY, Controls, parseControls } from '../input/controls';
import { detectPlatform, isTouchDevice, isUltrawide, resolutionClass, type PlatformInfo } from '../input/device';
import { DeviceTracker } from '../input/deviceTracker';
import { EngineRumble, GamepadSource } from '../input/gamepad';
import { InputManager, type ActiveDevice } from '../input/inputManager';
import { KeyboardSource } from '../input/keyboard';
import { MouseSource } from '../input/mouse';
import { PointerLook } from '../input/pointerLook';
import { InteriorSim, type InteriorEvent } from '../interior/interiorSim';
import type { SurfaceSim } from '../surface/surfaceSim';
import type { V3 } from '../interior/layout';
import { Copilot, type CopilotLine } from '../mission/copilot';
import type { SimEvent } from '../mission/events';
import { MissionAutopilot, type MissionAutoStep } from '../mission/missionAutopilot';
import { Simulation } from '../mission/simulation';
import { EARTH_RADIUS } from '../physics/constants';
import { moonPosition, moonVelocity } from '../physics/moonEphemeris';
import { PerfOverlay } from '../render/perfMonitor';
import { PostPipeline } from '../render/postProcessing';
import { renderPrefs } from '../render/renderPrefs';
import {
  applyProfileToRenderer,
  createReflectionEnvironment,
  createRenderer,
  probeDevice,
  webgpuAvailable,
} from '../render/rendererFactory';
import { AutoQuality, buildProfile, detectProfile, droppedPreset, type GraphicsProfile, type ProfileId } from '../render/profiles';
import { InteriorScene } from '../render/interior/interiorScene';
import { FlightScene } from '../render/scenes/flightScene';
import { MenuScene } from '../render/scenes/menuScene';
import { QUICK_SAVE_KEY, SaveSystem } from '../save/saveSystem';
import { SettingsStore, type Settings, type TutorialId } from '../save/settings';
import { defaultStorage } from '../save/storage';
import { ControlsMenu } from '../ui/controlsMenu';
import { BodyMarkers, type BodyScreen } from '../ui/bodyMarkers';
import { DesktopHud } from '../ui/desktopHud';
import { MiniMap } from '../ui/miniMap';
import { el } from '../ui/dom';
import { showFatalError } from '../ui/errorScreen';
import { Hud } from '../ui/hud';
import { InteriorHud } from '../ui/interiorHud';
import { keyName, loadLayoutMap, refreshHints, setHintSource } from '../ui/keyLabels';
import { NavPanel, tutorialCard } from '../ui/voyageUi';
import { buildMainMenu } from '../ui/menu';
import { confirmDialog, rotateNotice, Toast } from '../ui/overlays';
import { buildGraphicsPanel, buildPauseMenu, buildResultOverlay, buildSettingsPanel } from '../ui/panels';
import { Subtitles } from '../ui/subtitles';
import { Tooltips } from '../ui/tooltip';
import { CONFIG } from './config';
import { EventBus } from './eventBus';
import { evaButton, LunarController } from './lunarController';
import { SimClock } from './simClock';

type Mode = 'menu' | 'flight';
/** Inside the flight: looking at the rocket/cockpit camera, or walking inside the ship. */
type View = 'exterior' | 'interior';

const KM = 1 / 1000;

/** Flight inputs that hand control back from the auto mission to the player. */
/** Player time acceleration levels (fixed steps per real second × level). */
export const WARP_LEVELS = [1, 2, 5, 8, 20, 50] as const;

const TAKEOVER_ACTIONS = new Set<string>(['throttleMax', 'throttleCut', 'stage', 'abort', 'burn', 'cutoff']);

/**
 * Top-level orchestrator: owns the renderer, the main loop, scenes, UI, audio, input and
 * persistence. The simulation is stepped here with a fixed time step; everything else
 * reads from it.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly storage = defaultStorage();
  private readonly settings = new SettingsStore(this.storage);
  private readonly saves = new SaveSystem(this.storage);
  private readonly quickSaves = new SaveSystem(this.storage, QUICK_SAVE_KEY);
  private readonly detected: ProfileId;
  private readonly platform: PlatformInfo;
  /** Phones and tablets: LOW–HIGH presets only, mobile limits on options. */
  private readonly mobile: boolean;
  private profile: GraphicsProfile;
  /** Scene-relevant part of the profile; a change rebuilds the 3D scenes. */
  private sceneSignature = '';
  private readonly autoQuality = new AutoQuality();
  private post: PostPipeline | null = null;
  private envMap: THREE.Texture | null = null;
  private readonly perf: PerfOverlay;
  private readonly audio = new GameAudio();
  private readonly speech = new SpeechService();
  private readonly input = new InputManager();
  private readonly controls: Controls;
  private readonly keyboard: KeyboardSource;
  private readonly mouse: MouseSource;
  private readonly gamepad: GamepadSource;
  private readonly engineRumble: EngineRumble;
  private readonly devices: DeviceTracker;
  readonly tooltips: Tooltips;
  /** Kept so the listeners stay referenced for the page's lifetime. */
  readonly pointerLook: PointerLook;
  private readonly subtitles = new Subtitles();
  private readonly toast = new Toast();
  /** Simulation events are published here; copilot, audio, autosave and UI subscribe. */
  readonly events = new EventBus<SimEvent>();

  private mode: Mode = 'menu';
  private paused = false;
  private menuScene: MenuScene | null = null;
  private flight: FlightScene | null = null;
  private sim: Simulation | null = null;
  private copilot: Copilot | null = null;
  private hud: Hud | null = null;
  private desktopHud: DesktopHud | null = null;
  /** Phone / tablet navigation map and the Moon / Earth screen markers. */
  private miniMap: MiniMap | null = null;
  private markers: BodyMarkers | null = null;
  /** "Otomatik görev": whole-mission autopilot (off until the player engages it). */
  private missionAuto = new MissionAutopilot();
  private lastAutoStep: MissionAutoStep = 'off';
  /** Player time acceleration (WARP_LEVELS); back to 1× for every new flight. */
  private warp = 1;
  private interior: InteriorSim | null = null;
  private interiorScene: InteriorScene | null = null;
  private interiorHud: InteriorHud | null = null;
  private navPanel: NavPanel | null = null;
  /** Phase 3: landing, EVA and base orchestration. */
  private lunar: LunarController | null = null;
  private evaInterior = evaButton(() => this.lunar?.action('interact'));
  private view: View = 'exterior';
  private readonly clock = new SimClock();
  private autosaveTimer = 0;
  private navTimer = 0;
  private readonly farQuat = new THREE.Quaternion();
  private readonly basis = new THREE.Matrix4();
  private readonly vehKm = new THREE.Vector3();

  private readonly screenLayer = el('div');
  private readonly overlayLayer = el('div');
  private last = 0;
  private lastRender = 0;
  private hudTimer = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fpsText = '';
  private lastPitch = 0;
  private interiorMove = { x: 0, y: 0, up: 0 };
  private unlocked = false;
  private resultTimer: number | null = null;
  /** Mouse free look in the flight / lander camera (middle click toggles pointer lock). */
  private freeLook = false;
  private stopped = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly uiRoot: HTMLElement,
  ) {
    const s = this.settings.get();
    setLanguage(s.language);
    const device = probeDevice();
    this.detected = detectProfile(device);
    this.platform = detectPlatform();
    this.mobile = this.platform.formFactor !== 'desktop';
    this.profile = this.resolveProfile(s);
    this.sceneSignature = Game.sceneSignatureOf(this.profile);
    this.applyRenderPrefs(s);
    this.renderer = createRenderer(canvas, this.profile);
    this.renderer.info.autoReset = false;
    this.perf = new PerfOverlay(device.gpu);
    this.perf.onBudgetWarning = (mb, budget) =>
      this.toast.show(t('perf.vramWarn', { mb: Math.round(mb), budget }), 6000);

    // Input: one action abstraction, several devices (game logic never reads a device).
    this.controls = new Controls(parseControls(this.storage.getItem(CONTROLS_KEY)));
    this.devices = new DeviceTracker(this.platform.formFactor === 'desktop' ? 'kbm' : 'touch');
    this.keyboard = new KeyboardSource(this.input, this.controls);
    this.gamepad = new GamepadSource(this.controls);
    this.engineRumble = new EngineRumble(this.gamepad);
    this.input.addSource(this.keyboard);
    this.input.addSource(this.gamepad);
    this.mouse = new MouseSource(canvas, this.input, this.controls, this.keyboard);
    this.input.addSource(this.mouse);
    this.keyboard.onActivity = () => this.devices.report('kbm');
    this.mouse.onActivity = () => this.devices.report('kbm');
    this.gamepad.onActivity = () => this.devices.report('pad');
    this.mouse.wantLock = () => this.wantPointerLock();
    this.mouse.onLockLost = () => this.onPointerLockLost();
    this.pointerLook = new PointerLook(canvas, this.input);
    setHintSource(this.controls, () => this.devices.active);
    this.devices.onChange((d) => this.onDeviceChanged(d));
    this.controls.onChange(() => refreshHints(this.uiRoot));
    void loadLayoutMap().then((ok) => ok && refreshHints(this.uiRoot));

    this.tooltips = new Tooltips(this.uiRoot);
    this.uiRoot.append(this.screenLayer, this.overlayLayer, this.toast.root, this.perf.root, rotateNotice());
    this.applySettings(s);
    this.onDeviceChanged(this.devices.active);
    this.settings.onChange((ns) => this.onSettingsChanged(ns));

    this.events.on((e) => this.handleEvent(e));
    this.installPlatformHandlers();
    this.resize();
    this.showMenu();
  }

  start(): void {
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.stopped) return;
      requestAnimationFrame(loop);
      // Frame-rate cap (browsers always present with vsync; this only skips frames).
      const cap = this.profile.fpsCap;
      if (cap > 0 && now - this.lastRender < 1000 / cap - 1.5) return;
      this.lastRender = now;
      try {
        this.frame(now);
      } catch (err) {
        this.stopped = true;
        this.audio.suspend();
        this.speech.cancel();
        this.mouse.release();
        showFatalError(err, 'frame');
      }
    };
    requestAnimationFrame(loop);
  }

  /** Continue from the autosave right away (used after the error screen's "continue"). */
  resumeFromAutosave(): void {
    if (this.saves.hasSave()) this.continueJourney();
  }

  hasSave(): boolean {
    return this.saves.hasSave();
  }

  // ------------------------------------------------------------------ settings & platform

  private chosenPreset(s: Settings): ProfileId {
    const id = s.graphics === 'auto' ? this.detected : s.graphics;
    // Phones / tablets never run ULTRA or CINEMATIC (also when a PC save of settings is imported).
    return this.mobile && (id === 'ultra' || id === 'cinematic') ? 'high' : id;
  }

  /** Preset (minus any automatic drop) + the player's options, within platform limits. */
  private resolveProfile(s: Settings): GraphicsProfile {
    const chosen = this.chosenPreset(s);
    const drop = s.autoPreset ? this.autoQuality.presetDrop : 0;
    if (drop > 0) {
      // While dropped, only display choices survive; heavy custom options would defeat it.
      const { resolutionScale, fpsCap } = s.graphicsOptions;
      const keep = { ...(resolutionScale !== undefined ? { resolutionScale } : {}), ...(fpsCap !== undefined ? { fpsCap } : {}) };
      return buildProfile(droppedPreset(chosen, drop), keep, this.mobile);
    }
    return buildProfile(chosen, s.graphicsOptions, this.mobile);
  }

  /** Everything except resolution scale and FPS cap is baked into scene objects. */
  private static sceneSignatureOf(p: GraphicsProfile): string {
    const { renderScale: _r, fpsCap: _f, ...rest } = p;
    return JSON.stringify(rest);
  }

  private applyRenderPrefs(s: Settings): void {
    renderPrefs.reducedMotion = s.reducedMotion;
    renderPrefs.textureScale = this.profile.textureScale;
    renderPrefs.anisotropy = this.profile.anisotropy;
  }

  private layoutIsDesktop(s: Settings = this.settings.get()): boolean {
    return s.hudLayout === 'desktop' || (s.hudLayout === 'auto' && this.platform.formFactor === 'desktop');
  }

  private applySettings(s: Settings): void {
    this.audio.setVolume(s.volume);
    this.audio.setBusVolumes(s.sfxVolume, s.musicVolume);
    this.speech.enabled = s.voice;
    this.speech.volume = s.voiceVolume;
    this.subtitles.enabled = s.subtitles;
    const touch = s.touchControls === 'on' || (s.touchControls === 'auto' && isTouchDevice() && this.platform.formFactor !== 'desktop');
    const body = document.body.classList;
    body.toggle('touch', touch);
    body.toggle('desktop', this.layoutIsDesktop(s));
    body.toggle('palette-cb', s.palette === 'colorblind');
    body.toggle('reduced-motion', s.reducedMotion);
    document.body.dataset.subtitle = s.subtitleSize;
    renderPrefs.reducedMotion = s.reducedMotion;
    this.perf.setVisible(s.showFps);
    if (!s.adaptiveResolution) this.autoQuality.res.reset();
    if (!s.autoPreset) this.autoQuality.presetDrop = 0;
  }

  private onSettingsChanged(s: Settings): void {
    const prevLang = languageInfo().id;
    const prevDesktop = document.body.classList.contains('desktop');
    this.applySettings(s);
    this.applyGraphics();
    if (s.language !== prevLang) {
      setLanguage(s.language);
      this.rebuildUiForLanguage();
    } else if (prevDesktop !== this.layoutIsDesktop(s) && this.sim) {
      this.attachScreen();
    }
  }

  /**
   * Re-resolves the graphics profile and applies it: renderer state, post-processing
   * chain, reflections, and — only when scene-level options changed — rebuilds the 3D
   * scenes (camera mode is kept). Resolution scale / FPS cap changes only resize.
   */
  private applyGraphics(): void {
    const next = this.resolveProfile(this.settings.get());
    const sig = Game.sceneSignatureOf(next);
    const rebuild = sig !== this.sceneSignature;
    this.profile = next;
    this.sceneSignature = sig;
    applyProfileToRenderer(this.renderer, next);
    this.autoQuality.setTarget(next.fpsCap);
    if (rebuild) {
      renderPrefs.textureScale = next.textureScale;
      renderPrefs.anisotropy = next.anisotropy;
      if (this.interior) this.interior.activeCap = next.interiorActiveProps;
      this.rebuildScenes();
    }
    this.syncPost();
    this.resize();
  }

  private syncPost(): void {
    const want = this.profile.post;
    if (this.post && (!want || this.post.signature !== PostPipeline.signatureOf(this.profile))) {
      this.post.dispose();
      this.post = null;
    }
    if (want && !this.post) this.post = new PostPipeline(this.renderer, this.profile);
  }

  private rebuildScenes(): void {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (this.menuScene) {
      this.menuScene.dispose();
      this.menuScene = new MenuScene(this.profile, aspect);
    }
    if (this.flight && this.sim) {
      const mode = this.flight.cameraMode;
      this.lunar?.dropScene();
      this.flight.dispose();
      this.flight = new FlightScene(this.sim, this.profile, aspect);
      this.flight.setCameraMode(mode);
    }
    if (this.interiorScene) {
      this.interiorScene.dispose();
      this.interiorScene = new InteriorScene(aspect);
    }
    this.applyEnvironment();
  }

  /** Image-based reflections (procedural PMREM environment) on the near scenes. */
  private applyEnvironment(): void {
    if (this.profile.reflections && !this.envMap) this.envMap = createReflectionEnvironment(this.renderer);
    const env = this.profile.reflections ? this.envMap : null;
    const set = (scene: THREE.Scene | undefined, intensity: number) => {
      if (!scene) return;
      scene.environment = env;
      scene.environmentIntensity = intensity;
    };
    set(this.flight?.near, 0.35);
    set(this.interiorScene?.scene, 0.5);
    set(this.lunar?.view?.scene, 0.25);
    if (!this.profile.reflections && this.envMap) {
      this.envMap.dispose();
      this.envMap = null;
    }
  }

  private onDeviceChanged(d: ActiveDevice): void {
    const body = document.body.classList;
    body.toggle('input-kbm', d === 'kbm');
    body.toggle('input-pad', d === 'pad');
    body.toggle('input-touch', d === 'touch');
    refreshHints(this.uiRoot);
  }

  /** Captured cursor while walking (interior, EVA) or in mouse free look; never in menus. */
  private wantPointerLock(): boolean {
    if (this.mode !== 'flight' || this.paused || this.stopped) return false;
    if (this.devices.active === 'touch') return false;
    if (this.overlayLayer.querySelector('.panel, .overlay')) return false;
    if (this.view === 'interior') return true;
    if (this.lunar?.active && this.lunar.inputContext() === 'eva') return true;
    return this.freeLook;
  }

  private onPointerLockLost(): void {
    this.freeLook = false;
    // Esc while captured (the browser swallows that key press) or the window lost focus.
    if (this.mode === 'flight' && !this.paused) this.openPause();
  }

  private rebuildUiForLanguage(): void {
    this.overlayLayer.replaceChildren();
    if (this.mode === 'menu') {
      this.showMenu();
      this.openSettings();
    } else if (this.sim) {
      this.evaInterior = evaButton(() => this.lunar?.action('interact'));
      this.mountHud();
      if (this.paused) this.openPause();
    }
  }

  private installPlatformHandlers(): void {
    const unlock = () => {
      if (this.unlocked) return;
      this.unlocked = true;
      this.audio.unlock();
      this.speech.unlock();
    };
    // Every gesture (re)unlocks audio; iOS may suspend it after an interruption.
    window.addEventListener('pointerdown', () => {
      unlock();
      this.audio.unlock();
    });
    window.addEventListener('keydown', () => {
      unlock();
      this.audio.unlock();
    });

    // Block iOS Safari pinch-zoom / double-tap zoom / page scrolling while playing.
    const prevent = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', prevent);
    document.addEventListener('gesturechange', prevent);
    document.addEventListener('dblclick', prevent);
    document.addEventListener(
      'touchmove',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target?.closest('.panel')) e.preventDefault();
      },
      { passive: false },
    );
    this.canvas.addEventListener('contextmenu', prevent);

    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.autosave();
        if (this.mode === 'flight' && !this.paused) this.openPause();
        this.audio.suspend();
        this.speech.cancel();
      } else {
        this.audio.resume();
        this.last = performance.now();
      }
    });
    window.addEventListener('pagehide', () => this.autosave());

    // PC: losing focus (alt-tab, another window) pauses the game when enabled.
    window.addEventListener('blur', () => {
      this.keyboard.releaseAll();
      if (this.settings.get().pauseOnBlur && this.mode === 'flight' && !this.paused) this.openPause();
    });
    // The device in use drives the on-screen hints (touch ↔ keyboard/mouse ↔ gamepad).
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch' || e.pointerType === 'pen') this.devices.report('touch');
      },
      true,
    );
    // Middle click toggles mouse free look (pointer lock) in the flight / lander camera.
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 1 || this.input.capture) return;
      e.preventDefault();
      if (this.mode !== 'flight' || this.view === 'interior' || this.lunar?.inputContext() === 'eva') return;
      this.freeLook = !this.freeLook;
      if (!this.freeLook) this.mouse.release();
      else this.toast.show(t('hint.clickToLook'), 2500);
    });
    window.addEventListener('gamepadconnected', (e) => {
      this.devices.gamepads = this.gamepad.connectedCount();
      this.devices.report('pad');
      this.toast.show(t('gamepad.connected', { name: (e as GamepadEvent).gamepad.id.slice(0, 40) }), 3500);
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.devices.gamepads = this.gamepad.connectedCount();
      if (this.devices.gamepads === 0) this.devices.report(this.platform.formFactor === 'desktop' ? 'kbm' : 'touch');
      this.toast.show(t('gamepad.disconnected'), 3500);
      if (this.mode === 'flight' && !this.paused) this.openPause();
    });
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    const adaptive = this.settings.get().adaptiveResolution ? this.autoQuality.scale : 1;
    const pr = Math.min(dpr, this.profile.maxPixelRatio) * this.profile.renderScale * adaptive;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h, pr);
    this.menuScene?.resize(w / h, pr);
    this.flight?.resize(w, h, pr);
    this.interiorScene?.resize(w / Math.max(1, h));
    this.lunar?.resize(w, h, pr);
    // Layout classes: resolution class for text scaling, ultrawide safe area.
    document.body.dataset.res = resolutionClass(w, h, dpr);
    document.body.classList.toggle('ultrawide', isUltrawide(w, h));
  }

  // ------------------------------------------------------------------ menu

  private showMenu(): void {
    this.mode = 'menu';
    this.paused = false;
    this.input.enabled = true;
    this.disposeFlight();
    if (!this.menuScene) {
      this.menuScene = new MenuScene(this.profile, window.innerWidth / window.innerHeight);
      this.resize();
    }
    this.audio.setMenu(true);
    this.screenLayer.replaceChildren(
      buildMainMenu(
        {
          newJourney: () => void this.newJourney(),
          continueJourney: () => this.continueJourney(),
          openSettings: () => this.openSettings(),
          openGraphics: () => this.openGraphics(),
        },
        this.saves.peek(),
      ),
    );
  }

  private openSettings(): void {
    this.audio.click();
    const panel = buildSettingsPanel({
      settings: this.settings,
      speechAvailable: this.speech.supported,
      hasSave: this.saves.hasSave(),
      onLanguage: (lang) => this.settings.update({ language: lang }),
      onExport: () => this.exportSave(),
      onImport: (f) => void this.importSave(f),
      onDeleteSave: () => void this.deleteSave(),
      onControls: () => this.openControls(() => this.openSettings()),
      onClose: () => {
        panel.remove();
        if (this.mode === 'menu') this.showMenu();
        else if (this.paused) this.openPause();
      },
    });
    this.overlayLayer.replaceChildren(panel);
  }

  private openGraphics(): void {
    this.audio.click();
    const panel = buildGraphicsPanel({
      settings: this.settings,
      detected: this.detected,
      mobile: this.mobile,
      webgpu: webgpuAvailable(),
      running: () => ({ preset: this.profile.id, scale: this.autoQuality.scale }),
      onClose: () => {
        panel.remove();
        if (this.mode === 'flight' && this.paused) this.openPause();
      },
    });
    this.overlayLayer.replaceChildren(panel);
  }

  /** Controls menu (bindings, rebinding, mouse / gamepad tuning). */
  private openControls(back: () => void): void {
    this.audio.click();
    const menu: ControlsMenu = new ControlsMenu({
      controls: this.controls,
      input: this.input,
      save: () => {
        try {
          this.storage.setItem(CONTROLS_KEY, this.controls.serialize());
        } catch {
          /* storage unavailable: bindings still apply for this session */
        }
      },
      confirm: (msg) => confirmDialog(this.overlayLayer, msg),
      onClose: () => {
        menu.root.remove();
        back();
      },
    });
    menu.reopen = () => this.openControls(back);
    this.overlayLayer.replaceChildren(menu.root);
  }

  private exportSave(): void {
    const text = this.saves.exportString();
    if (!text) {
      this.toast.show(t('settings.exportNone'));
      return;
    }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { attrs: { href: url, download: `lunar-beyond-save-${stamp}.json` } });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  private async importSave(file: File): Promise<void> {
    const text = await file.text();
    const r = this.saves.importString(text);
    this.toast.show(r.ok ? t('settings.importOk') : t('settings.importFail', { reason: r.error }));
    if (r.ok && this.mode === 'menu') {
      this.overlayLayer.replaceChildren();
      this.showMenu();
    }
  }

  private async deleteSave(): Promise<void> {
    if (!(await confirmDialog(this.overlayLayer, t('settings.confirmDelete')))) return;
    this.saves.clear();
    this.overlayLayer.replaceChildren();
    if (this.mode === 'menu') this.showMenu();
  }

  private async newJourney(): Promise<void> {
    this.audio.click();
    if (this.saves.hasSave() && !(await confirmDialog(this.overlayLayer, t('menu.confirmNew')))) return;
    this.saves.clear();
    this.startFlight(new Simulation(), new Copilot(), null);
    this.autosave();
  }

  private continueJourney(): void {
    this.audio.click();
    const loaded = this.saves.load();
    if (!loaded) {
      this.showMenu();
      return;
    }
    this.startFlight(loaded.sim, loaded.copilot, loaded.interior, loaded.surface);
  }

  // ------------------------------------------------------------------ flight

  private startFlight(sim: Simulation, copilot: Copilot, interior: InteriorSim | null, surface: SurfaceSim | null = null): void {
    this.overlayLayer.replaceChildren();
    this.menuScene?.dispose();
    this.menuScene = null;
    this.disposeFlight();
    this.sim = sim;
    this.copilot = copilot;
    this.interior = interior ?? new InteriorSim();
    this.interior.activeCap = this.profile.interiorActiveProps;
    this.flight = new FlightScene(sim, this.profile, window.innerWidth / window.innerHeight);
    this.lunar = this.createLunar(sim, copilot, surface);
    this.missionAuto = new MissionAutopilot();
    this.lunar.autoMission = () => this.missionAuto.enabled;
    this.lunar.warp = () => this.warp;
    this.warp = 1;
    this.applyEnvironment();
    this.mode = 'flight';
    this.view = 'exterior';
    this.input.context = 'flight';
    this.paused = false;
    this.clock.reset();
    this.autosaveTimer = CONFIG.autosaveInterval;
    this.subtitles.clear();
    this.audio.setMenu(false);
    this.mountHud();
    this.resize();
    if (this.lunar?.active) this.showTutorial('landing');
    else this.showTutorial('flight');
  }

  private createLunar(sim: Simulation, copilot: Copilot, surface: SurfaceSim | null): LunarController {
    const lunar = new LunarController(
      {
        input: this.input,
        audio: this.audio,
        overlayLayer: this.overlayLayer,
        profile: () => this.profile,
        flight: () => this.flight,
        say: (line) => this.say(line),
        toast: (text, ms) => this.toast.show(text, ms),
        openPause: () => this.openPause(),
        autosave: () => this.autosave(),
        showTutorial: (id) => this.showTutorial(id),
        remountHud: () => this.attachScreen(),
        restart: (text) => this.restartFrom(text),
        toMenu: () => {
          this.overlayLayer.replaceChildren();
          this.showMenu();
        },
        fps: () => (this.settings.get().showFps ? this.fpsText : null),
        setInteriorView: (inside) => this.setView(inside ? 'interior' : 'exterior'),
        isInterior: () => this.view === 'interior',
      },
      sim,
      copilot,
      surface,
    );
    lunar.setSaveExporter(() => this.saves.exportString());
    return lunar;
  }

  /** Reloads from a captured save text (retry landing) or from the persistent save. */
  private restartFrom(text: string | null): void {
    this.overlayLayer.replaceChildren();
    if (text) this.saves.importString(text);
    const loaded = this.saves.load();
    if (!loaded) {
      this.showMenu();
      return;
    }
    this.startFlight(loaded.sim, loaded.copilot, loaded.interior, loaded.surface);
  }

  private mountHud(): void {
    if (!this.sim) return;
    this.hud = new Hud(this.input, () => this.openPause(), this.sim.def.stages.length);
    this.desktopHud = new DesktopHud();
    this.miniMap = new MiniMap();
    this.markers = new BodyMarkers((b) => {
      this.flight?.aimCamera(b);
      this.audio.click();
    });
    this.interiorHud = new InteriorHud(this.input, () => this.openPause());
    this.lunar?.resetUi();
    this.attachScreen();
    if (this.navPanel) {
      this.navPanel = null;
      this.toggleNav();
    }
  }

  /** Puts the HUD for the current view on screen (flight, interior, landing or EVA). */
  private attachScreen(): void {
    if (!this.hud || !this.interiorHud) return;
    let root: HTMLElement;
    const extra: HTMLElement[] = [];
    if (this.view === 'interior') {
      root = this.interiorHud.root;
      extra.push(this.evaInterior);
    } else if (this.lunar?.active) {
      root = this.lunar.hudRoot();
    } else {
      root = this.hud.root;
      if (this.lunar) extra.push(this.lunar.orbitButton);
      // PC layout: its own telemetry column and orbit map (not a scaled phone HUD).
      if (this.desktopHud && this.layoutIsDesktop()) extra.push(this.desktopHud.root);
      else if (this.miniMap) extra.push(this.miniMap.root);
      // Moon / Earth markers sit under the HUD (the HUD's buttons stay on top).
      if (this.markers) {
        this.screenLayer.replaceChildren(this.markers.root, root, ...extra, this.subtitles.root);
        return;
      }
    }
    this.screenLayer.replaceChildren(root, ...extra, this.subtitles.root);
  }

  private setView(view: View): void {
    if (!this.sim || !this.interior || view === this.view) return;
    if (view === 'interior' && this.sim.vehicle.destroyed) return;
    if (view === 'interior' && this.lunar?.evaActive) return;
    this.view = view;
    this.input.context = view === 'interior' ? 'interior' : this.lunar?.active ? this.lunar.inputContext() : 'flight';
    this.interiorHud?.release();
    this.input.setTouchPitch(0);
    if (view === 'interior' && !this.interiorScene) {
      this.interiorScene = new InteriorScene(window.innerWidth / Math.max(1, window.innerHeight));
      this.applyEnvironment();
    }
    this.attachScreen();
    if (view === 'interior') {
      this.showTutorial('interior');
      if (this.interior.mode === 'float') this.showTutorial('float');
    }
    this.audio.click();
  }

  private toggleNav(): void {
    if (this.navPanel) {
      this.navPanel.root.remove();
      this.navPanel = null;
      return;
    }
    if (!this.sim) return;
    this.navPanel = new NavPanel(
      () => this.toggleNav(),
      () => this.sim?.command({ type: 'systemsTest' }),
    );
    this.overlayLayer.append(this.navPanel.root);
    this.navTimer = 0;
  }

  /** Shows a context's tutorial card the first time only (remembered in settings). */
  private showTutorial(id: TutorialId): void {
    const seen = this.settings.get().tutorials;
    if (seen.includes(id) || this.mode !== 'flight') return;
    const keys: Record<TutorialId, [TranslationKey, TranslationKey]> = {
      flight: ['tut.flight.title', 'tut.flight.body'],
      interior: ['tut.interior.title', 'tut.interior.body'],
      float: ['tut.float.title', 'tut.float.body'],
      landing: ['tut.landing.title', 'tut.landing.body'],
      eva: ['tut.eva.title', 'tut.eva.body'],
      build: ['tut.build.title', 'tut.build.body'],
    };
    const [title, body] = keys[id];
    this.paused = true;
    const card = tutorialCard(title, body, () => {
      card.remove();
      this.settings.update({ tutorials: [...this.settings.get().tutorials, id] });
      if (!this.overlayLayer.querySelector('.panel:not(.nav-panel)')) this.resume();
    });
    this.overlayLayer.append(card);
  }

  private disposeFlight(): void {
    if (this.resultTimer !== null) clearTimeout(this.resultTimer);
    this.resultTimer = null;
    this.lunar?.dispose();
    this.lunar = null;
    this.flight?.dispose();
    this.flight = null;
    this.interiorScene?.dispose();
    this.interiorScene = null;
    this.interiorHud?.release();
    this.interiorHud = null;
    this.navPanel = null;
    this.interior = null;
    this.sim = null;
    this.copilot = null;
    this.hud = null;
    this.desktopHud = null;
    this.miniMap = null;
    this.markers = null;
    this.missionAuto.disengage();
    this.freeLook = false;
    this.view = 'exterior';
    this.input.context = 'flight';
    this.subtitles.clear();
    this.speech.cancel();
    this.audio.silenceFlight();
  }

  private openPause(): void {
    if (this.mode !== 'flight') return;
    this.paused = true;
    this.navPanel = null;
    this.interiorHud?.release();
    this.speech.cancel();
    this.audio.silenceFlight();
    this.overlayLayer.replaceChildren(
      buildPauseMenu({
        onResume: () => this.resume(),
        onSave: () => {
          this.autosave();
          this.toast.show(t('toast.saved'));
        },
        onSettings: () => this.openSettings(),
        onGraphics: () => this.openGraphics(),
        onMainMenu: () => {
          this.autosave();
          this.overlayLayer.replaceChildren();
          this.showMenu();
        },
      }),
    );
  }

  private resume(): void {
    this.overlayLayer.replaceChildren();
    this.navPanel = null;
    this.paused = false;
    this.last = performance.now();
  }

  private autosave(): void {
    if (this.mode !== 'flight' || !this.sim || !this.copilot) return;
    if (this.sim.phase === 'destroyed' || this.sim.voyage.phase === 'lost') return;
    if (this.lunar?.surface?.failed) return;
    try {
      this.saves.save(this.sim, this.copilot, this.interior, this.lunar?.surface ?? null);
    } catch {
      /* storage full or unavailable: keep playing */
    }
  }

  private say(line: CopilotLine | null): void {
    if (!line) return;
    const text = this.subtitles.push(line);
    if (this.settings.get().voice) this.speech.speak(text, languageInfo().speechLang, line.priority >= 2);
  }

  private handleEvent(e: SimEvent): void {
    const sim = this.sim!;
    this.audio.onEvent(e);
    this.rumbleFor(e);
    this.missionAuto.onEvent(e);
    this.warpForEvent(e);
    this.say(this.copilot!.handle(e));
    if (e.type === 'engine.ignition' && e.onPad && sim.padTwrAt(sim.vehicle.throttle) < 1) {
      this.say(this.copilot!.lowThrottleWarning());
    }
    if ((CONFIG.autosaveEvents as readonly string[]).includes(e.type)) this.autosave();
    if (e.type === 'approach.arrived') this.toast.show(t('toast.phase2Complete'), 8000);
    this.lunar?.onSimEvent(e);
    // A crash on the Moon has its own outcome screen (LunarController).
    if (e.type === 'vehicle.destroyed' && !sim.lander) {
      const speed = e.speed;
      this.resultTimer = window.setTimeout(() => {
        this.resultTimer = null;
        this.overlayLayer.replaceChildren(
          buildResultOverlay(
            speed,
            () => {
              this.saves.clear();
              this.startFlight(new Simulation(), new Copilot(), null);
            },
            () => {
              this.overlayLayer.replaceChildren();
              this.showMenu();
            },
          ),
        );
      }, 2500);
    }
  }

  /** Gamepad vibration for key physical moments (engine rumble is continuous, see frame). */
  private rumbleFor(e: SimEvent): void {
    switch (e.type) {
      case 'clamps.release':
        this.gamepad.rumble(0.8, 0.5, 600);
        break;
      case 'stage.separated':
        this.gamepad.rumble(0.9, 0.6, 350);
        break;
      case 'vehicle.touchdown':
        this.gamepad.rumble(0.6, 0.4, 250);
        break;
      case 'lander.landed':
        this.gamepad.rumble(e.outcome === 'soft' ? 0.5 : 1, e.outcome === 'soft' ? 0.3 : 0.8, e.outcome === 'soft' ? 250 : 600);
        break;
      case 'vehicle.destroyed':
        this.gamepad.rumble(1, 1, 900);
        break;
      default:
        break;
    }
  }

  private handleInteriorEvent(e: InteriorEvent): void {
    const sim = this.sim!;
    this.audio.onInteriorEvent(e);
    switch (e.type) {
      case 'command':
        sim.command(e.cmd);
        break;
      case 'message':
        this.toast.show(t(e.key, e.params), 2500);
        break;
      case 'panel': {
        const s = sim.telemetry().systems;
        if (e.panel === 'coolant') {
          if (s.fault !== 'none') {
            sim.command({ type: 'repairCoolant' });
            this.toast.show(t('panel.coolantSwitch'), 3500);
          } else {
            this.toast.show(t('panel.coolantOk', { temp: formatNumber(s.coolantC, 1) }), 3500);
          }
        } else {
          this.toast.show(
            t('panel.lifeSupport', { o2: formatNumber(s.o2Kg, 1), p: formatNumber(s.pressureKPa, 1), cabin: formatNumber(s.cabinC, 1) }),
            3500,
          );
        }
        break;
      }
      case 'mode':
        if (e.mode === 'float' && this.view === 'interior') {
          this.say(this.copilot!.once('firstFloat', 'copilot.firstFloat'));
          this.showTutorial('float');
        }
        break;
      default:
        break;
    }
  }

  /** Apparent gravity in the interior frame: minus the specific force, in body axes. */
  private interiorGravity(): V3 {
    const veh = this.sim!.vehicle;
    const sf = veh.specificForce;
    const a = veh.attitude;
    // Interior x → body right (cos a, −sin a, 0); y → vehicle axis (sin a, cos a, 0); z → inertial +Z.
    return [-(sf.x * Math.cos(a) - sf.y * Math.sin(a)), -(sf.x * Math.sin(a) + sf.y * Math.cos(a)), -sf.z];
  }

  /** Actions that work in every context and also while paused (quick save / load, F3). */
  private globalAction(a: string): boolean {
    switch (a) {
      case 'togglePerf':
        this.settings.update({ showFps: !this.settings.get().showFps });
        return true;
      case 'quickSave':
        if (this.paused) return true;
        this.quickSave();
        return true;
      case 'quickLoad':
        this.quickLoad();
        return true;
      default:
        return false;
    }
  }

  /** OTO GÖREV button / key: engage or release the whole-mission autopilot. */
  private toggleMissionAuto(): void {
    const sim = this.sim;
    if (!sim) return;
    this.audio.click();
    if (this.missionAuto.enabled) {
      this.missionAuto.disengage();
      this.toast.show(t('mauto.off'), 3000);
      return;
    }
    const p = sim.voyage.phase;
    if (sim.phase === 'destroyed' || sim.vehicle.destroyed || p === 'lost' || p === 'landed' || p === 'descent') {
      this.toast.show(t('mauto.unavailable'), 3000);
      return;
    }
    this.overlayLayer.querySelector('.site-panel')?.remove();
    this.missionAuto.engage(sim);
    this.toast.show(t('mauto.on'), 6500);
  }

  /** HIZ button / "." key: next time acceleration level. */
  private cycleWarp(): void {
    const i = WARP_LEVELS.indexOf(this.warp as (typeof WARP_LEVELS)[number]);
    this.setWarp(WARP_LEVELS[(i + 1) % WARP_LEVELS.length]!);
  }

  private setWarp(w: number): void {
    if (w === this.warp) return;
    this.warp = w;
    this.audio.click();
    this.toast.show(t(w > 1 ? 'warp.toast' : 'warp.normal', { x: w }), 2200);
  }

  /** Moments the player must see at normal speed: time acceleration drops back to 1×. */
  private warpForEvent(e: SimEvent): void {
    if (this.warp === 1) return;
    const manualLanding = e.type === 'ap.handover' || (e.type === 'lander.control' && e.mode === 'manual');
    // An overheating engine needs the pilot's hands: at 50× a warning would be gone in a blink.
    const engineTrouble = e.type === 'engine.failed' || (e.type === 'engine.tempWarning' && !this.missionAuto.enabled);
    if (manualLanding || engineTrouble || e.type === 'lander.landed' || e.type === 'vehicle.destroyed' || e.type === 'lunar.escape') {
      this.setWarp(1);
    }
  }

  /** The player touched a flight control: the auto mission hands over. */
  private missionTakeover(): void {
    if (!this.missionAuto.enabled) return;
    this.missionAuto.disengage();
    this.toast.show(t('mauto.takeover'), 4500);
  }

  private quickSave(): void {
    if (this.mode !== 'flight' || !this.sim || !this.copilot) return;
    if (this.sim.phase === 'destroyed' || this.lunar?.surface?.failed) {
      this.toast.show(t('quick.notNow'));
      return;
    }
    try {
      this.quickSaves.save(this.sim, this.copilot, this.interior, this.lunar?.surface ?? null);
      this.autosave();
      this.toast.show(t('quick.saved'));
    } catch {
      this.toast.show(t('quick.failed'));
    }
  }

  private quickLoad(): void {
    const loaded = this.quickSaves.load();
    if (!loaded) {
      this.toast.show(t('quick.none'));
      return;
    }
    this.startFlight(loaded.sim, loaded.copilot, loaded.interior, loaded.surface);
    this.toast.show(t('quick.loaded'));
  }

  /** Device hints: keyboard stage confirmation window, gamepad hold progress. */
  private showInputHints(): void {
    for (const h of this.input.drainHints()) {
      if (h.kind === 'stageArmed') {
        const code = this.controls.codes(this.input.context, 'stage')[0];
        this.toast.show(t('hint.stageArmed', { key: code ? keyName(code) : '' }), 2000);
      } else if (h.progress < 1) {
        this.toast.show(`${t('hint.stageHold')} ${Math.round(h.progress * 100)}%`, 400);
      }
    }
  }

  private applyInput(dt: number): void {
    const sim = this.sim!;
    const flight = this.flight!;
    const f = this.input.frame();
    this.showInputHints();
    const lunarView = this.lunar?.active === true && this.view === 'exterior';
    for (const a of f.actions) {
      if (a === 'pause') {
        if (this.paused) {
          // Esc closes an open sub-panel first (settings, graphics, controls) back to pause.
          if (this.overlayLayer.querySelector('.panel:not(.center)')) this.openPause();
          else this.resume();
        } else this.openPause();
        continue;
      }
      if (this.globalAction(a)) continue;
      if (this.paused) continue;
      if (a === 'missionAuto') {
        this.toggleMissionAuto();
        continue;
      }
      if (a === 'timeWarp') {
        this.cycleWarp();
        continue;
      }
      if (lunarView && this.lunar!.action(a)) continue;
      if (TAKEOVER_ACTIONS.has(a) && this.view === 'exterior') this.missionTakeover();
      switch (a) {
        case 'throttleMax':
          sim.command({ type: 'setThrottle', value: 1 });
          break;
        case 'throttleCut':
          sim.command({ type: 'setThrottle', value: 0 });
          break;
        case 'stage':
          sim.command({ type: 'stage' });
          break;
        case 'startCountdown':
          sim.command({ type: 'startCountdown' });
          break;
        case 'abort':
          sim.command({ type: 'abort' });
          break;
        case 'guidanceAuto':
          sim.command({ type: 'guidance', mode: 'program' });
          break;
        case 'toggleCamera':
          flight.toggleCamera();
          break;
        case 'lookMoon':
          flight.aimCamera('moon');
          break;
        case 'toggleInterior':
          this.setView(this.view === 'interior' ? 'exterior' : 'interior');
          break;
        case 'nav':
          this.toggleNav();
          break;
        case 'burn':
          sim.command({ type: 'burn' });
          break;
        case 'repairEngine':
          sim.command({ type: 'repairEngine' });
          break;
        case 'cutoff':
          sim.command({ type: 'cutoff' });
          break;
        case 'interact':
          if (this.interior?.seated) this.interior.standUp();
          else this.interior?.interact();
          break;
        case 'drop':
          this.interior?.dropHeld(false);
          break;
        case 'throw':
          this.interior?.dropHeld(true);
          break;
        case 'grab':
          // Left click / F: pick up the item in view, or put down the one in hand.
          if (this.interior?.held) this.interior.dropHeld(false);
          else this.interior?.interact();
          break;
      }
    }
    if (this.paused) return;
    if (lunarView) {
      this.lunar!.axes(f, dt);
      return;
    }
    if (this.view === 'interior') {
      this.interior?.look(f.lookX, f.lookY);
      this.interiorMove = { x: f.moveX, y: f.moveY, up: f.moveUp };
      if (f.throttleAbsolute !== null) sim.command({ type: 'setThrottle', value: f.throttleAbsolute });
      return;
    }
    if (f.throttleAbsolute !== null || f.throttleRate !== 0 || (f.pitch !== 0 && f.pitch !== this.lastPitch)) this.missionTakeover();
    if (f.throttleAbsolute !== null) sim.command({ type: 'setThrottle', value: f.throttleAbsolute });
    if (f.throttleRate !== 0) sim.command({ type: 'adjustThrottle', delta: f.throttleRate * dt });
    if (f.pitch !== this.lastPitch) {
      sim.command({ type: 'pitchInput', value: f.pitch });
      this.lastPitch = f.pitch;
    }
    flight.applyCameraInput(f.lookX, f.lookY, f.zoom);
  }

  // ------------------------------------------------------------------ main loop

  private frame(now: number): void {
    const realDt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    const dt = Math.min(realDt, CONFIG.sim.maxFrameDelta);

    this.fpsFrames++;
    this.fpsTime += realDt;
    if (this.fpsTime >= 0.5) {
      this.fpsText = t('hud.fps', {
        fps: Math.round(this.fpsFrames / this.fpsTime),
        scale: this.autoQuality.scale.toFixed(2),
      });
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
    this.updateAutoQuality(realDt);
    this.renderer.info.reset();
    this.tick(realDt, dt);
    this.updatePerf(realDt, now / 1000);
  }

  /** Dynamic resolution, then (sustained) preset steps, with hysteresis (AutoQuality). */
  private updateAutoQuality(realDt: number): void {
    const s = this.settings.get();
    if (!s.adaptiveResolution || document.hidden) return;
    // Menus and pauses are not representative of gameplay load.
    const allowPreset = s.autoPreset && this.mode === 'flight' && !this.paused;
    const change = this.autoQuality.update(realDt, allowPreset);
    if (change.presetStep !== 0) {
      this.applyGraphics();
      this.toast.show(
        t(change.presetStep < 0 ? 'perf.presetDown' : 'perf.presetUp', { preset: t(`graphics.${this.profile.id}` as TranslationKey) }),
        3500,
      );
    } else if (change.scaleChanged) {
      this.resize();
    }
  }

  private updatePerf(realDt: number, nowS: number): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.perf.update(realDt, nowS, this.renderer.info, {
      preset: this.profile.id,
      scale: this.autoQuality.scale * this.profile.renderScale,
      scenes: () => this.liveScenes(),
      frame: {
        width: size.x,
        height: size.y,
        msaa: this.profile.aa === 'msaa',
        post: this.profile.post,
        shadowMaps: this.profile.shadows ? 1 : 0,
        shadowSize: this.profile.shadowMapSize,
      },
      labels: {
        worst: t('perf.worst'),
        draws: t('perf.draws'),
        triangles: t('perf.triangles'),
        geometries: t('perf.geometries'),
        textures: t('perf.textures'),
        programs: t('perf.programs'),
        gpuMem: t('perf.gpuMem'),
        preset: t('perf.preset'),
        scale: t('perf.scale'),
      },
    });
  }

  private liveScenes(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    if (this.menuScene) out.push(this.menuScene.scene);
    if (this.flight) out.push(this.flight.near, this.flight.far);
    if (this.interiorScene) out.push(this.interiorScene.scene);
    const lv = this.lunar?.view;
    if (lv) out.push(lv.scene);
    return out;
  }

  /** Draws a frame directly, or through the post-processing chain on the higher presets. */
  private present(draw: (r: THREE.WebGLRenderer) => void, camera: THREE.PerspectiveCamera | null, dt: number): void {
    if (this.post) this.post.render({ draw, camera }, dt);
    else draw(this.renderer);
  }

  private tick(realDt: number, dt: number): void {
    if (this.mode === 'menu' && this.menuScene) {
      const f = this.input.frame();
      for (const a of f.actions) {
        if (a === 'togglePerf') this.globalAction(a);
        // Esc closes an open panel in the main menu.
        if (a === 'pause' && this.overlayLayer.querySelector('.panel')) {
          this.overlayLayer.replaceChildren();
          this.showMenu();
        }
      }
      this.menuScene.update(dt);
      const menu = this.menuScene;
      this.present((r) => menu.render(r), null, dt);
      return;
    }

    if (this.mode !== 'flight' || !this.sim || !this.flight || !this.copilot || !this.interior) return;
    const sim = this.sim;
    this.applyInput(dt);

    if (!this.paused) {
      this.missionAuto.update(sim, dt);
      const step = this.missionAuto.step(sim);
      if (step !== this.lastAutoStep) {
        if (step !== 'off' && this.lastAutoStep !== 'off') this.toast.show(`${t('control.missionAuto')}: ${t(`mauto.step.${step}` as TranslationKey)}`, 3500);
        this.lastAutoStep = step;
      }
      // Fixed real-time steps; each advances the simulation by fixedDt × the regime's time
      // scale (1, or the fixed translunar compression during the coast).
      this.clock.advance(sim, dt, this.warp);
      for (const e of sim.drainEvents()) this.events.emit(e);
      // The interior always runs in real time (people move at human speed).
      this.interior.update(dt, this.view === 'interior' ? this.interiorMove : { x: 0, y: 0, up: 0 }, this.interiorGravity());
      for (const e of this.interior.drainEvents()) this.handleInteriorEvent(e);
      this.copilot.tick(dt);
      this.subtitles.update(dt);
      this.autosaveTimer -= realDt;
      if (this.autosaveTimer <= 0) {
        this.autosaveTimer = CONFIG.autosaveInterval;
        this.autosave();
      }
    }
    if (this.view === 'interior' && sim.vehicle.destroyed) this.setView('exterior');
    const lunar = this.lunar;
    if (!this.paused && lunar) lunar.step(dt);

    const tel = sim.telemetry();
    const alpha = this.clock.alpha;
    const lunarActive = lunar?.active === true;
    if (lunarActive) this.flight.updateFarBodies(this.paused ? 0 : dt, sim);
    else this.flight.update(this.paused ? 0 : dt, alpha, sim, tel);
    const voyage = sim.voyageTelemetry();
    const inside = this.view === 'interior';
    if (lunarActive && !inside && lunar) {
      // Landing / surface view: its own HUD, audio and scene.
      lunar.update(dt, this.paused);
      if (!this.paused) this.audio.updateCabin(lunar.evaActive ? 0 : 0.35, tel.systems.fault !== 'none', 0);
      this.engineRumble.update(dt, !this.paused && sim.lander && sim.lander.phase === 'flight' ? sim.lander.level : 0);
      if (this.profile.reflections) this.applyEnvironment();
      this.present((r) => lunar.render(r), lunar.view?.camera ?? null, dt);
      return;
    }
    const cockpit = this.flight.cameraMode === 'cockpit';
    if (!this.paused && lunarActive) {
      this.audio.updateLander(sim.lander && sim.lander.phase === 'flight' ? sim.lander.level : 0);
      this.audio.updateCabin(1, tel.systems.fault !== 'none', 0);
    } else if (!this.paused) {
      this.audio.updateFlight(tel, sim.deluge.flow, cockpit || inside);
      this.engineRumble.update(dt, tel.thrust > 0 && !tel.phase.startsWith('prep') ? tel.throttle : 0);
      const coffee = this.interior.coffee.state === 'brewing' && inside ? 1 : 0;
      this.audio.updateCabin(inside ? 1 : cockpit ? 0.4 : 0, tel.systems.fault !== 'none', coffee);
    }

    this.hudTimer -= realDt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 15;
      const fps = this.settings.get().showFps ? this.fpsText : null;
      this.lunar?.updateOrbitButton();
      const s = this.lunar?.surface;
      this.evaInterior.classList.toggle('hidden', !(s && s.mode === 'inside' && !s.failed && sim.lander?.canEva()));
      if (inside && this.interiorHud) {
        this.interiorHud.update({
          room: this.interior.roomName(),
          mode: this.interior.mode,
          candidate: this.interior.currentCandidate(),
          holding: this.interior.held !== null,
          tel,
          voyage,
          burnArmed: sim.voyage.burnArmed,
          fps,
        });
      } else if (this.hud) {
        const v = sim.vehicle;
        const a0 = sim.voyage.moonAngle0;
        const m = moonPosition(a0, sim.clock);
        const mv = moonVelocity(a0, sim.clock);
        if (this.desktopHud && this.desktopHud.root.isConnected) {
          this.desktopHud.update(1 / 15, { tel, voyage, r: v.r, v: v.v, moon: m, moonV: mv });
        }
        this.miniMap?.update(1 / 15, { voyage, r: v.r, v: v.v, moon: m, moonV: mv });
        const preLaunch = tel.phase === 'prep' || tel.phase === 'ready' || tel.phase === 'countdown' || tel.phase === 'released';
        const twrFull = sim.padTwrAt(1);
        this.hud.update(tel, {
          liftThrottle: preLaunch && twrFull > 0 ? 1 / twrFull : null,
          padTwr: sim.padTwrAt(sim.vehicle.throttle),
          cameraMode: this.flight.cameraMode,
          fps,
          voyage,
          burnArmed: sim.voyage.burnArmed,
          missionAuto: this.missionAuto.step(sim),
          warp: this.warp,
        });
      }
    }
    // Markers from lift-off on (the pad view is busy with the checklist).
    if (!inside && this.markers && this.markers.root.isConnected && sim.phase === 'flight') {
      const r = sim.vehicle.r;
      const moonDist = sim.moonPosition().sub(r).length();
      // Close to a body it fills the view: a marker on its centre would only confuse.
      const moonFar = moonDist > 6_000_000;
      const earthFar = tel.altitude > 25_000_000;
      let moonScreen: BodyScreen | null = moonFar ? this.flight.bodyScreen('moon') : null;
      if (moonScreen) {
        // Is the Earth between the ship and the Moon?
        const d = sim.moonPosition().sub(r);
        const k = -r.dot(d) / d.dot(d);
        const occluded = k > 0 && k < 1 && r.addScaled(d, k).length() < EARTH_RADIUS;
        moonScreen = { ...moonScreen, occluded };
      }
      this.markers.update(
        moonScreen,
        moonDist,
        earthFar ? this.flight.bodyScreen('earth') : null,
        r.length(),
      );
    } else if (this.markers && this.markers.root.isConnected) {
      this.markers.update(null, 0, null, 0);
    }
    this.navTimer -= realDt;
    if (this.navPanel && this.navTimer <= 0) {
      this.navTimer = 0.25;
      this.navPanel.update(voyage, tel);
    }

    if (inside && this.interiorScene) {
      const burn = voyage.burn;
      this.interiorScene.update(this.paused ? 0 : dt, this.interior, this.interiorGravity(), tel.systems.fault !== 'none', {
        tel,
        voyage,
        attitude: sim.vehicle.attitude - Math.atan2(sim.vehicle.r.x, sim.vehicle.r.y),
        targetError: burn ? burn.attitudeError : null,
      });
      // Far layer seen through the windows: interior camera orientation mapped to inertial.
      const a = sim.vehicle.attitude;
      this.basis.makeBasis(
        new THREE.Vector3(Math.cos(a), -Math.sin(a), 0),
        new THREE.Vector3(Math.sin(a), Math.cos(a), 0),
        new THREE.Vector3(0, 0, 1),
      );
      this.farQuat.setFromRotationMatrix(this.basis).multiply(this.interiorScene.camera.quaternion);
      const r = sim.vehicle.prevR.lerp(sim.vehicle.r, alpha);
      this.vehKm.set(r.x * KM, r.y * KM, r.z * KM);
      this.flight.aimFarCamera(this.farQuat, this.interiorScene.camera.fov, this.interiorScene.camera.aspect, this.vehKm);
      const flight = this.flight;
      const room = this.interiorScene;
      this.present(
        (r) => {
          flight.renderFar(r);
          room.render(r);
        },
        room.camera,
        dt,
      );
    } else {
      const flight = this.flight;
      this.present((r) => flight.render(r), flight.rig.camera, dt);
    }
  }
}
