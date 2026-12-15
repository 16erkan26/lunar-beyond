import { CONFIG } from '../core/config';
import { clamp } from '../core/math';
import { formatNumber, languageInfo, t, type TranslationKey } from '../i18n/i18n';
import type { InputManager } from '../input/inputManager';
import type { MissionAutoStep } from '../mission/missionAutopilot';
import type { Telemetry } from '../mission/simulation';
import type { VoyageTelemetry } from '../mission/voyage';
import type { CameraMode } from '../render/camera/cameraRig';
import { bindName, hintBar, keyBadge, shortcut } from './keyLabels';
import { tip } from './tooltip';
import { button, el, setText, toggleClass, capturePointer } from './dom';
import { formatMet } from './format';
import { activeAlerts, BurnWidget, voyageSummary } from './voyageUi';

export interface HudContext {
  /** Throttle fraction at which thrust equals weight on the pad (null when not relevant). */
  liftThrottle: number | null;
  padTwr: number;
  cameraMode: CameraMode;
  fps: string | null;
  /** Translunar journey state (Phase 2). */
  voyage?: VoyageTelemetry;
  burnArmed?: boolean;
  /** Whole-mission autopilot state ('off' when the player flies). */
  missionAuto?: MissionAutoStep;
  /** Player time acceleration (1 = normal). */
  warp?: number;
}

/** Mission clock; past 24 h it includes days (game time, never real time). */
export function formatClock(seconds: number): string {
  return formatMet(seconds);
}

function altitudeText(m: number): [string, string] {
  if (Math.abs(m) < 10_000) return [formatNumber(m, 0), 'm'];
  return [formatNumber(m / 1000, 1), 'km'];
}

function metric(labelKey: TranslationKey, cls = ''): { root: HTMLElement; value: HTMLElement; unit: HTMLElement } {
  const value = el('span', { class: 'value num' });
  const unit = el('span', { class: 'unit' });
  const root = el('div', { class: `box cell ${cls}` }, [
    el('div', { class: 'label', text: t(labelKey) }),
    el('div', {}, [value, unit]),
  ]);
  return { root, value, unit };
}

/**
 * Flight HUD and the context-dependent touch controls. All values come from simulation
 * telemetry; the controls only emit input actions.
 */
export class Hud {
  readonly root: HTMLElement;
  private readonly met = el('div', { class: 'met num' });
  private readonly phase = el('div', { class: 'phase' });
  private readonly stageLabel = el('div', { class: 'label' });
  private readonly guidance = el('div', { class: 'label' });
  private readonly alt = metric('hud.altitude');
  private readonly spd = metric('hud.speed');
  private readonly vs = metric('hud.vspeed', 'vs');
  private readonly ap = metric('hud.apoapsis', 'orbit');
  private readonly pe = metric('hud.periapsis', 'orbit');
  private lunarLabels = false;
  private readonly engStatus = el('div', { class: 'status' });
  private readonly engTemp = el('div', { class: 'num' });
  private readonly tempBar = el('i');
  private readonly healthBar = el('i');
  private readonly twr = el('div', { class: 'num' });
  private readonly fuel = el('div', { class: 'fuel' });
  private readonly tanks: { tank: HTMLElement; fill: HTMLElement }[] = [];
  private readonly track = el('div', { class: 'track interactive' });
  private readonly fill = el('div', { class: 'fill' });
  private readonly actual = el('div', { class: 'actual' });
  private readonly thumb = el('div', { class: 'thumb' });
  private readonly liftLine = el('div', { class: 'liftline' }, [el('span', { text: `${t('hud.twr')} 1` })]);
  private readonly pct = el('div', { class: 'pct num' });
  private readonly stageBtn: HTMLButtonElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly pitchRow: HTMLElement;
  private readonly context = el('div', { class: 'context' });
  private readonly countdown = el('div', { class: 'countdown num' });
  private readonly checklist = el('div', { class: 'box checklist' });
  private readonly goBtn: HTMLButtonElement;
  private readonly abortBtn: HTMLButtonElement;
  private readonly repairBtn: HTMLButtonElement;
  private readonly twrHint = el('div', { class: 'twr-hint' });
  private readonly fpsEl = el('div', { class: 'fps num' });
  private readonly hudEl: HTMLElement;
  private readonly burn: BurnWidget;
  private readonly voyageLine = el('div', { class: 'label' });
  private readonly alerts = el('div', { class: 'ialerts' });
  private readonly missionBtn: HTMLButtonElement;
  private readonly autoGoBtn: HTMLButtonElement;
  private readonly warpBtn: HTMLButtonElement;

  constructor(
    private readonly input: InputManager,
    onPause: () => void,
    stageCount: number,
  ) {
    for (let i = 0; i < stageCount; i++) {
      const f = el('i');
      const tank = el('div', { class: 'tank' }, [f]);
      this.tanks.push({ tank, fill: f });
      this.fuel.append(tank);
    }

    // Throttle slider.
    this.track.append(this.fill, this.actual, this.liftLine, this.thumb, this.pct, el('div', { class: 'tlabel', text: t('hud.throttle') }));
    const setFromPointer = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      this.input.setThrottle(clamp(1 - (e.clientY - r.top) / r.height, 0, 1));
    };
    let dragging = -1;
    this.track.addEventListener('pointerdown', (e) => {
      dragging = e.pointerId;
      capturePointer(this.track, e.pointerId);
      setFromPointer(e);
    });
    this.track.addEventListener('pointermove', (e) => {
      if (e.pointerId === dragging) setFromPointer(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === dragging) dragging = -1;
    };
    this.track.addEventListener('pointerup', end);
    this.track.addEventListener('pointercancel', end);
    const throttle = el('div', { class: 'throttle' }, [
      this.track,
      el('div', { class: 'row' }, [
        keyBadge(button(t('control.max'), () => this.input.trigger('throttleMax')), 'flight', 'throttleMax'),
        keyBadge(button(t('control.cut'), () => this.input.trigger('throttleCut')), 'flight', 'throttleCut'),
      ]),
    ]);

    // Right-hand controls.
    this.stageBtn = keyBadge(button(t('control.stage'), () => this.input.trigger('stage'), 'stage'), 'flight', 'stage');
    this.camBtn = keyBadge(button(t('control.camera'), () => this.input.trigger('toggleCamera'), 'cam'), 'flight', 'toggleCamera');
    const hold = (label: string, value: number) => {
      const b = button(label, () => undefined);
      const release = () => this.input.setTouchPitch(0);
      b.addEventListener('pointerdown', (e) => {
        capturePointer(b, e.pointerId);
        this.input.setTouchPitch(value);
      });
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('lostpointercapture', release);
      return b;
    };
    this.autoBtn = keyBadge(button(t('control.auto'), () => this.input.trigger('guidanceAuto'), 'auto'), 'flight', 'guidanceAuto');
    this.pitchRow = el('div', { class: 'pitch' }, [hold('◀', -1), this.autoBtn, hold('▶', 1)]);
    const extra = el('div', { class: 'row extra' }, [
      keyBadge(button(t('control.nav'), () => this.input.trigger('nav'), 'small'), 'flight', 'nav'),
      keyBadge(button(t('control.interior'), () => this.input.trigger('toggleInterior'), 'small'), 'flight', 'toggleInterior'),
    ]);
    this.missionBtn = keyBadge(button(t('control.missionAuto'), () => this.input.trigger('missionAuto'), 'small mission-btn'), 'flight', 'missionAuto');
    const controls = el('div', { class: 'controls' }, [this.missionBtn, extra, this.pitchRow, this.camBtn, this.stageBtn]);
    tip(this.missionBtn, bindName('missionAuto'), shortcut('flight', 'missionAuto'));
    this.warpBtn = keyBadge(button(t('warp.label', { x: 1 }), () => this.input.trigger('timeWarp'), 'small warp-btn'), 'flight', 'timeWarp');
    tip(this.warpBtn, t('warp.tip'), shortcut('flight', 'timeWarp'));
    // PC: hover tooltips with the current keyboard shortcut (mouse only; touch never sees them).
    tip(this.stageBtn, t('hint.stageTip'), shortcut('flight', 'stage'));
    tip(this.camBtn, bindName('toggleCamera'), shortcut('flight', 'toggleCamera'));
    tip(this.autoBtn, bindName('guidanceAuto'), shortcut('flight', 'guidanceAuto'));
    const [navBtn, intBtn] = Array.from(extra.children) as HTMLElement[];
    if (navBtn) tip(navBtn, bindName('nav'), shortcut('flight', 'nav'));
    if (intBtn) tip(intBtn, bindName('toggleInterior'), shortcut('flight', 'toggleInterior'));
    this.burn = new BurnWidget(this.input);

    // Context area.
    this.goBtn = keyBadge(button(t('control.startCountdown'), () => this.input.trigger('startCountdown'), 'primary go'), 'flight', 'startCountdown');
    this.abortBtn = keyBadge(button(t('control.abort'), () => this.input.trigger('abort'), 'danger'), 'flight', 'abort');
    this.autoGoBtn = keyBadge(button(t('control.missionAutoGo'), () => this.input.trigger('missionAuto'), 'auto-go'), 'flight', 'missionAuto');
    this.repairBtn = keyBadge(button(t('control.repairEngine'), () => this.input.trigger('repairEngine'), 'danger repair-btn hidden'), 'flight', 'repairEngine');
    tip(this.repairBtn, t('control.repairEngineTip'), shortcut('flight', 'repairEngine'));
    this.context.append(this.countdown, this.checklist, this.goBtn, this.autoGoBtn, this.twrHint, this.abortBtn, this.repairBtn, this.burn.root);

    const pauseBtn = button('II', onPause, 'pause-btn');
    tip(pauseBtn, t('control.pause'), 'Esc');
    pauseBtn.setAttribute('aria-label', t('control.pause'));

    this.hudEl = el('div', { class: 'hud' }, [
      el('div', { class: 'tl' }, [
        el('div', { class: 'box' }, [this.met, this.phase, this.voyageLine]),
        el('div', { class: 'box' }, [this.stageLabel, this.guidance]),
      ]),
      el('div', { class: 'tr' }, [this.alt.root, this.spd.root, this.vs.root, this.ap.root, this.pe.root]),
      pauseBtn,
      el('div', { class: 'bottom' }, [
        el('div', { class: 'box engine' }, [
          el('div', { class: 'label', text: t('hud.engine') }),
          this.engStatus,
          this.twr,
        ]),
        el('div', { class: 'box' }, [
          el('div', { class: 'label', text: t('hud.temp') }),
          this.engTemp,
          el('div', { class: 'bar' }, [this.tempBar]),
          el('div', { class: 'bar' }, [this.healthBar]),
        ]),
        el('div', { class: 'box' }, [el('div', { class: 'label', text: t('hud.fuel') }), this.fuel]),
      ]),
      throttle,
      this.warpBtn,
      controls,
      this.context,
      this.alerts,
      this.fpsEl,
      hintBar('flight'),
    ]);
    this.root = this.hudEl;
  }

  update(tel: Telemetry, ctx: HudContext): void {
    const phase = tel.phase;
    const inFlight = phase === 'flight';
    const preLaunch = phase === 'prep' || phase === 'ready' || phase === 'countdown' || phase === 'released';

    // Clock.
    if (phase === 'countdown') setText(this.met, t('hud.met', { sign: '-', time: formatClock(Math.ceil(tel.countdownT)) }));
    else if (phase === 'prep' || phase === 'ready')
      setText(this.met, t('hud.met', { sign: '-', time: formatClock(CONFIG.countdown.start) }));
    else setText(this.met, t('hud.met', { sign: '+', time: formatClock(tel.missionTime) }));
    const v = ctx.voyage;
    const phaseText = v && inFlight && v.phase !== 'ascent' ? t(`voyage.${v.phase}`) : t(`phase.${phase}` as TranslationKey);
    const autoOn = (ctx.missionAuto ?? 'off') !== 'off';
    setText(this.phase, autoOn ? `${phaseText} · ${t('control.auto')}` : phaseText);
    toggleClass(this.phase, 'auto-on', autoOn);
    setText(this.voyageLine, v ? voyageSummary(v) : '');
    if (v) {
      this.burn.update(v, tel, ctx.burnArmed ?? false);
      const alerts = inFlight ? activeAlerts(v, tel) : [];
      this.alerts.replaceChildren(...alerts.map((a) => el('div', { class: 'box crit', text: t(a) })));
    }
    setText(
      this.stageLabel,
      tel.activeStage ? t('hud.stage', { n: tel.activeStage, total: tel.stageCount }) : t('payload.spacecraft'),
    );
    setText(
      this.guidance,
      `${t('hud.pitch')} ${formatNumber(tel.pitchDeg, 0)}° · ${t(tel.guidance === 'program' ? 'hud.guidanceProgram' : 'hud.guidanceManual')}`,
    );

    // Telemetry (Moon-relative once the ship is in the Moon's sphere of influence).
    const lo = ctx.voyage?.lunarOrbit ?? null;
    const [av, au] = altitudeText(lo ? lo.altitude : tel.altitude);
    setText(this.alt.value, av);
    setText(this.alt.unit, au);
    setText(this.spd.value, formatNumber(lo ? lo.speed : tel.speed, 0));
    setText(this.spd.unit, 'm/s');
    setText(this.vs.value, formatNumber(lo ? lo.radialSpeed : tel.verticalSpeed, 0));
    setText(this.vs.unit, 'm/s');
    toggleClass(this.hudEl, 'space', tel.altitude > 20_000 || lo !== null);
    const lunar = ctx.voyage?.lunarOrbit ?? null;
    const lunarLabels = lunar !== null;
    if (lunarLabels !== this.lunarLabels) {
      // Around the Moon, Earth-relative apogee/perigee mean nothing: show apolune/perilune.
      this.lunarLabels = lunarLabels;
      setText(this.ap.root.firstElementChild as HTMLElement, t(lunarLabels ? 'nav.apolune' : 'hud.apoapsis').toLocaleUpperCase(languageInfo().locale));
      setText(this.pe.root.firstElementChild as HTMLElement, t(lunarLabels ? 'nav.perilune2' : 'hud.periapsis').toLocaleUpperCase(languageInfo().locale));
    }
    if (lunar) {
      const [apv, apu] = lunar.bound ? altitudeText(lunar.apoluneAltitude) : ['∞', ''];
      setText(this.ap.value, apv);
      setText(this.ap.unit, apu);
      const [pev, peu] = altitudeText(Math.max(lunar.periluneAltitude, -1_737_400));
      setText(this.pe.value, pev);
      setText(this.pe.unit, peu);
      toggleClass(this.pe.value, 'warn', lunar.periluneAltitude < 0);
    } else if (tel.altitude > 20_000) {
      const o = tel.orbit;
      const [apv, apu] = o.bound ? altitudeText(o.apoapsisAltitude) : ['∞', ''];
      setText(this.ap.value, apv);
      setText(this.ap.unit, apu);
      const [pev, peu] = altitudeText(Math.max(o.periapsisAltitude, -6_371_000));
      setText(this.pe.value, pev);
      setText(this.pe.unit, peu);
      toggleClass(this.pe.value, 'warn', o.periapsisAltitude < 0);
    }

    // Engine.
    setText(this.engStatus, t(`engine.${tel.engineStatus}` as TranslationKey));
    toggleClass(this.engStatus, 'crit', tel.engineStatus === 'failed' || tel.engineStatus === 'flameout');
    setText(this.twr, `${t('hud.twr')} ${formatNumber(tel.twr, 2)}`);
    setText(this.engTemp, `${formatNumber(tel.engineTemp, 0)} °C · ${t('hud.health')} ${formatNumber(tel.engineHealth * 100, 0)}%`);
    const warnT = CONFIG.engine.warningTempC;
    toggleClass(this.engTemp, 'crit', tel.engineTemp > warnT);
    toggleClass(this.engTemp, 'warn', tel.engineTemp > warnT - 80 && tel.engineTemp <= warnT);
    this.tempBar.style.width = `${clamp(tel.engineTemp / 1100, 0, 1) * 100}%`;
    this.tempBar.style.background = tel.engineTemp > warnT ? 'var(--danger)' : 'var(--accent-2)';
    this.healthBar.style.width = `${tel.engineHealth * 100}%`;
    this.healthBar.style.background = tel.engineHealth < 0.4 ? 'var(--danger)' : 'var(--ok)';

    tel.stages.forEach((s, i) => {
      const tk = this.tanks[i];
      if (!tk) return;
      tk.fill.style.height = `${s.fraction * 100}%`;
      toggleClass(tk.tank, 'active', s.active);
      toggleClass(tk.tank, 'gone', !s.active && s.fraction === 0 && (tel.activeStage ?? 99) > s.index);
    });

    // Throttle.
    const thr = tel.throttle;
    this.fill.style.height = `${thr * 100}%`;
    this.thumb.style.bottom = `calc(${thr * 100}% - 2px)`;
    this.actual.style.height = `${tel.engineLevel * 100}%`;
    setText(this.pct, `${Math.round(thr * 100)}%`);
    const showLift = ctx.liftThrottle !== null && ctx.liftThrottle <= 1 && preLaunch;
    toggleClass(this.liftLine, 'hidden', !showLift);
    if (showLift) this.liftLine.style.bottom = `${ctx.liftThrottle! * 100}%`;

    // Context-dependent controls.
    toggleClass(this.stageBtn, 'hidden', !inFlight);
    toggleClass(this.pitchRow, 'hidden', !inFlight);
    this.stageBtn.disabled = !tel.canStage;
    toggleClass(this.stageBtn, 'ready', tel.canStage && tel.activeStageEmpty);
    toggleClass(this.autoBtn, 'selected', tel.guidance === 'program');
    setText(
      this.camBtn,
      `${t('control.camera')} · ${t(ctx.cameraMode === 'cockpit' ? 'control.cameraCockpit' : 'control.cameraExternal')}`,
    );

    toggleClass(this.countdown, 'hidden', phase !== 'countdown');
    if (phase === 'countdown') setText(this.countdown, String(Math.max(0, Math.ceil(tel.countdownT))));
    toggleClass(this.checklist, 'hidden', phase !== 'prep');
    if (phase === 'prep') this.renderChecklist(tel);
    toggleClass(this.goBtn, 'hidden', phase !== 'ready');
    const warp = ctx.warp ?? 1;
    setText(this.warpBtn, t('warp.label', { x: warp }));
    toggleClass(this.warpBtn, 'selected', warp > 1);
    const auto = ctx.missionAuto ?? 'off';
    toggleClass(this.autoGoBtn, 'hidden', !(phase === 'ready' || phase === 'prep') || auto !== 'off');
    toggleClass(this.missionBtn, 'selected', auto !== 'off');
    setText(this.missionBtn, t(auto !== 'off' ? 'control.missionAutoOn' : 'control.missionAuto'));

    toggleClass(this.abortBtn, 'hidden', !(phase === 'countdown' || phase === 'released'));
    const failed = inFlight && tel.engineStatus === 'failed';
    toggleClass(this.repairBtn, 'hidden', !failed);
    if (failed) {
      const hot = tel.engineTemp > CONFIG.engine.repairMaxTempC;
      this.repairBtn.disabled = hot;
      setText(this.repairBtn, hot ? t('control.repairEngineCooling', { temp: formatNumber(tel.engineTemp, 0) }) : t('control.repairEngine'));
    }
    const showHint = phase === 'ready' || phase === 'countdown' || phase === 'released';
    toggleClass(this.twrHint, 'hidden', !showHint);
    if (showHint) {
      setText(this.twrHint, `${t('hud.twr')}: ${formatNumber(ctx.padTwr, 2)}`);
      toggleClass(this.twrHint, 'crit', ctx.padTwr < 1);
    }

    toggleClass(this.fpsEl, 'hidden', !ctx.fps);
    if (ctx.fps) setText(this.fpsEl, ctx.fps);
  }

  private renderChecklist(tel: Telemetry): void {
    const steps: { id: Telemetry['prepStep']; key: TranslationKey }[] = [
      { id: 'fueling', key: 'prep.fueling' },
      { id: 'systems', key: 'prep.systems' },
      { id: 'armRetract', key: 'prep.armRetract' },
    ];
    const order = ['fueling', 'systems', 'armRetract', 'done'];
    const cur = order.indexOf(tel.prepStep);
    const rows = steps.map((s, i) => {
      const state = i < cur ? 'done' : i === cur ? 'active' : '';
      const right = i < cur ? '✓' : i === cur ? `${Math.round(tel.prepProgress * 100)}%` : '';
      return el('div', { class: state }, [el('span', { text: t(s.key) }), el('span', { class: 'num', text: right })]);
    });
    this.checklist.replaceChildren(...rows);
  }
}
