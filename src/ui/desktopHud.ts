import { formatNumber, t, type TranslationKey } from '../i18n/i18n';
import type { Telemetry } from '../mission/simulation';
import type { VoyageTelemetry } from '../mission/voyage';
import { EARTH_MU, EARTH_RADIUS, MOON_MU, MOON_RADIUS } from '../physics/constants';
import { MOON_SOI } from '../physics/moonEphemeris';
import { button, el, setText, toggleClass } from './dom';
import { tip } from './tooltip';

export interface P2 {
  x: number;
  y: number;
}

/**
 * Points of the two-body conic through state (r, v) around a body with parameter mu,
 * in the orbital plane (the simulation is planar, X–Y). Hyperbolas are cut before their
 * asymptotes; every point farther than `maxR` is dropped. Pure (unit-tested).
 */
export function conicPoints(r: P2, v: P2, mu: number, maxR: number, n = 180): P2[] {
  const rm = Math.hypot(r.x, r.y);
  const v2 = v.x * v.x + v.y * v.y;
  const rv = r.x * v.x + r.y * v.y;
  const h = r.x * v.y - r.y * v.x;
  if (rm < 1 || Math.abs(h) < 1e-6) return [];
  const ex = ((v2 - mu / rm) * r.x - rv * v.x) / mu;
  const ey = ((v2 - mu / rm) * r.y - rv * v.y) / mu;
  const e = Math.hypot(ex, ey);
  const p = (h * h) / mu;
  const w = Math.atan2(ey, ex);
  const lim = e < 1 ? Math.PI : Math.acos(-1 / e) - 0.02;
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const nu = -lim + (2 * lim * i) / n;
    const den = 1 + e * Math.cos(nu);
    if (den <= 1e-6) continue;
    const rr = p / den;
    if (rr > maxR) continue;
    out.push({ x: rr * Math.cos(w + nu), y: rr * Math.sin(w + nu) });
  }
  return out;
}

export interface DesktopHudFrame {
  tel: Telemetry;
  voyage: VoyageTelemetry | null;
  /** Vehicle state, Earth-centred inertial (m, m/s). */
  r: P2;
  v: P2;
  moon: P2;
  moonV: P2;
}

type MapMode = 'auto' | 'earth' | 'moon';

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
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(120, c.clientWidth || 240);
    const cssH = Math.max(120, c.clientHeight || 240);
    if (c.width !== Math.round(cssW * dpr) || c.height !== Math.round(cssH * dpr)) {
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssW, cssH);
    const rel = { x: f.r.x - f.moon.x, y: f.r.y - f.moon.y };
    const nearMoon = Math.hypot(rel.x, rel.y) < MOON_SOI;
    const moonView = this.mode === 'moon' || (this.mode === 'auto' && nearMoon);
    const cx = cssW / 2;
    const cy = cssH / 2;
    const css = getComputedStyle(this.root);
    const accent = css.getPropertyValue('--accent').trim() || '#6fd3ff';
    const warm = css.getPropertyValue('--accent-2').trim() || '#ffb547';
    const dim = 'rgba(140,200,255,0.35)';

    if (moonView) {
      const vRel = { x: f.v.x - f.moonV.x, y: f.v.y - f.moonV.y };
      const dist = Math.hypot(rel.x, rel.y);
      const extent = Math.max(MOON_RADIUS * 2.2, Math.min(MOON_SOI, dist * 1.4));
      const k = (Math.min(cssW, cssH) / 2 - 8) / extent;
      const P = (p: P2) => [cx + p.x * k, cy - p.y * k] as const;
      this.body(g, cx, cy, MOON_RADIUS * k, '#9a9a96');
      this.path(g, conicPoints(rel, vRel, MOON_MU, MOON_SOI), P, accent);
      const [vx, vy] = P(rel);
      this.marker(g, vx, vy, warm);
      // Direction to Earth.
      const e = Math.atan2(-f.moon.y, -f.moon.x);
      g.fillStyle = dim;
      g.font = '11px system-ui, sans-serif';
      g.fillText(`→ ${t('dhud.map.earth')}`, cx + Math.cos(e) * (cssW / 2 - 40) - 14, cy - Math.sin(e) * (cssH / 2 - 14));
      setText(this.mapLabel, t('dhud.map.moonCentred', { km: formatNumber(extent / 1000, 0) }));
    } else {
      const dist = Math.hypot(f.r.x, f.r.y);
      const moonDist = Math.hypot(f.moon.x, f.moon.y);
      const farOut = f.voyage && f.voyage.phase !== 'ascent' && f.voyage.phase !== 'parkingOrbit';
      const extent = Math.max(EARTH_RADIUS * 2.5, dist * 1.25, farOut ? moonDist * 1.08 : 0);
      const k = (Math.min(cssW, cssH) / 2 - 8) / extent;
      const P = (p: P2) => [cx + p.x * k, cy - p.y * k] as const;
      if (farOut) {
        g.strokeStyle = dim;
        g.setLineDash([3, 4]);
        g.beginPath();
        g.arc(cx, cy, moonDist * k, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
        const [mx, my] = P(f.moon);
        this.body(g, mx, my, Math.max(3, MOON_RADIUS * k), '#9a9a96');
      }
      this.body(g, cx, cy, Math.max(4, EARTH_RADIUS * k), '#2f6db5');
      this.path(g, conicPoints(f.r, f.v, EARTH_MU, extent * 1.5), P, accent);
      const [vx, vy] = P(f.r);
      this.marker(g, vx, vy, warm);
      setText(this.mapLabel, t('dhud.map.earthCentred', { km: formatNumber(extent / 1000, 0) }));
    }
  }

  private body(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, Math.max(2, r), 0, Math.PI * 2);
    g.fill();
  }

  private path(g: CanvasRenderingContext2D, pts: P2[], P: (p: P2) => readonly [number, number], color: string): void {
    if (pts.length < 2) return;
    g.strokeStyle = color;
    g.lineWidth = 1.5;
    g.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = P(p);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.stroke();
  }

  private marker(g: CanvasRenderingContext2D, x: number, y: number, color: string): void {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, y - 6);
    g.lineTo(x + 5, y + 4);
    g.lineTo(x - 5, y + 4);
    g.closePath();
    g.fill();
  }
}
