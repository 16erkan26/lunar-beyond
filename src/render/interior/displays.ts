import * as THREE from 'three';
import { formatNumber, t } from '../../i18n/i18n';
import type { Telemetry } from '../../mission/simulation';
import type { VoyageTelemetry } from '../../mission/voyage';
import { formatDistance, formatDuration, formatMet, formatSpeed } from '../../ui/format';

export type DisplayKind = 'flight' | 'nav' | 'systems';

export interface DisplayData {
  tel: Telemetry;
  voyage: VoyageTelemetry;
  /** Vehicle attitude relative to the local vertical (rad). */
  attitude: number;
  /** Burn target attitude error (rad) or null. */
  targetError: number | null;
}

const W = 512;
const H = 320;
const GREEN = '#7dffb0';
const AMBER = '#ffc46b';
const RED = '#ff6b6b';
const DIM = '#5f8a78';

/**
 * Working cabin displays, drawn on canvases (no image assets) from simulation telemetry
 * and uploaded as textures a few times per second.
 */
export class CabinDisplay {
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(readonly kind: DisplayKind) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.ctx = c.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 2;
  }

  draw(d: DisplayData, time: number): void {
    const g = this.ctx;
    g.fillStyle = '#04100c';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#123828';
    g.lineWidth = 1;
    for (let y = 0; y < H; y += 4) {
      g.beginPath();
      g.moveTo(0, y + 0.5);
      g.lineTo(W, y + 0.5);
      g.stroke();
    }
    g.font = '600 20px system-ui, sans-serif';
    g.textBaseline = 'top';
    if (this.kind === 'flight') this.flight(d, time);
    else if (this.kind === 'nav') this.nav(d);
    else this.systems(d, time);
    this.texture.needsUpdate = true;
  }

  private row(label: string, value: string, y: number, color = GREEN): void {
    const g = this.ctx;
    g.fillStyle = DIM;
    g.font = '500 18px system-ui, sans-serif';
    g.fillText(label, 16, y);
    g.fillStyle = color;
    g.font = '700 22px ui-monospace, monospace';
    g.textAlign = 'right';
    g.fillText(value, W / 2 - 12, y - 2);
    g.textAlign = 'left';
  }

  private title(text: string): void {
    const g = this.ctx;
    g.fillStyle = GREEN;
    g.font = '700 20px system-ui, sans-serif';
    g.fillText(text, 16, 10);
    g.fillStyle = DIM;
    g.fillRect(16, 36, W - 32, 2);
  }

  private flight(d: DisplayData, time: number): void {
    const { tel, voyage } = d;
    this.title(`${t(`voyage.${voyage.phase}`)}  ·  T+${formatMet(tel.missionTime)}`);
    this.row(t('hud.altitude'), formatDistance(tel.altitude), 52);
    this.row(t('hud.speed'), formatSpeed(tel.speed), 84);
    this.row(t('hud.gforce'), `${formatNumber(tel.gForce / 9.81, 2)} g`, 116);
    this.row(t('hud.throttle'), `${Math.round(tel.throttle * 100)}%`, 148);
    const fuel = tel.stages.find((s) => s.index === tel.activeStage);
    this.row(t('nav.fuel'), fuel ? `${Math.round(fuel.fraction * 100)}%` : '—', 180, fuel && fuel.fraction < 0.15 ? AMBER : GREEN);
    this.row(t('nav.dv'), formatSpeed(voyage.stageDv), 212);
    this.row(t('hud.apoapsis'), tel.orbit.apoapsisAltitude > 0 ? formatDistance(tel.orbit.apoapsisAltitude) : '—', 244);
    this.row(t('hud.periapsis'), formatDistance(tel.orbit.periapsisAltitude), 276);

    // Attitude dial with target marker.
    const g = this.ctx;
    const cx = W * 0.76;
    const cy = H * 0.56;
    const r = 96;
    g.strokeStyle = DIM;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx + Math.sin(a) * (r - 8), cy - Math.cos(a) * (r - 8));
      g.lineTo(cx + Math.sin(a) * r, cy - Math.cos(a) * r);
      g.stroke();
    }
    const arrow = (a: number, color: string, len: number, w: number) => {
      g.strokeStyle = color;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
      g.stroke();
    };
    arrow(d.attitude, GREEN, r - 14, 5);
    if (d.targetError !== null) {
      const blink = Math.abs(d.targetError) < 0.0087 || Math.sin(time * 6) > -0.3;
      if (blink) arrow(d.attitude - d.targetError, AMBER, r - 4, 3);
      g.fillStyle = AMBER;
      g.font = '700 18px ui-monospace, monospace';
      g.textAlign = 'center';
      g.fillText(`${formatNumber((d.targetError * 180) / Math.PI, 1)}°`, cx, cy + r + 8);
      g.textAlign = 'left';
    }
  }

  private nav(d: DisplayData): void {
    const v = d.voyage;
    this.title(t('nav.title'));
    this.row(t('nav.moonDistance'), formatDistance(v.moonDistance), 52);
    this.row(t('nav.earthDistance'), formatDistance(v.earthDistance), 84);
    this.row(t('nav.eta'), v.eta !== null ? formatDuration(v.eta) : '—', 116);
    this.row(t('nav.moonSpeed'), formatSpeed(v.moonRelSpeed), 148);
    const dev = v.prediction?.encounter ? formatDistance(Math.abs(v.prediction.deviation)) : '—';
    this.row(t('nav.deviation'), dev, 180, v.correctionPending ? AMBER : GREEN);
    this.row(t('nav.corrections'), String(v.correctionsDone), 212);
    // Mini map: Earth, Moon, vehicle along the line (log distance).
    const g = this.ctx;
    const x0 = W * 0.58;
    const x1 = W - 30;
    const y = H * 0.55;
    g.strokeStyle = DIM;
    g.setLineDash([6, 6]);
    g.beginPath();
    g.moveTo(x0, y);
    g.lineTo(x1, y);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#4a9eff';
    g.beginPath();
    g.arc(x0, y, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#cfcfcf';
    g.beginPath();
    g.arc(x1, y, 8, 0, Math.PI * 2);
    g.fill();
    const total = v.earthDistance + v.moonDistance;
    const f = total > 0 ? v.earthDistance / total : 0;
    g.fillStyle = AMBER;
    g.beginPath();
    g.arc(x0 + (x1 - x0) * f, y, 5, 0, Math.PI * 2);
    g.fill();
  }

  private systems(d: DisplayData, time: number): void {
    const s = d.tel.systems;
    this.title(t('nav.telemetry'));
    const warn = (bad: boolean, crit = false) => (crit ? RED : bad ? AMBER : GREEN);
    this.row(t('tel.power'), `${Math.round(s.batteryFraction * 100)}%`, 52, warn(s.batteryFraction < 0.3, s.batteryFraction < 0.1));
    this.row(t('tel.solar'), `${formatNumber(s.solarKW, 1)} kW`, 84);
    this.row(t('tel.o2'), `${formatNumber(s.o2Kg, 1)} kg`, 116, warn(s.o2Fraction < 0.3));
    this.row(t('tel.pressure'), `${formatNumber(s.pressureKPa, 1)} kPa`, 148);
    this.row(t('tel.coolant'), `${formatNumber(s.coolantC, 1)} °C`, 180, warn(s.coolantC > 28, s.coolantC > 40));
    this.row(t('tel.cabin'), `${formatNumber(s.cabinC, 1)} °C`, 212);
    this.row(t('tel.engine'), `${Math.round(d.tel.engineTemp)} °C`, 244, warn(d.tel.engineTemp > 900));
    if (s.fault !== 'none' && Math.sin(time * 5) > 0) {
      const g = this.ctx;
      g.fillStyle = RED;
      g.font = '700 22px system-ui, sans-serif';
      g.fillText(t('alert.coolant'), W / 2 + 4, 84, W / 2 - 20);
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}
