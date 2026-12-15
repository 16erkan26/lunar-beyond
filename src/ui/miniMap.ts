import { t, type TranslationKey } from '../i18n/i18n';
import { button, el, setText, toggleClass } from './dom';
import { OrbitMapView, type MapMode, type OrbitMapFrame } from './orbitMap';
import { tip } from './tooltip';

const MODES: MapMode[] = ['auto', 'earth', 'moon'];

/**
 * Phone / tablet mini map (the PC layout has its own large map panel): a small
 * navigation map next to the throttle. Tap the map to enlarge it, the corner button cycles
 * Earth-centred / Moon-centred / automatic.
 */
export class MiniMap {
  readonly root: HTMLElement;
  private readonly canvas = el('canvas') as HTMLCanvasElement;
  private readonly caption = el('div', { class: 'mm-caption' });
  private readonly modeBtn: HTMLButtonElement;
  private readonly view = new OrbitMapView();
  private mode: MapMode = 'auto';
  private timer = 0;
  private expanded = false;

  constructor() {
    this.modeBtn = button(t('minimap.mode.auto'), () => this.cycle(), 'mini mm-mode');
    this.root = el('div', { class: 'minimap interactive' }, [this.canvas, this.caption, this.modeBtn]);
    this.canvas.addEventListener('click', () => {
      this.expanded = !this.expanded;
      toggleClass(this.root, 'expanded', this.expanded);
      this.timer = 0;
    });
    tip(this.canvas, t('minimap.tip'));
  }

  private cycle(): void {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length]!;
    setText(this.modeBtn, t(`minimap.mode.${this.mode}` as TranslationKey));
    this.timer = 0;
  }

  update(dt: number, f: OrbitMapFrame): void {
    this.timer -= dt;
    if (this.timer > 0 || !this.root.isConnected) return;
    this.timer = 0.25;
    const label = this.view.draw(this.canvas, f, this.mode, !this.expanded);
    setText(this.caption, this.expanded ? label : '');
  }
}
