import { formatNumber, t } from '../i18n/i18n';
import type { VoyageTelemetry } from '../mission/voyage';
import { EARTH_MU, EARTH_RADIUS, MOON_MU, MOON_RADIUS } from '../physics/constants';
import { MOON_SOI } from '../physics/moonEphemeris';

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

export interface OrbitMapFrame {
  voyage: VoyageTelemetry | null;
  /** Vehicle state, Earth-centred inertial (m, m/s). */
  r: P2;
  v: P2;
  moon: P2;
  moonV: P2;
}

export type MapMode = 'auto' | 'earth' | 'moon';

/** Sun direction in the map plane (the flight scene's SUN_DIRECTION, X–Y part). */
const SUN = { x: 0.5, y: 0.72 };

const COLORS = {
  accent: '#6fd3ff',
  warm: '#ffb547',
  dim: 'rgba(140,200,255,0.38)',
  text: 'rgba(220,235,255,0.85)',
  ocean: '#2f6db5',
  land: '#3f7d45',
  moon: '#a7a6a0',
};

/**
 * Navigation map drawn on a 2D canvas from the simulation state: Earth (day / night
 * side), the Moon and its orbit, the predicted trajectory (conic), the ship and its
 * heading. Earth-centred or Moon-centred; off-map bodies get an arrow on the edge so the
 * player always knows which way the Moon (or home) is. Used by the PC HUD panel and the
 * phone mini map.
 */
export class OrbitMapView {
  /** Draws the map and returns the caption (centre and scale). */
  draw(c: HTMLCanvasElement, f: OrbitMapFrame, mode: MapMode, compact = false): string {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(80, c.clientWidth || 240);
    const cssH = Math.max(80, c.clientHeight || 240);
    if (c.width !== Math.round(cssW * dpr) || c.height !== Math.round(cssH * dpr)) {
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
    }
    const g = c.getContext('2d');
    if (!g) return '';
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssW, cssH);
    const font = compact ? 9 : 11;
    g.font = `600 ${font}px system-ui, sans-serif`;
    const rel = { x: f.r.x - f.moon.x, y: f.r.y - f.moon.y };
    const nearMoon = Math.hypot(rel.x, rel.y) < MOON_SOI;
    const moonView = mode === 'moon' || (mode === 'auto' && nearMoon);
    const cx = cssW / 2;
    const cy = cssH / 2;
    const half = Math.min(cssW, cssH) / 2 - (compact ? 6 : 10);

    if (moonView) {
      const vRel = { x: f.v.x - f.moonV.x, y: f.v.y - f.moonV.y };
      const dist = Math.hypot(rel.x, rel.y);
      const extent = Math.max(MOON_RADIUS * 2.2, Math.min(MOON_SOI, dist * 1.4));
      const k = half / extent;
      const P = (p: P2) => [cx + p.x * k, cy - p.y * k] as const;
      this.globe(g, cx, cy, MOON_RADIUS * k, COLORS.moon, 'rgba(25,25,28,0.95)');
      this.path(g, conicPoints(rel, vRel, MOON_MU, MOON_SOI), P);
      this.ship(g, P(rel), vRel);
      // Home is always marked: Earth's direction on the edge.
      this.edgeArrow(g, cx, cy, half, Math.atan2(-f.moon.y, -f.moon.x), t('dhud.map.earth'), '#5aa0ff', font);
      return t('dhud.map.moonCentred', { km: formatNumber(extent / 1000, 0) });
    }

    const dist = Math.hypot(f.r.x, f.r.y);
    const moonDist = Math.hypot(f.moon.x, f.moon.y);
    const farOut = !!f.voyage && f.voyage.phase !== 'ascent' && f.voyage.phase !== 'parkingOrbit';
    const extent = Math.max(EARTH_RADIUS * 2.5, dist * 1.25, farOut || mode === 'earth' ? moonDist * 1.08 : 0);
    const k = half / extent;
    const P = (p: P2) => [cx + p.x * k, cy - p.y * k] as const;
    const [mx, my] = P(f.moon);
    const moonOnMap = Math.hypot(mx - cx, my - cy) < half;
    if (moonOnMap) {
      g.strokeStyle = COLORS.dim;
      g.lineWidth = 1;
      g.setLineDash([3, 4]);
      g.beginPath();
      g.arc(cx, cy, moonDist * k, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      this.globe(g, mx, my, Math.max(3, MOON_RADIUS * k), COLORS.moon, 'rgba(25,25,28,0.95)');
      g.fillStyle = COLORS.text;
      g.fillText(t('dhud.map.moon'), mx + 6, my - 6);
    }
    this.globe(g, cx, cy, Math.max(4, EARTH_RADIUS * k), COLORS.ocean, 'rgba(6,14,32,0.95)', EARTH_RADIUS * k > 12);
    this.path(g, conicPoints(f.r, f.v, EARTH_MU, extent * 1.5), P);
    this.ship(g, P(f.r), f.v);
    if (!moonOnMap) {
      // Drawn last so the label stays on top of the Earth.
      const label = compact ? t('dhud.map.moon') : `${t('dhud.map.moon')} ${formatNumber(moonDist / 1000, 0)} km`;
      this.edgeArrow(g, cx, cy, half, Math.atan2(f.moon.y, f.moon.x), label, COLORS.moon, font);
    }
    return t('dhud.map.earthCentred', { km: formatNumber(extent / 1000, 0) });
  }

  /** A body with its day side towards the Sun and a darker night side. */
  private globe(g: CanvasRenderingContext2D, x: number, y: number, r: number, day: string, night: string, land = false): void {
    const rr = Math.max(2, r);
    g.fillStyle = day;
    g.beginPath();
    g.arc(x, y, rr, 0, Math.PI * 2);
    g.fill();
    if (land) {
      // A few stylised continents so the globe reads as the Earth.
      g.save();
      g.beginPath();
      g.arc(x, y, rr, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = COLORS.land;
      for (const [a, d, s] of [
        [0.4, 0.35, 0.32],
        [2.3, 0.5, 0.26],
        [3.9, 0.3, 0.3],
        [5.2, 0.55, 0.2],
      ] as const) {
        g.beginPath();
        g.ellipse(x + Math.cos(a) * d * rr, y + Math.sin(a) * d * rr, s * rr, s * rr * 0.7, a, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
    // Night half (map y is up, canvas y is down).
    const sa = Math.atan2(-SUN.y, SUN.x);
    g.fillStyle = night;
    g.globalAlpha = 0.72;
    g.beginPath();
    g.arc(x, y, rr, sa + Math.PI / 2, sa + (3 * Math.PI) / 2);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
  }

  private path(g: CanvasRenderingContext2D, pts: P2[], P: (p: P2) => readonly [number, number]): void {
    if (pts.length < 2) return;
    g.strokeStyle = COLORS.accent;
    g.lineWidth = 1.5;
    g.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = P(p);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.stroke();
  }

  /** The ship: an arrowhead pointing along its velocity. */
  private ship(g: CanvasRenderingContext2D, at: readonly [number, number], v: P2): void {
    const [x, y] = at;
    const a = Math.hypot(v.x, v.y) > 1 ? Math.atan2(-v.y, v.x) : -Math.PI / 2;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = COLORS.warm;
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(8, 0);
    g.lineTo(-5, 5);
    g.lineTo(-2, 0);
    g.lineTo(-5, -5);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  /** Arrow on the map edge towards a body that is off the map (map angle, y up). */
  private edgeArrow(g: CanvasRenderingContext2D, cx: number, cy: number, half: number, angle: number, label: string, color: string, font: number): void {
    const r = half - 4;
    const x = cx + Math.cos(angle) * r;
    const y = cy - Math.sin(angle) * r;
    g.save();
    g.translate(x, y);
    g.rotate(-angle);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(5, 0);
    g.lineTo(-5, 5);
    g.lineTo(-5, -5);
    g.closePath();
    g.fill();
    g.restore();
    // Label just inside the arrow, towards the map centre, kept inside the map.
    g.fillStyle = COLORS.text;
    const w = g.measureText(label).width;
    // Beside the arrow along the edge (above or below it), so it never covers the centre.
    const ix = Math.cos(angle) >= 0 ? x - w + 4 : x - 4;
    const iy = Math.sin(angle) > 0 ? y + font + 8 : y - 9;
    const lx = Math.min(cx + half - w, Math.max(cx - half + 2, ix));
    const ly = Math.min(cy + half - 2, Math.max(cy - half + font + 2, iy));
    g.fillText(label, lx, ly);
  }
}
