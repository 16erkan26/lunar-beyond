import type * as THREE from 'three';
import type { GameAudio } from '../audio/gameAudio';
import { t } from '../i18n/i18n';
import type { Action, InputContext, InputFrame } from '../input/actions';
import type { InputManager } from '../input/inputManager';
import type { LanderSim } from '../lunar/landerSim';
import { SiteFrame, sunDirFixed } from '../lunar/moonFrame';
import type { Copilot, CopilotLine } from '../mission/copilot';
import type { SimEvent } from '../mission/events';
import type { Simulation } from '../mission/simulation';
import { Vec3 } from '../physics/vec3';
import { LunarScene } from '../render/lunar/lunarScene';
import type { GraphicsProfile } from '../render/profiles';
import type { FlightScene } from '../render/scenes/flightScene';
import type { TutorialId } from '../save/settings';
import type { PlaceResult } from '../surface/baseSim';
import { MODULES, type ModuleKind } from '../surface/modules';
import { SurfaceSim, type EquipmentKind, type SurfaceEvent } from '../surface/surfaceSim';
import { button, el, toggleClass } from '../ui/dom';
import { buildOutcomeOverlay, buildResultCard, buildSitePanel, LandingHud } from '../ui/landingUi';
import { buildEndScreen, SurfaceHud } from '../ui/surfaceHud';
import { timeScaleFor } from './config';

/** What the lunar controller needs from the game shell. */
export interface LunarHost {
  readonly input: InputManager;
  readonly audio: GameAudio;
  readonly overlayLayer: HTMLElement;
  profile(): GraphicsProfile;
  flight(): FlightScene | null;
  say(line: CopilotLine | null): void;
  toast(text: string, ms?: number): void;
  openPause(): void;
  autosave(): void;
  showTutorial(id: TutorialId): void;
  /** Screen layer must be rebuilt (HUD swap). */
  remountHud(): void;
  /** Load the given save text (or the persistent save) and restart from it. */
  restart(saveText: string | null): void;
  toMenu(): void;
  fps(): string | null;
  setInteriorView(inside: boolean): void;
  isInterior(): boolean;
}

const SURFACE_AUTOSAVE: SurfaceEvent['type'][] = ['airlock.closed', 'base.built', 'base.objective', 'equipment.deployed', 'sample.collected'];
const LOOK_YAW = Math.PI * 1.4;
const LOOK_PITCH = Math.PI;

/**
 * Phase 3 orchestration (landing, EVA, base) kept out of game.ts: chooses the lunar view,
 * maps input actions onto lander / surface commands, steps the surface simulation, owns
 * the landing and EVA HUDs and the result screens. The simulations stay authoritative;
 * this class only reads them and sends commands.
 */
export class LunarController {
  scene: LunarScene | null = null;
  surface: SurfaceSim | null;
  private landingHud: LandingHud | null = null;
  private surfaceHud: SurfaceHud | null = null;
  readonly orbitButton: HTMLButtonElement;
  /** Set by the game: whether the whole-mission autopilot is flying. */
  autoMission: () => boolean = () => false;
  /** Set by the game: current player time acceleration. */
  warp: () => number = () => 1;
  private manualThrottle = 0;
  private placing: { kind: ModuleKind; yaw: number; result: PlaceResult; x: number; z: number } | null = null;
  private outcomeTimer: number | null = null;
  private outcomeShown = false;
  private failShown = false;
  /** Save text captured when the descent started: "retry landing". */
  private descentSave: string | null = null;
  private hudKind: 'none' | 'landing' | 'eva' = 'none';
  private time = 0;

  constructor(
    private readonly host: LunarHost,
    private readonly sim: Simulation,
    private readonly copilot: Copilot,
    surface: SurfaceSim | null,
  ) {
    this.surface = surface;
    this.orbitButton = button(t('site.open'), () => this.openSitePanel(), 'primary land-open-btn hidden');
    const l = sim.lander;
    if (l && l.phase !== 'flight') {
      this.outcomeShown = true;
      this.ensureSurface(l);
    }
  }

  /** Creates the surface simulation once the vehicle stands on the ground (EVA possible). */
  private ensureSurface(l: LanderSim): void {
    if (!l.canEva() || this.surface) return;
    const a = l.frame.arc(l.r);
    const up = l.up();
    let E = new Vec3(0, 0, 1).cross(up);
    E = E.length() > 1e-9 ? E.normalize() : new Vec3(1, 0, 0);
    const N = up.cross(E);
    // The hatch and ladder face body +X: the ship's yaw is that axis' compass heading.
    const d = l.q.rotate(new Vec3(1, 0, 0));
    this.surface = new SurfaceSim(l.site, { x: a.ax, z: a.az, yaw: Math.atan2(d.dot(E), d.dot(N)) });
  }

  // ------------------------------------------------------------------ state

  /** The lunar scene replaces the flight exterior from the start of the descent. */
  get active(): boolean {
    const p = this.sim.voyage.phase;
    return (p === 'descent' || p === 'landed') && (this.sim.lander !== null || this.surface !== null);
  }

  get evaActive(): boolean {
    return !!this.surface && this.surface.mode !== 'inside';
  }

  inputContext(): InputContext {
    return this.surface && this.surface.mode === 'eva' ? 'eva' : 'lander';
  }

  /** HUD root for the exterior view while active. */
  hudRoot(): HTMLElement {
    if (this.evaActive) {
      this.hudKind = 'eva';
      return this.ensureSurfaceHud().root;
    }
    this.hudKind = 'landing';
    return this.ensureLandingHud().root;
  }

  private ensureLandingHud(): LandingHud {
    if (!this.landingHud) {
      this.landingHud = new LandingHud(
        this.host.input,
        () => this.host.openPause(),
        () => this.startEva(),
      );
    }
    return this.landingHud;
  }

  private ensureSurfaceHud(): SurfaceHud {
    if (!this.surfaceHud) {
      this.surfaceHud = new SurfaceHud(this.host.input, {
        onPause: () => this.host.openPause(),
        onSelectModule: (k) => this.selectModule(k),
        onConfirmBuild: () => this.confirmBuild(),
        onCancelBuild: () => (this.placing = null),
        onRotate: () => this.rotate(),
        onDeploy: (k) => this.deploy(k),
      });
    }
    return this.surfaceHud;
  }

  /** Language change: rebuild DOM. */
  resetUi(): void {
    this.landingHud = null;
    this.surfaceHud = null;
    this.orbitButton.textContent = t('site.open');
  }

  private ensureScene(): LunarScene | null {
    if (this.scene) return this.scene;
    const flight = this.host.flight();
    if (!flight) return null;
    const l = this.sim.lander;
    const s = this.surface;
    const frame = l ? l.frame : s ? new SiteFrame(s.site.longitude) : null;
    const terrain = l ? l.terrain : s ? s.terrain : null;
    if (!frame || !terrain) return null;
    this.scene = new LunarScene(flight, frame, terrain, this.host.profile(), window.innerWidth / Math.max(1, window.innerHeight));
    return this.scene;
  }

  resize(w: number, h: number, pr: number): void {
    this.scene?.resize(w, h, pr);
  }

  // ------------------------------------------------------------------ events

  onSimEvent(e: SimEvent): void {
    switch (e.type) {
      case 'loi.complete':
        // With the auto mission on, the autopilot picks the site itself.
        window.setTimeout(() => {
          if (!this.autoMission()) this.openSitePanel();
        }, 3500);
        break;
      case 'descent.start':
        this.descentSave = null;
        // Captured right after the descent-start autosave (handled by the game first).
        window.setTimeout(() => {
          this.descentSave = this.captureSave();
        }, 0);
        this.host.remountHud();
        this.host.showTutorial('landing');
        break;
      case 'lander.control':
        if (e.mode === 'manual') this.manualThrottle = this.sim.lander?.throttle ?? 0;
        break;
      case 'ap.handover':
        this.manualThrottle = this.sim.lander?.throttle ?? 0;
        break;
      case 'lander.landed':
        this.onLanded(this.sim.lander!);
        break;
      case 'lunar.escape':
        window.setTimeout(() => {
          this.host.overlayLayer.replaceChildren(
            buildResultCard('outcome.lostTitle', 'outcome.lostBody', () => this.host.restart(null), () => this.host.toMenu()),
          );
        }, 4000);
        break;
        break;
      default:
        break;
    }
  }

  private captureSave: () => string | null = () => null;

  /** The game supplies the save exporter (kept out of the host interface for clarity). */
  setSaveExporter(fn: () => string | null): void {
    this.captureSave = fn;
  }

  private onLanded(l: LanderSim): void {
    this.ensureSurface(l);
    if (l.phase !== 'destroyed') this.host.autosave();
    if (this.outcomeShown) return;
    this.outcomeShown = true;
    const info = {
      outcome: l.outcome ?? 'soft',
      destroyed: l.phase === 'destroyed',
      vImpact: l.vImpact,
      hImpact: l.hImpact,
      tiltDeg: (l.tilt() * 180) / Math.PI,
      health: l.health,
    };
    this.outcomeTimer = window.setTimeout(() => {
      this.outcomeTimer = null;
      this.host.overlayLayer.replaceChildren(
        buildOutcomeOverlay(
          info,
          () => this.host.restart(this.descentSave),
          () => {
            if (info.destroyed) this.host.toMenu();
            else this.host.overlayLayer.replaceChildren();
          },
        ),
      );
    }, info.destroyed ? 3000 : 2200);
  }

  private onSurfaceEvent(e: SurfaceEvent): void {
    this.host.audio.onSurfaceEvent(e);
    this.host.say(this.copilot.handle(e));
    const s = this.surface!;
    switch (e.type) {
      case 'airlock.depress':
      case 'airlock.closed':
        this.host.remountHud();
        break;
      case 'airlock.open':
        this.host.remountHud();
        this.host.showTutorial('eva');
        break;
      case 'eva.footstep':
        this.scene?.puff(s.player.x, s.player.z, 4, 0.5);
        break;
      case 'eva.land':
        this.scene?.puff(s.player.x, s.player.z, 12, 0.8);
        break;
      case 'resource.gathered':
        if (e.source === 'dig') this.scene?.puff(s.player.x + Math.sin(s.player.yaw), s.player.z + Math.cos(s.player.yaw), 25, 1);
        this.host.toast(`+${e.kg} kg`, 1500);
        break;
      case 'sample.collected':
        this.host.toast(`+${e.kg} kg`, 1500);
        break;
      case 'base.complete':
        window.setTimeout(() => this.showEnd(), 1500);
        break;
      case 'suit.o2Depleted':
        this.showSuitFailure();
        break;
      default:
        break;
    }
    if ((SURFACE_AUTOSAVE as string[]).includes(e.type)) this.host.autosave();
  }

  private showEnd(): void {
    const s = this.surface;
    if (!s) return;
    const ex = s.explorationProgress();
    this.host.overlayLayer.replaceChildren(
      buildEndScreen(
        { modules: s.base.modules.length, samples: ex.samples, equipment: ex.equipment, evaTime: s.evaTime },
        () => this.host.overlayLayer.replaceChildren(),
        () => this.host.toMenu(),
      ),
    );
  }

  private showSuitFailure(): void {
    if (this.failShown) return;
    this.failShown = true;
    window.setTimeout(() => {
      this.host.overlayLayer.replaceChildren(
        buildResultCard('eva.failTitle', 'eva.failBody', () => this.host.restart(null), () => this.host.toMenu()),
      );
    }, 2500);
  }

  openSitePanel(): void {
    const sites = this.sim.voyage.sites;
    if (!sites || this.sim.voyage.phase !== 'lunarOrbit') return;
    const panel = buildSitePanel(
      sites,
      (site, method) => {
        panel.remove();
        this.sim.command({ type: 'startDescent', site, method });
      },
      () => panel.remove(),
    );
    this.host.overlayLayer.append(panel);
  }

  private startEva(): void {
    const s = this.surface;
    if (!s || s.mode !== 'inside') return;
    if (this.host.isInterior()) this.host.setInteriorView(false);
    if (s.startEgress()) {
      for (const e of s.drainEvents()) this.onSurfaceEvent(e);
    }
  }

  // ------------------------------------------------------------------ input

  /** Discrete actions for the lunar view; returns false if the game should handle it. */
  action(a: Action): boolean {
    const sim = this.sim;
    const l = sim.lander;
    const s = this.surface;
    if (s && s.mode === 'eva') return this.evaAction(a, s);
    switch (a) {
      case 'throttleMax':
        this.manualThrottle = 1;
        return true;
      case 'throttleCut':
        this.manualThrottle = 0;
        return true;
      case 'gear':
        if (l) sim.command({ type: 'landerGear', deployed: !l.gearCmd });
        return true;
      case 'sas':
        if (l) sim.command({ type: 'landerSas', on: !l.sas });
        return true;
      case 'takeover':
        if (l && l.phase === 'flight') {
          if (l.control === 'auto') this.manualThrottle = l.throttle;
          sim.command({ type: 'landerControl', mode: l.control === 'auto' ? 'manual' : 'auto' });
        }
        return true;
      case 'toggleCamera':
        this.scene?.toggleCamera();
        return true;
      case 'interact':
        this.startEva();
        return true;
      default:
        return false;
    }
  }

  private evaAction(a: Action, s: SurfaceSim): boolean {
    const hud = this.ensureSurfaceHud();
    switch (a) {
      case 'interact':
        if (this.placing) this.confirmBuild();
        else s.interact();
        return true;
      case 'jump':
        this.jumpQueued = true;
        return true;
      case 'build':
        if (this.placing) this.placing = null;
        else {
          hud.toggleDrawer('build', s);
          this.host.showTutorial('build');
        }
        return true;
      case 'equipment':
        hud.toggleDrawer('equipment', s);
        return true;
      case 'status':
        hud.toggleDrawer('status', s);
        return true;
      case 'rotate':
        this.rotate();
        return true;
      case 'cancel':
        if (this.placing) this.placing = null;
        else if (hud.openDrawer) hud.closeDrawer();
        else s.cancelActivity();
        return true;
      case 'toggleInterior':
      case 'toggleCamera':
        return true; // not available outside: use the airlock
      default:
        return false;
    }
  }

  private jumpQueued = false;
  private evaInput = { moveX: 0, moveY: 0, lope: false, jump: false, lookX: 0, lookY: 0 };

  /** Continuous input for the lunar view. */
  axes(f: InputFrame, dt: number): void {
    const s = this.surface;
    if (s && s.mode === 'eva') {
      this.evaInput = {
        moveX: f.moveX,
        moveY: f.moveY,
        lope: f.moveUp > 0.5,
        jump: this.jumpQueued,
        lookX: f.lookX * LOOK_YAW,
        lookY: -f.lookY * LOOK_PITCH,
      };
      this.jumpQueued = false;
      return;
    }
    this.scene?.applyLook(f.lookX * LOOK_YAW, -f.lookY * LOOK_PITCH, f.zoom);
    const l = this.sim.lander;
    if (!l || l.phase !== 'flight') return;
    if (f.throttleAbsolute !== null) this.manualThrottle = f.throttleAbsolute;
    if (f.throttleRate !== 0 || f.throttleStep !== 0)
      this.manualThrottle = Math.max(0, Math.min(1, this.manualThrottle + f.throttleRate * dt * 0.5 + f.throttleStep));
    if (l.control === 'manual') {
      this.sim.command({ type: 'landerInput', throttle: this.manualThrottle, pitch: f.moveY, roll: f.moveX, yaw: f.moveUp });
    }
  }

  // ------------------------------------------------------------------ building

  private selectModule(kind: ModuleKind): void {
    const s = this.surface;
    if (!s) return;
    this.placing = { kind, yaw: s.player.yaw, result: { ok: false, reason: 'far' }, x: 0, z: 0 };
    this.updatePlacement();
  }

  private rotate(): void {
    if (this.placing) this.placing.yaw += Math.PI / 4;
  }

  private updatePlacement(): void {
    const s = this.surface;
    const p = this.placing;
    if (!s || !p) return;
    const a = s.aimPoint(MODULES[p.kind].radius + 3.5);
    p.x = a.x;
    p.z = a.z;
    p.result = s.canBuild(p.kind, a.x, a.z);
  }

  private confirmBuild(): void {
    const s = this.surface;
    const p = this.placing;
    if (!s || !p) return;
    this.updatePlacement();
    const r = s.build(p.kind, p.x, p.z, p.yaw);
    if (r.ok) {
      this.host.toast(t('build.placed', { module: t(`module.${p.kind}`) }), 2000);
      this.placing = null;
    }
  }

  private deploy(kind: EquipmentKind): void {
    const s = this.surface;
    if (!s) return;
    if (s.deploy(kind)) this.surfaceHud?.closeDrawer();
  }

  // ------------------------------------------------------------------ frame

  /** Steps the surface simulation (real time) and dispatches its events. */
  step(dt: number): void {
    this.time += dt;
    const s = this.surface;
    if (!s) return;
    const frame = this.sim.lander?.frame ?? new SiteFrame(s.site.longitude);
    const sf = sunDirFixed(this.sim.voyage.moonAngle0, this.sim.clock);
    const sun: [number, number, number] = [sf.dot(frame.E), sf.dot(frame.U), sf.dot(frame.N)];
    const input = s.mode === 'eva' ? this.evaInput : { moveX: 0, moveY: 0, lope: false, jump: false, lookX: 0, lookY: 0 };
    s.update(dt, input, { sun });
    this.evaInput.lookX = 0;
    this.evaInput.lookY = 0;
    this.evaInput.jump = false;
    for (const e of s.drainEvents()) this.onSurfaceEvent(e);
    if (this.placing) this.updatePlacement();
    const exertion = s.mode === 'eva' ? Math.min(1, Math.hypot(s.player.vx, s.player.vz) / 2.6 + (s.player.onGround ? 0 : 0.5)) : 0;
    const suited = s.mode === 'inside' ? 0 : 1;
    this.host.audio.updateSuit(dt, s.failed ? 0 : suited, exertion, s.o2 < 0.15);
  }

  /** Per-frame HUD, scene and audio update while the lunar view is shown. */
  update(dt: number, paused: boolean): void {
    const scene = this.ensureScene();
    const s = this.surface;
    const l = this.sim.lander;
    const want = this.evaActive ? 'eva' : 'landing';
    if (want !== this.hudKind) this.host.remountHud();
    this.host.input.context = this.inputContext();
    if (scene) {
      scene.update({
        dt: paused ? 0 : dt,
        angle0: this.sim.voyage.moonAngle0,
        t: this.sim.clock,
        lander: l,
        surface: s,
        view: s && s.mode === 'eva' ? 'eva' : 'lander',
        ghost: this.placing ? { kind: this.placing.kind, x: this.placing.x, z: this.placing.z, yaw: this.placing.yaw, valid: this.placing.result.ok } : null,
      });
    }
    if (!paused) this.host.audio.updateLander(l && l.phase === 'flight' ? l.level : 0);
    const tel = l ? l.telemetry() : null;
    if (this.hudKind === 'landing' && this.landingHud && tel) {
      this.landingHud.update({
        tel,
        met: this.sim.clock,
        apMode: this.sim.autopilot ? this.sim.autopilot.mode : null,
        timeScale: timeScaleFor(this.sim.timeRegime()),
        warp: this.warp(),
        manualThrottle: this.manualThrottle,
        dust: scene ? scene.dust.obscuration : 0,
        canEva: !!s && s.mode === 'inside' && !s.failed && l?.canEva() === true,
        fps: this.host.fps(),
      });
    } else if (this.hudKind === 'eva' && this.surfaceHud && s) {
      this.surfaceHud.update(dt, {
        surface: s,
        met: this.sim.clock,
        placing: this.placing ? { kind: this.placing.kind, result: this.placing.result } : null,
        fps: this.host.fps(),
      });
    }
  }

  /** Lunar-orbit "LAND" button visibility (shown on the flight HUD). */
  updateOrbitButton(): void {
    const show = this.sim.voyage.phase === 'lunarOrbit' && !!this.sim.voyage.sites && !this.host.overlayLayer.querySelector('.site-panel');
    toggleClass(this.orbitButton, 'hidden', !show);
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.scene?.render(renderer);
  }

  /** Near-layer camera and scene (post-processing SSAO, reflections, memory estimate). */
  get view(): { camera: THREE.PerspectiveCamera; scene: THREE.Scene } | null {
    return this.scene ? { camera: this.scene.camera, scene: this.scene.scene } : null;
  }

  /** Drops the 3D scene; it is rebuilt with the current graphics profile on the next frame. */
  dropScene(): void {
    this.scene?.dispose();
    this.scene = null;
  }

  dispose(): void {
    if (this.outcomeTimer !== null) clearTimeout(this.outcomeTimer);
    this.scene?.dispose();
    this.scene = null;
  }
}

/** Small helper for the interior: a wall button that starts the EVA (used by the game). */
export function evaButton(onPress: () => void): HTMLElement {
  return el('div', { class: 'eva-interior' }, [button(t('eva.start'), onPress, 'primary')]);
}
