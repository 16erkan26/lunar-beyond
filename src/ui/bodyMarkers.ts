import { formatNumber, t, type TranslationKey } from '../i18n/i18n';
import { el, setText, toggleClass } from './dom';
import { tip } from './tooltip';

export interface BodyScreen {
  /** Normalised device coordinates (−1..1, y up). */
  x: number;
  y: number;
  inView: boolean;
  behind: boolean;
  /** Line of sight blocked by the Earth. */
  occluded?: boolean;
}

export type MarkedBody = 'moon' | 'earth';

/** Edge inset of off-screen arrows in NDC (keeps them clear of the HUD columns). */
const EDGE_X = 0.6;
const EDGE_Y = 0.52;

class Marker {
  readonly root: HTMLElement;
  private readonly arrow = el('div', { class: 'bm-arrow' });
  private readonly ring = el('div', { class: 'bm-ring' });
  private readonly label = el('div', { class: 'bm-label' });

  constructor(
    private readonly key: TranslationKey,
    cls: string,
    onTap: () => void,
  ) {
    this.root = el('div', { class: `body-marker interactive ${cls}` }, [this.ring, this.arrow, this.label]);
    this.root.addEventListener('click', onTap);
    tip(this.root, t('marker.tip'));
  }

  update(s: BodyScreen | null, distanceM: number, w: number, h: number): void {
    toggleClass(this.root, 'hidden', !s);
    if (!s) return;
    let { x, y } = s;
    const off = !s.inView;
    if (off) {
      if (Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6) y = -1;
      const k = 1 / Math.max(Math.abs(x) / EDGE_X, Math.abs(y) / EDGE_Y);
      x *= k;
      y *= k;
    }
    const px = (x * 0.5 + 0.5) * w;
    const py = (0.5 - y * 0.5) * h;
    this.root.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
    toggleClass(this.root, 'off', off);
    // Arrows pointing down get their label above them (clear of the bottom HUD row).
    toggleClass(this.root, 'down', off && y < -0.3);
    // Edge labels open towards the screen centre (never clipped by the screen edge).
    toggleClass(this.root, 'left', off && x < -0.3);
    toggleClass(this.root, 'right', off && x > 0.3);
    if (off) this.arrow.style.transform = `rotate(${Math.atan2(-y, x).toFixed(3)}rad)`;
    const km = distanceM / 1000;
    const hidden = s.occluded ? ` · ${t('marker.behindEarth')}` : '';
    setText(this.label, `${t(this.key)} · ${formatNumber(km, km < 100 ? 1 : 0)} km${hidden}`);
    toggleClass(this.root, 'occluded', !!s.occluded);
  }
}

/**
 * Screen markers for the Moon and the Earth: a ring around the body when it is in view,
 * an arrow on the screen edge pointing to it otherwise. Tapping turns the camera towards
 * it. The Moon is drawn at its true size, which is only a few pixels until the final
 * approach; the marker is how the player finds it.
 */
export class BodyMarkers {
  readonly root = el('div', { class: 'body-markers' });
  private readonly moon: Marker;
  private readonly earth: Marker;

  constructor(onAim: (b: MarkedBody) => void) {
    this.moon = new Marker('marker.moon', 'moon', () => onAim('moon'));
    this.earth = new Marker('marker.earth', 'earth', () => onAim('earth'));
    this.root.append(this.moon.root, this.earth.root);
  }

  update(moon: BodyScreen | null, moonDist: number, earth: BodyScreen | null, earthDist: number): void {
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    this.moon.update(moon, moonDist, w, h);
    this.earth.update(earth, earthDist, w, h);
  }
}
