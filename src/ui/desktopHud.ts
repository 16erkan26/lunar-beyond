import { formatNumber, t, type TranslationKey } from '../i18n/i18n';
import type { Telemetry } from '../mission/simulation';
import type { VoyageTelemetry } from '../mission/voyage';
import { MOON_RADIUS } from '../physics/constants';
import { button, el, setText, toggleClass } from './dom';
import { OrbitMapView, type MapMode, type P2 } from './orbitMap';
import { tip } from './tooltip';

export { conicPoints, type P2 } from './orbitMap';

export interface DesktopHudFrame {
  tel: Telemetry;
  voyage: VoyageTelemetry | null;
  /** Vehicle state, Earth-centred inertial (m, m/s). */
  r: P2;
  v: P2;
  moon: P2;
  moonV: P2;
}

interface Row {
  value: HTMLElement;
}

/**
 * PC-only HUD additions (separate layout, not a scaled copy of the phone HUD): a detailed
 * telemetry panel and an orbit / navigation map drawn from the simulation state.
 */
export class DesktopHud {
  readonly root: HTMLElement;
  private readonly rows = new Map<string, Row>();
  private readonly canvas = el('canvas', { class: 'orbit-map' }) as HTMLCanvasElement;
  private readonly mapLabel = el('div', { class: 'map-label' });
  private mode: MapMode = 'auto';
  private readonly map = new OrbitMapView();
  private timer = 0;
  private readonly modeBtns: Record<MapMode, HTMLButtonElement>;

  constructor() {
    const tele = el('div', { class: 'desk-panel tele' }, [el('div', { class: 'desk-title', text: t('dhud.telemetry') })]);
    const add = (id: string, label: TranslationKey, tipKey: TranslationKey) => {
      const value = el('span', { class: 'num' });
      const row = el('div', { class: 'desk-row' }, [el('span', { class: 'k', text: t(label) }), value]);
      tip(row, t(tipKey));
      tele.append(row);
      this.rows.set(id, { value });
    };
    add('alt', 'dhud.alt', 'dhud.tip.alt');
    add('spd', 'dhud.spd', 'dhud.tip.spd');
    add('vs', 'dhud.vs', 'dhud.tip.vs');
    add('hs', 'dhud.hs', 'dhud.tip.hs');
    add('acc', 'dhud.acc', 'dhud.tip.acc');
    add('q', 'dhud.q', 'dhud.tip.q');
    add('mass', 'dhud.mass', 'dhud.tip.mass');
    add('thr', 'dhud.thrust', 'dhud.tip.thrust');
    add('dv', 'dhud.dv', 'dhud.tip.dv');
    add('ap', 'dhud.ap', 'dhud.tip.ap');
    add('pe', 'dhud.pe', 'dhud.tip.pe');
    add('ecc', 'dhud.ecc', 'dhud.tip.ecc');
    add('moon', 'dhud.moonDist', 'dhud.tip.moonDist');
    add('eng', 'dhud.engine', 'dhud.tip.engine');
    add('pwr', 'dhud.power', 'dhud.tip.power');
    add('ls', 'dhud.life', 'dhud.tip.life');

    this.modeBtns = {
      auto: button(t('dhud.map.auto'), () => this.setMode('auto'), 'mini'),
      earth: button(t('dhud.map.earth'), () => this.setMode('earth'), 'mini'),
      moon: button(t('dhud.map.moon'), () => this.setMode('moon'), 'mini'),
    };
    tip(this.modeBtns.auto, t('dhud.tip.mapAuto'));
    tip(this.modeBtns.earth, t('dhud.tip.mapEarth'));
    tip(this.modeBtns.moon, t('dhud.tip.mapMoon'));
    this.modeBtns.auto.classList.add('selected');
    const map = el('div', { class: 'desk-panel map' }, [
      el('div', { class: 'desk-title' }, [
        el('span', { text: t('dhud.map') }),
        el('span', { class: 'map-modes' }, [this.modeBtns.auto, this.modeBtns.earth, this.modeBtns.moon]),
      ]),
      this.canvas,
      this.mapLabel,
    ]);
    tip(this.canvas, t('dhud.tip.map'));
    this.root = el('div', { class: 'desk-hud' }, [tele, map]);
  }

  private setMode(m: MapMode): void {
    this.mode = m;
    for (const [k, b] of Object.entries(this.modeBtns)) toggleClass(b, 'selected', k === m);
    this.timer = 0;
  }

  private set(id: string, text: string, warn = false): void {
    const r = this.rows.get(id);
    if (!r) return;
    setText(r.value, text);
    toggleClass(r.value, 'warn', warn);
  }

  update(dt: number, f: DesktopHudFrame): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.2;
    const { tel, voyage } = f;
    const lunar = voyage?.lunarOrbit ?? null;
    const km = (m: number) => (Math.abs(m) >= 10_000 ? `${formatNumber(m / 1000, 1)} km` : `${formatNumber(m, 0)} m`);
    this.set('alt', km(lunar ? lunar.altitude : tel.altitude));
    this.set('spd', `${formatNumber(lunar ? lunar.speed : tel.speed, 0)} m/s`);
    this.set('vs', `${formatNumber(lunar ? lunar.radialSpeed : tel.verticalSpeed, 1)} m/s`);
    const hs = lunar ? Math.sqrt(Math.max(0, lunar.speed ** 2 - lunar.radialSpeed ** 2)) : tel.horizontalSpeed;
    this.set('hs', `${formatNumber(hs, 0)} m/s`);
    this.set('acc', `${formatNumber(tel.gForce / 9.80665, 2)} g`);
    this.set('q', `${formatNumber(tel.dynamicPressure / 1000, 1)} kPa`, tel.dynamicPressure > 30_000);
    this.set('mass', `${formatNumber(tel.mass / 1000, 1)} t`);
    this.set('thr', `${formatNumber(tel.thrust / 1000, 0)} kN · ${formatNumber(tel.throttle * 100, 0)}% · ${t('hud.twr')} ${formatNumber(tel.twr, 2)}`);
    this.set('dv', voyage ? `${formatNumber(voyage.stageDv, 0)} m/s` : '—');
    if (lunar) {
      this.set('ap', lunar.bound ? km(lunar.apoluneAltitude) : '∞');
      this.set('pe', km(lunar.periluneAltitude), lunar.periluneAltitude < 0);
    } else {
      this.set('ap', tel.orbit.bound ? km(tel.orbit.apoapsisAltitude) : '∞');
      this.set('pe', km(tel.orbit.periapsisAltitude), tel.orbit.periapsisAltitude < 0 && tel.altitude > 20_000);
    }
    // Around the Moon: eccentricity of the lunar orbit from its apsides.
    const ecc = lunar
      ? lunar.bound
        ? (lunar.apoluneAltitude - lunar.periluneAltitude) / (lunar.apoluneAltitude + lunar.periluneAltitude + 2 * MOON_RADIUS)
        : 1
      : tel.orbit.eccentricity;
    this.set('ecc', lunar && !lunar.bound ? '≥ 1' : formatNumber(ecc, 3));
    this.set('moon', voyage ? km(voyage.moonDistance) : '—');
    this.set(
      'eng',
      `${t(`engine.${tel.engineStatus}` as TranslationKey)} · ${formatNumber(tel.engineTemp, 0)} °C · ${formatNumber(tel.engineHealth * 100, 0)}%`,
      tel.engineHealth < 0.6,
    );
    const s = tel.systems;
    this.set('pwr', `${formatNumber(s.batteryFraction * 100, 0)}% · ${formatNumber(s.solarKW, 1)}/${formatNumber(s.loadKW, 1)} kW`, s.batteryFraction < 0.25);
    this.set('ls', `O₂ ${formatNumber(s.o2Kg, 0)} kg · ${formatNumber(s.pressureKPa, 0)} kPa · ${formatNumber(s.coolantC, 0)} °C`, s.fault !== 'none');
    this.drawMap(f);
  }

  private drawMap(f: DesktopHudFrame): void {
    setText(this.mapLabel, this.map.draw(this.canvas, f, this.mode));
  }
}
