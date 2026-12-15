import { formatNumber, t, type TranslationKey } from '../i18n/i18n';
import type { InputManager } from '../input/inputManager';
import type { Telemetry } from '../mission/simulation';
import type { VoyageTelemetry } from '../mission/voyage';
import { button, el, setText, toggleClass } from './dom';
import { keyBadge } from './keyLabels';
import { formatDistance, formatDuration, formatMass, formatMet, formatSpeed } from './format';

const DEG = 180 / Math.PI;

/**
 * Burn guidance widget: target-vector dial (target marker fixed at the top, the ship's
 * nose needle rotated by the attitude error), Δv to go, propellant cost, TLI countdown,
 * and the FIRE / CUT buttons. Shown in flight and inside the ship.
 */
export class BurnWidget {
  readonly root: HTMLElement;
  private readonly title = el('div', { class: 'label' });
  private readonly status = el('div', { class: 'bw-status' });
  private readonly needle = el('i', { class: 'needle' });
  private readonly err = el('div', { class: 'num bw-err' });
  private readonly dv = el('div', { class: 'num' });
  private readonly cost = el('div', { class: 'num' });
  private readonly progress = el('i');
  private readonly fireBtn: HTMLButtonElement;
  private readonly cutBtn: HTMLButtonElement;

  constructor(input: InputManager) {
    this.fireBtn = keyBadge(button(t('control.burn'), () => input.trigger('burn'), 'primary bw-fire'), 'flight', 'burn');
    this.cutBtn = keyBadge(button(t('control.cutoff'), () => input.trigger('cutoff'), 'danger bw-cut'), 'flight', 'cutoff');
    const dial = el('div', { class: 'bw-dial' }, [el('b', { class: 'target' }), this.needle]);
    this.root = el('div', { class: 'box burn-widget hidden' }, [
      this.title,
      this.status,
      el('div', { class: 'bw-row' }, [
        dial,
        el('div', { class: 'bw-data' }, [
          el('div', { class: 'label', text: t('burn.attitude') }),
          this.err,
          el('div', { class: 'label', text: t('burn.remaining') }),
          this.dv,
          el('div', { class: 'label', text: t('burn.cost') }),
          this.cost,
        ]),
      ]),
      el('div', { class: 'bar' }, [this.progress]),
      el('div', { class: 'bw-buttons' }, [this.fireBtn, this.cutBtn]),
    ]);
  }

  update(v: VoyageTelemetry, tel: Telemetry, armed: boolean): void {
    const b = v.burn;
    const tliPending = v.phase === 'parkingOrbit' || v.phase === 'tliBurn';
    const loiPending = b?.kind === 'loi' && (v.phase === 'loiCoast' || v.phase === 'loiBurn' || v.phase === 'arrived');
    const show = b !== null && (tliPending || v.correctionPending || loiPending);
    toggleClass(this.root, 'hidden', !show);
    if (!b || !show) return;
    setText(
      this.title,
      b.kind === 'tli' ? t('burn.tli') : b.kind === 'loi' ? t('burn.loi') : t('burn.correction', { n: v.correctionsDone + 1 }),
    );
    const burning = tel.engineStatus === 'running' || tel.engineStatus === 'igniting';
    let status = '';
    if (burning) status = '';
    else if (b.kind === 'tli' && v.tli && v.tli.timeToIgnition > 1) {
      status = `${t('burn.window', { time: formatMet(v.tli.timeToIgnition) })}${armed ? ` · ${t('burn.waiting')}` : ''}`;
    } else if (b.kind === 'loi' && v.loi && v.loi.timeToIgnition > 1) {
      status = `${t('burn.window', { time: formatMet(v.loi.timeToIgnition) })}${armed ? ` · ${t('burn.waiting')}` : ''}`;
    } else if (armed) status = t('burn.armed');
    else if (b.kind === 'tli') status = t('burn.windowNow');
    setText(this.status, status);
    this.needle.style.transform = `rotate(${(-b.attitudeError * DEG).toFixed(1)}deg)`;
    setText(this.err, `${formatNumber(b.attitudeError * DEG, 1)}°`);
    toggleClass(this.err, 'warn', Math.abs(b.attitudeError) > 0.0087);
    setText(this.dv, `${formatNumber(b.remaining, 1)} m/s`);
    setText(this.cost, formatMass(b.propellantCost));
    const frac = b.kind === 'tli' ? v.tliProgress : b.total > 0 ? 1 - b.remaining / b.total : 0;
    this.progress.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    toggleClass(this.fireBtn, 'hidden', burning || armed || tel.engineStatus === 'failed');
    toggleClass(this.cutBtn, 'hidden', !burning && !armed);
  }
}

/** Compact voyage line under the HUD clock: distance to the Moon and ETA. */
export function voyageSummary(v: VoyageTelemetry): string {
  if (v.phase === 'ascent' || v.phase === 'parkingOrbit') return '';
  if (v.lunarOrbit && v.lunarOrbit.bound && (v.phase === 'lunarOrbit' || v.phase === 'loiBurn')) {
    return `${t('nav.perilune2')} ${formatDistance(v.lunarOrbit.periluneAltitude)} · ${t('nav.apolune')} ${formatDistance(v.lunarOrbit.apoluneAltitude)}`;
  }
  if (v.phase === 'descent' || v.phase === 'landed' || v.phase === 'lost') return '';
  const eta = v.eta !== null ? ` · ${t('hud.eta')} ${formatDuration(v.eta)}` : '';
  return `${t('hud.moon')} ${formatDistance(v.moonDistance)}${eta}`;
}

function row(labelKey: TranslationKey): { root: HTMLElement; value: HTMLElement } {
  const value = el('span', { class: 'num' });
  return { root: el('div', { class: 'nrow' }, [el('span', { text: t(labelKey) }), value]), value };
}

/**
 * NAV / TELEMETRİ panel: navigation (distances, ETA, speeds, deviation, fuel, Δv) and
 * ship systems telemetry, plus the lunar-approach checklist.
 */
export class NavPanel {
  readonly root: HTMLElement;
  private readonly nav = {
    moon: row('nav.moonDistance'),
    earth: row('nav.earthDistance'),
    eta: row('nav.eta'),
    speed: row('nav.speed'),
    moonSpeed: row('nav.moonSpeed'),
    deviation: row('nav.deviation'),
    perilune: row('nav.perilune'),
    corrections: row('nav.corrections'),
    fuel: row('nav.fuel'),
    dv: row('nav.dv'),
    loi: row('nav.loi'),
  };
  private readonly tel = {
    met: row('tel.met'),
    power: row('tel.power'),
    solar: row('tel.solar'),
    o2: row('tel.o2'),
    pressure: row('tel.pressure'),
    coolant: row('tel.coolant'),
    cabin: row('tel.cabin'),
    engine: row('tel.engine'),
  };
  private readonly alerts = el('div', { class: 'alerts' });
  private readonly checklist = el('div', { class: 'nchecklist' });
  private readonly phase = el('div', { class: 'nphase' });

  constructor(onClose: () => void, onSystemsTest: () => void) {
    const testBtn = button(t('control.systemsTest'), onSystemsTest);
    this.root = el('div', { class: 'overlay nav-overlay interactive' }, [
      el('div', { class: 'panel nav-panel' }, [
        el('div', { class: 'nav-head' }, [el('h2', { text: `${t('nav.title')} · ${t('nav.telemetry')}` }), button(t('nav.close'), onClose)]),
        this.phase,
        el('div', { class: 'nav-cols' }, [
          el('div', {}, [...Object.values(this.nav).map((r) => r.root)]),
          el('div', {}, [
            ...Object.values(this.tel).map((r) => r.root),
            el('div', { class: 'label', text: t('tel.alerts') }),
            this.alerts,
          ]),
        ]),
        el('div', { class: 'label', text: t('nav.checklist') }),
        this.checklist,
        el('div', { class: 'actions' }, [testBtn]),
      ]),
    ]);
  }

  update(v: VoyageTelemetry, tel: Telemetry): void {
    setText(this.phase, t(`voyage.${v.phase}`));
    const n = this.nav;
    const coasting = v.phase !== 'ascent' && v.phase !== 'parkingOrbit';
    setText(n.moon.value, formatDistance(v.moonDistance));
    setText(n.earth.value, formatDistance(v.earthDistance));
    setText(n.eta.value, v.eta !== null ? formatDuration(v.eta) : coasting ? '—' : t('nav.notYet'));
    setText(n.speed.value, formatSpeed(tel.speed));
    setText(n.moonSpeed.value, formatSpeed(v.moonRelSpeed));
    const p = v.prediction;
    if (p && p.encounter) {
      setText(n.deviation.value, formatDistance(Math.abs(p.deviation)));
      setText(n.perilune.value, formatDistance(p.periluneAltitude));
    } else {
      setText(n.deviation.value, coasting ? t('nav.noEncounter') : t('nav.notYet'));
      setText(n.perilune.value, '—');
    }
    toggleClass(n.deviation.value, 'warn', v.correctionPending);
    setText(n.corrections.value, String(v.correctionsDone));
    const fuel = tel.stages.find((s) => s.index === tel.activeStage);
    setText(n.fuel.value, fuel ? `${Math.round(fuel.fraction * 100)}%` : '—');
    setText(n.dv.value, formatSpeed(v.stageDv));
    setText(n.loi.value, v.loiDv !== null ? formatSpeed(v.loiDv) : '—');
    toggleClass(n.loi.value, 'crit', v.loiDv !== null && v.loiDv > v.stageDv);

    const s = tel.systems;
    const m = this.tel;
    setText(m.met.value, formatMet(tel.missionTime));
    setText(m.power.value, `${Math.round(s.batteryFraction * 100)}% · ${formatNumber(s.loadKW, 1)} kW`);
    setText(m.solar.value, `${formatNumber(s.solarKW, 1)} kW · ${t(s.sunlit ? 'tel.sunlit' : 'tel.shadow')}`);
    setText(m.o2.value, `${formatNumber(s.o2Kg, 1)} kg`);
    setText(m.pressure.value, `${formatNumber(s.pressureKPa, 1)} kPa`);
    setText(m.coolant.value, `${formatNumber(s.coolantC, 1)} °C`);
    toggleClass(m.coolant.value, 'warn', s.coolantC > 28 && s.coolantC <= 40);
    toggleClass(m.coolant.value, 'crit', s.coolantC > 40);
    setText(m.cabin.value, `${formatNumber(s.cabinC, 1)} °C`);
    setText(m.engine.value, `${Math.round(tel.engineTemp)} °C`);

    const alerts = activeAlerts(v, tel);
    this.alerts.replaceChildren(
      ...(alerts.length ? alerts.map((a) => el('div', { class: 'crit', text: t(a) })) : [el('div', { class: 'ok', text: t('tel.noAlerts') })]),
    );

    const c = v.checklist;
    const item = (key: TranslationKey, state: TranslationKey, ok: boolean) =>
      el('div', { class: `nrow ${ok ? 'ok' : ''}` }, [el('span', { text: t(key) }), el('span', { text: t(state) })]);
    const fuelState: TranslationKey = c.fuel ? (c.fuelSufficient ? 'check.sufficient' : 'check.insufficient') : 'check.pending';
    this.checklist.replaceChildren(
      item('check.systems', `check.${c.systems}` as TranslationKey, c.systems === 'passed'),
      item('check.attitude', c.attitude ? 'check.passed' : 'check.pending', c.attitude),
      item('check.fuel', fuelState, c.fuel && c.fuelSufficient === true),
    );
  }
}

/** Alert keys currently relevant (shared by the panel and the HUD banners). */
export function activeAlerts(v: VoyageTelemetry, tel: Telemetry): TranslationKey[] {
  const s = tel.systems;
  const out: TranslationKey[] = [];
  if (s.fault !== 'none') out.push(s.critical ? 'alert.coolantCrit' : 'alert.coolant');
  if (s.batteryFraction < 0.2) out.push('alert.power');
  if (s.o2Fraction < 0.2) out.push('alert.o2');
  if (v.correctionPending) out.push('alert.correction');
  if (tel.engineTemp > 900) out.push('alert.engineTemp');
  return out;
}

/** First-time tutorial card for a control context. */
export function tutorialCard(titleKey: TranslationKey, bodyKey: TranslationKey, onOk: () => void): HTMLElement {
  return el('div', { class: 'overlay interactive tutorial-overlay' }, [
    el('div', { class: 'panel center tutorial' }, [
      el('h2', { text: t(titleKey) }),
      el('p', { text: t(bodyKey) }),
      el('div', { class: 'actions' }, [button(t('tut.ok'), onOk, 'primary')]),
    ]),
  ]);
}
