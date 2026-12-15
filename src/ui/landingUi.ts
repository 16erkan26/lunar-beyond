import { clamp } from '../core/math';
import { formatNumber, t, type TranslationKey } from '../i18n/i18n';
import type { InputManager } from '../input/inputManager';
import type { LandingSite } from '../lunar/landingSites';
import type { ApMode } from '../lunar/landingAutopilot';
import type { LanderOutcome, LanderTelemetry } from '../lunar/landerSim';
import type { LandingMethod } from '../mission/events';
import { hintBar, keyBadge } from './keyLabels';
import { button, el, setText, toggleClass, capturePointer } from './dom';
import { formatMet } from './format';
import { Joystick } from './interiorHud';

const DEG = 180 / Math.PI;
/** Vertical-speed bands (m/s, descending): green safe, amber hard, red crash. */
export const VS_SAFE = 2;
export const VS_HARD = 3.2;
const VS_RANGE = 12;

// ---------------------------------------------------------------- site selection

/** Landing-site choice with terrain/lighting data and the landing method. */
export function buildSitePanel(sites: LandingSite[], onStart: (site: number, method: LandingMethod) => void, onClose: () => void): HTMLElement {
  let chosen = 0;
  let method: LandingMethod = 'auto';
  const cards = sites.map((s, i) => {
    const rocks = s.rockCover < 0.005 ? 'site.rocksLow' : s.rockCover < 0.012 ? 'site.rocksMid' : 'site.rocksHigh';
    const diffKey = `site.${s.difficulty}` as TranslationKey;
    const card = button('', () => select(i), `site-card ${s.difficulty}`);
    card.append(
      el('b', { text: t(s.nameKey) }),
      el('span', { class: `diff ${s.difficulty}`, text: t(diffKey) }),
      el('div', { class: 'site-rows' }, [
        siteRow('site.slope', `${formatNumber(s.terrain.slope * DEG, 0)}°`),
        siteRow('site.rocks', `${t(rocks as TranslationKey)} (${formatNumber(s.rockCover * 100, 1)}%)`),
        siteRow('site.sun', `${formatNumber(s.sunElevation * DEG, 0)}°`),
        siteRow('site.earth', `${formatNumber(s.earthElevation * DEG, 0)}°`),
        siteRow('site.pad', `${formatNumber(s.terrain.padRadius * 2, 0)} m`),
      ]),
    );
    return card;
  });
  const select = (i: number) => {
    chosen = i;
    cards.forEach((c, k) => toggleClass(c, 'selected', k === i));
  };
  select(0);
  const manualBtn = button(t('site.manual'), () => setMethod('manual'), 'method');
  const autoBtn = button(t('site.auto'), () => setMethod('auto'), 'method');
  const desc = el('div', { class: 'note' });
  const setMethod = (m: LandingMethod) => {
    method = m;
    toggleClass(manualBtn, 'selected', m === 'manual');
    toggleClass(autoBtn, 'selected', m === 'auto');
    setText(desc, t(m === 'manual' ? 'site.manualDesc' : 'site.autoDesc'));
  };
  setMethod('auto');
  return el('div', { class: 'overlay' }, [
    el('div', { class: 'panel site-panel' }, [
      el('h2', { text: t('site.title') }),
      el('div', { class: 'site-cards' }, cards),
      el('div', { class: 'label', text: t('site.method') }),
      el('div', { class: 'choices' }, [autoBtn, manualBtn]),
      desc,
      el('div', { class: 'actions' }, [button(t('site.later'), onClose), button(t('site.start'), () => onStart(chosen, method), 'primary')]),
    ]),
  ]);
}

function siteRow(key: TranslationKey, value: string): HTMLElement {
  return el('div', { class: 'nrow' }, [el('span', { text: t(key) }), el('span', { class: 'num', text: value })]);
}

// ---------------------------------------------------------------- landing HUD

export interface LandingHudState {
  tel: LanderTelemetry;
  met: number;
  apMode: ApMode | null;
  timeScale: number;
  /** Player time acceleration (1 = normal). */
  warp: number;
  manualThrottle: number;
  dust: number;
  canEva: boolean;
  fps: string | null;
}

function cell(label: TranslationKey): { root: HTMLElement; value: HTMLElement; unit: HTMLElement } {
  const value = el('span', { class: 'value num' });
  const unit = el('span', { class: 'unit' });
  return { root: el('div', { class: 'box cell' }, [el('div', { class: 'label', text: t(label) }), el('div', {}, [value, unit])]), value, unit };
}

/**
 * Landing HUD: every value comes from the lander telemetry. Left: throttle slider and
 * the vertical-speed tape with the safe band; centre-bottom: horizontal velocity vector;
 * right: attitude stick, yaw, gear, attitude hold and control handover.
 */
export class LandingHud {
  readonly root: HTMLElement;
  private readonly met = el('div', { class: 'met num' });
  private readonly phase = el('div', { class: 'phase' });
  private readonly mode = el('div', { class: 'label' });
  private readonly alt = cell('land.alt');
  private readonly vs = cell('land.vs');
  private readonly hs = cell('land.hs');
  private readonly fuel = cell('land.fuel');
  private readonly tilt = cell('land.tilt');
  private readonly tgt = cell('land.target');
  private readonly vsMarker = el('div', { class: 'vs-marker' });
  private readonly vsValue = el('div', { class: 'vs-value num' });
  private readonly vector = el('i', { class: 'hv-arrow' });
  private readonly vecDot = el('b', { class: 'hv-target' });
  private readonly hvText = el('div', { class: 'hv-text num' });
  private readonly track = el('div', { class: 'track interactive' });
  private readonly fill = el('div', { class: 'fill' });
  private readonly actual = el('div', { class: 'actual' });
  private readonly thumb = el('div', { class: 'thumb' });
  private readonly pct = el('div', { class: 'pct num' });
  private readonly gearBtn: HTMLButtonElement;
  private readonly sasBtn: HTMLButtonElement;
  private readonly ctrlBtn: HTMLButtonElement;
  private readonly warpBtn: HTMLButtonElement;
  private readonly evaBtn: HTMLButtonElement;
  private readonly flightControls: HTMLElement;
  private readonly veil = el('div', { class: 'dust-veil' });
  private readonly fpsEl = el('div', { class: 'fps num' });
  private readonly contactLamp = el('div', { class: 'contact-lamp', text: t('land.contact') });
  private manual = false;

  constructor(
    private readonly input: InputManager,
    onPause: () => void,
    onEva: () => void,
  ) {
    // Throttle slider (absolute), same look as the flight HUD.
    this.track.append(this.fill, this.actual, this.thumb, this.pct, el('div', { class: 'tlabel', text: t('land.throttle') }));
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
      el('div', { class: 'row' }, [keyBadge(button(t('control.max'), () => input.trigger('throttleMax')), 'lander', 'throttleMax'), keyBadge(button(t('control.cut'), () => input.trigger('throttleCut')), 'lander', 'throttleCut')]),
    ]);

    // Vertical-speed tape (range −12..+12 m/s; bands below zero).
    const tape = el('div', { class: 'vs-tape' }, [
      el('div', { class: 'band red' }),
      el('div', { class: 'band amber' }),
      el('div', { class: 'band green' }),
      el('div', { class: 'zero' }),
      this.vsMarker,
      this.vsValue,
    ]);
    placeBand(tape.children[0] as HTMLElement, -VS_RANGE, -VS_HARD);
    placeBand(tape.children[1] as HTMLElement, -VS_HARD, -VS_SAFE);
    placeBand(tape.children[2] as HTMLElement, -VS_SAFE, VS_SAFE);

    // Horizontal velocity vector (north up), with the target direction.
    const hv = el('div', { class: 'hv' }, [el('div', { class: 'hv-ring' }), el('div', { class: 'hv-ring inner' }), this.vector, this.vecDot, this.hvText]);

    // Right side.
    const joy = new Joystick(input);
    joy.root.classList.add('lander-stick');
    const hold = (label: string, value: number) => {
      const b = button(label, () => undefined, 'yaw');
      const release = () => input.setTouchUp(0);
      b.addEventListener('pointerdown', (e) => {
        capturePointer(b, e.pointerId);
        input.setTouchUp(value);
      });
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('lostpointercapture', release);
      return b;
    };
    this.gearBtn = keyBadge(button(t('land.gear'), () => input.trigger('gear'), 'gear-btn'), 'lander', 'gear');
    this.sasBtn = keyBadge(button(t('land.sas'), () => input.trigger('sas'), 'small'), 'lander', 'sas');
    this.ctrlBtn = keyBadge(button(t('land.takeover'), () => input.trigger('takeover'), 'primary ctrl-btn'), 'lander', 'takeover');
    this.evaBtn = button(t('eva.start'), onEva, 'primary eva-btn hidden');
    this.warpBtn = keyBadge(button(t('warp.label', { x: 1 }), () => input.trigger('timeWarp'), 'small'), 'lander', 'timeWarp');
    this.flightControls = el('div', { class: 'lander-controls' }, [
      el('div', { class: 'row' }, [hold(t('land.yawLeft'), -1), hold(t('land.yawRight'), 1)]),
      el('div', { class: 'row' }, [this.sasBtn, this.gearBtn]),
    ]);
    const pauseBtn = button('II', onPause, 'pause-btn');
    pauseBtn.setAttribute('aria-label', t('control.pause'));

    this.root = el('div', { class: 'hud landing-hud' }, [
      this.veil,
      el('div', { class: 'tl' }, [el('div', { class: 'box' }, [this.met, this.phase, this.mode])]),
      el('div', { class: 'tr' }, [this.alt.root, this.vs.root, this.hs.root, this.fuel.root, this.tilt.root, this.tgt.root]),
      pauseBtn,
      throttle,
      tape,
      hv,
      this.contactLamp,
      joy.root,
      this.flightControls,
      el('div', { class: 'lander-top' }, [
        this.ctrlBtn,
        this.warpBtn,
        keyBadge(button(t('control.camera'), () => input.trigger('toggleCamera'), 'small'), 'lander', 'toggleCamera'),
        keyBadge(button(t('control.interior'), () => input.trigger('toggleInterior'), 'small'), 'lander', 'toggleInterior'),
      ]),
      this.evaBtn,
      hintBar('lander'),
      this.fpsEl,
    ]);
  }

  update(s: LandingHudState): void {
    const tel = s.tel;
    setText(this.met, `T+${formatMet(s.met)}`);
    const flying = tel.phase === 'flight';
    setText(this.warpBtn, t('warp.label', { x: s.warp }));
    toggleClass(this.warpBtn, 'selected', s.warp > 1);
    toggleClass(this.warpBtn, 'hidden', !flying);
    const phaseKey: TranslationKey =
      tel.phase === 'flight'
        ? s.apMode && tel.control === 'auto'
          ? (`land.ap.${s.apMode}` as TranslationKey)
          : 'voyage.descent'
        : tel.outcome
          ? (`outcome.${tel.outcome}` as TranslationKey)
          : 'voyage.landed';
    setText(this.phase, t(phaseKey));
    const warp = s.timeScale > 1.01 ? ` · ${t('land.timeWarp', { x: Math.round(s.timeScale) })}` : '';
    setText(this.mode, `${t(tel.control === 'auto' ? 'land.modeAuto' : 'land.modeManual')}${tel.sas ? ` · ${t('land.sas')}` : ''}${warp}`);

    const [av, au] = tel.altitude < 10_000 ? [formatNumber(Math.max(0, tel.altitude), 0), 'm'] : [formatNumber(tel.altitude / 1000, 1), 'km'];
    setText(this.alt.value, av);
    setText(this.alt.unit, au);
    setText(this.vs.value, formatNumber(tel.verticalSpeed, 1));
    setText(this.vs.unit, 'm/s');
    const vsBand = -tel.verticalSpeed > VS_HARD ? 'crit' : -tel.verticalSpeed > VS_SAFE ? 'warn' : '';
    toggleClass(this.vs.value, 'crit', vsBand === 'crit' && tel.altitude < 300);
    toggleClass(this.vs.value, 'warn', vsBand === 'warn' && tel.altitude < 300);
    setText(this.hs.value, tel.horizontalSpeed < 100 ? formatNumber(tel.horizontalSpeed, 1) : formatNumber(tel.horizontalSpeed, 0));
    setText(this.hs.unit, 'm/s');
    toggleClass(this.hs.value, 'warn', tel.horizontalSpeed > 1.5 && tel.altitude < 100);
    setText(this.fuel.value, formatNumber(tel.fuelFraction * 100, 0));
    setText(this.fuel.unit, `% · ${formatNumber(tel.deltaV, 0)} m/s`);
    toggleClass(this.fuel.value, 'crit', tel.fuelFraction < 0.05);
    toggleClass(this.fuel.value, 'warn', tel.fuelFraction < 0.12);
    setText(this.tilt.value, formatNumber(tel.tiltDeg, 0));
    setText(this.tilt.unit, '°');
    toggleClass(this.tilt.value, 'warn', tel.tiltDeg > 10 && tel.altitude < 50);
    const d = tel.distanceToSite;
    setText(this.tgt.value, d < 10_000 ? formatNumber(d, 0) : formatNumber(d / 1000, 1));
    setText(this.tgt.unit, d < 10_000 ? 'm' : 'km');

    // Vertical-speed tape marker.
    const vsc = clamp(tel.verticalSpeed, -VS_RANGE, VS_RANGE);
    this.vsMarker.style.bottom = `${((vsc + VS_RANGE) / (2 * VS_RANGE)) * 100}%`;
    this.vsValue.style.bottom = this.vsMarker.style.bottom;
    setText(this.vsValue, formatNumber(tel.verticalSpeed, 1));
    this.vsMarker.className = `vs-marker ${vsBand}`;

    // Horizontal vector: length ∝ speed (10 m/s = ring), north up.
    const hsp = tel.horizontalSpeed;
    const len = Math.min(1, hsp / 10) * 46;
    const ang = Math.atan2(tel.hEast, tel.hNorth);
    this.vector.style.height = `${len.toFixed(1)}px`;
    this.vector.style.transform = `rotate(${(ang * DEG).toFixed(1)}deg)`;
    this.vector.className = `hv-arrow ${hsp > 3 ? 'crit' : hsp > 1 ? 'warn' : ''}`;
    setText(this.hvText, `${formatNumber(hsp, 1)} m/s`);
    this.vecDot.style.visibility = 'hidden';

    // Throttle.
    const thr = tel.control === 'manual' ? s.manualThrottle : tel.throttle;
    this.fill.style.height = `${thr * 100}%`;
    this.thumb.style.bottom = `calc(${thr * 100}% - 2px)`;
    this.actual.style.height = `${tel.level * 100}%`;
    setText(this.pct, `${Math.round(thr * 100)}%`);

    // Buttons.
    const gearKey: TranslationKey = tel.gear > 0.999 ? 'land.gearDown' : tel.gear < 0.001 ? 'land.gearUp' : 'land.gearMoving';
    setText(this.gearBtn, t(gearKey));
    toggleClass(this.gearBtn, 'selected', tel.gear > 0.999);
    toggleClass(this.gearBtn, 'warn', tel.gear < 0.999 && tel.altitude < 300 && flying);
    toggleClass(this.sasBtn, 'selected', tel.sas);
    this.manual = tel.control === 'manual';
    setText(this.ctrlBtn, t(this.manual ? 'land.auto' : 'land.takeover'));
    toggleClass(this.ctrlBtn, 'hidden', !flying);
    toggleClass(this.flightControls, 'hidden', !flying || !this.manual);
    toggleClass(this.root, 'manual', this.manual && flying);
    toggleClass(this.root, 'landed', !flying);
    toggleClass(this.contactLamp, 'on', tel.contact);
    toggleClass(this.evaBtn, 'hidden', !s.canEva);
    this.veil.style.opacity = (s.dust * 0.45).toFixed(2);
    setText(this.fpsEl, s.fps ?? '');
  }
}

function placeBand(b: HTMLElement, lo: number, hi: number): void {
  b.style.bottom = `${((lo + VS_RANGE) / (2 * VS_RANGE)) * 100}%`;
  b.style.height = `${((hi - lo) / (2 * VS_RANGE)) * 100}%`;
}

// ---------------------------------------------------------------- outcome

export interface OutcomeInfo {
  outcome: LanderOutcome;
  destroyed: boolean;
  vImpact: number;
  hImpact: number;
  tiltDeg: number;
  health: number;
}

/** Landing result with distinct feedback, retry from the last save and continue. */
export function buildOutcomeOverlay(o: OutcomeInfo, onRetry: () => void, onContinue: () => void): HTMLElement {
  const bodyKey: TranslationKey =
    o.outcome === 'fuelOut' ? (o.destroyed ? 'outcome.fuelOutBody' : 'outcome.fuelOutLandedBody') : (`outcome.${o.outcome}Body` as TranslationKey);
  const cls = o.outcome === 'soft' ? 'ok' : o.destroyed || o.outcome === 'tipped' ? 'crit' : 'warn';
  return el('div', { class: 'overlay' }, [
    el('div', { class: `panel center outcome ${cls}` }, [
      el('h2', { text: t(`outcome.${o.outcome}` as TranslationKey) }),
      el('p', { text: t(bodyKey) }),
      el('p', {
        class: 'note num',
        text: t('outcome.stats', {
          v: formatNumber(o.vImpact, 1),
          h: formatNumber(o.hImpact, 1),
          tilt: formatNumber(o.tiltDeg, 0),
          health: formatNumber(o.health * 100, 0),
        }),
      }),
      el('div', { class: 'actions' }, [
        button(t('outcome.retry'), onRetry, o.outcome === 'soft' ? '' : 'primary'),
        button(o.destroyed ? t('pause.mainMenu') : t('outcome.continue'), onContinue, o.outcome === 'soft' ? 'primary' : ''),
      ]),
    ]),
  ]);
}

/** Generic two-button result card (lunar escape, suit failure). */
export function buildResultCard(titleKey: TranslationKey, bodyKey: TranslationKey, onRetry: () => void, onMenu: () => void): HTMLElement {
  return el('div', { class: 'overlay' }, [
    el('div', { class: 'panel center outcome crit' }, [
      el('h2', { text: t(titleKey) }),
      el('p', { text: t(bodyKey) }),
      el('div', { class: 'actions' }, [button(t('outcome.retry'), onRetry, 'primary'), button(t('pause.mainMenu'), onMenu)]),
    ]),
  ]);
}
