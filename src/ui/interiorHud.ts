import { t, type TranslationKey } from '../i18n/i18n';
import type { InputManager } from '../input/inputManager';
import type { InteractCandidate } from '../interior/interiorSim';
import type { MoveMode } from '../interior/player';
import type { Telemetry } from '../mission/simulation';
import type { VoyageTelemetry } from '../mission/voyage';
import { hintBar, keyBadge } from './keyLabels';
import { button, el, setText, toggleClass, capturePointer } from './dom';
import { formatMet } from './format';
import { activeAlerts, BurnWidget, voyageSummary } from './voyageUi';

export interface InteriorHudState {
  room: TranslationKey;
  mode: MoveMode;
  candidate: InteractCandidate | null;
  holding: boolean;
  tel: Telemetry;
  voyage: VoyageTelemetry;
  burnArmed: boolean;
  fps: string | null;
}

/**
 * Virtual joystick: a fixed base in the bottom-left; the thumb follows the finger and
 * writes a normalised (x, y) move vector to the input manager. Releasing recentres.
 */
export class Joystick {
  readonly root = el('div', { class: 'joystick interactive' });
  private readonly thumb = el('div', { class: 'thumb' });
  private pointer = -1;

  constructor(input: InputManager) {
    this.root.append(this.thumb);
    const move = (e: PointerEvent) => {
      const r = this.root.getBoundingClientRect();
      const radius = r.width / 2;
      let dx = (e.clientX - (r.left + radius)) / radius;
      let dy = (e.clientY - (r.top + radius)) / radius;
      const l = Math.hypot(dx, dy);
      if (l > 1) {
        dx /= l;
        dy /= l;
      }
      this.thumb.style.transform = `translate(${dx * radius * 0.6}px, ${dy * radius * 0.6}px)`;
      // Small dead zone so a resting thumb does not drift.
      const k = Math.max(0, (Math.min(1, l) - 0.12) / 0.88) / Math.max(l, 1e-6);
      input.setTouchMove(dx * k * Math.min(1, l), -dy * k * Math.min(1, l));
    };
    this.root.addEventListener('pointerdown', (e) => {
      this.pointer = e.pointerId;
      capturePointer(this.root, e.pointerId);
      move(e);
    });
    this.root.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointer) move(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.thumb.style.transform = '';
      input.setTouchMove(0, 0);
    };
    this.root.addEventListener('pointerup', end);
    this.root.addEventListener('pointercancel', end);
    this.root.addEventListener('lostpointercapture', end);
  }
}

/** Touch/desktop UI for the crew compartment. Controls change with the movement mode. */
export class InteriorHud {
  readonly root: HTMLElement;
  private readonly room = el('div', { class: 'room' });
  private readonly mode = el('div', { class: 'label' });
  private readonly met = el('div', { class: 'met num' });
  private readonly summary = el('div', { class: 'label' });
  private readonly alerts = el('div', { class: 'ialerts' });
  private readonly interactBtn: HTMLButtonElement;
  private readonly interactLabel = el('span');
  private readonly dropBtn: HTMLButtonElement;
  private readonly throwBtn: HTMLButtonElement;
  private readonly upDown: HTMLElement;
  private readonly standBtn: HTMLButtonElement;
  private readonly joystick: Joystick;
  private readonly burn: BurnWidget;
  private readonly fpsEl = el('div', { class: 'fps num' });

  constructor(
    private readonly input: InputManager,
    onPause: () => void,
  ) {
    this.joystick = new Joystick(input);
    this.burn = new BurnWidget(input);
    this.interactBtn = button('', () => input.trigger('interact'), 'interact-btn');
    this.interactBtn.append(el('b', { text: t('control.interact') }), this.interactLabel);
    this.dropBtn = keyBadge(button(t('control.drop'), () => input.trigger('drop')), 'interior', 'drop');
    this.throwBtn = keyBadge(button(t('control.throw'), () => input.trigger('throw')), 'interior', 'throw');
    this.standBtn = keyBadge(button(t('control.standUp'), () => input.trigger('interact'), 'primary stand-btn'), 'interior', 'interact');
    const hold = (label: string, value: number) => {
      const b = button(label, () => undefined);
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
    this.upDown = el('div', { class: 'updown' }, [hold(`▲ ${t('control.up')}`, 1), hold(`▼ ${t('control.down')}`, -1)]);
    const pauseBtn = button('II', onPause, 'pause-btn');
    pauseBtn.setAttribute('aria-label', t('control.pause'));

    this.root = el('div', { class: 'hud interior-hud' }, [
      el('div', { class: 'tl' }, [el('div', { class: 'box' }, [this.met, this.summary]), el('div', { class: 'box' }, [this.room, this.mode])]),
      el('div', { class: 'itr' }, [
        keyBadge(button(t('control.nav'), () => input.trigger('nav'), 'small'), 'interior', 'nav'),
        keyBadge(button(t('control.exterior'), () => input.trigger('toggleInterior'), 'small'), 'interior', 'toggleInterior'),
      ]),
      pauseBtn,
      el('div', { class: 'crosshair' }),
      this.alerts,
      el('div', { class: 'icentre' }, [this.burn.root, this.standBtn]),
      this.joystick.root,
      el('div', { class: 'iactions' }, [this.upDown, el('div', { class: 'row' }, [this.dropBtn, this.throwBtn]), this.interactBtn]),
      this.fpsEl,
      hintBar('interior'),
    ]);
  }

  update(s: InteriorHudState): void {
    setText(this.room, t(s.room));
    setText(this.mode, t(`mode.${s.mode}`));
    setText(this.met, `T+${formatMet(s.tel.missionTime)}`);
    setText(this.summary, voyageSummary(s.voyage) || t(`voyage.${s.voyage.phase}`));

    const seated = s.mode === 'seated';
    toggleClass(this.standBtn, 'hidden', !seated);
    toggleClass(this.joystick.root, 'hidden', seated);
    toggleClass(this.upDown, 'hidden', !(s.mode === 'float' || s.mode === 'ladder'));
    toggleClass(this.dropBtn, 'hidden', !s.holding);
    toggleClass(this.throwBtn, 'hidden', !s.holding);
    const showInteract = !seated && s.candidate !== null;
    toggleClass(this.interactBtn, 'hidden', !showInteract);
    if (s.candidate) setText(this.interactLabel, t(s.candidate.key));

    const alerts = activeAlerts(s.voyage, s.tel);
    this.alerts.replaceChildren(...alerts.map((a) => el('div', { class: 'box crit', text: t(a) })));
    this.burn.update(s.voyage, s.tel, s.burnArmed);

    toggleClass(this.fpsEl, 'hidden', !s.fps);
    if (s.fps) setText(this.fpsEl, s.fps);
  }

  /** Releases any held touch input (when leaving the interior). */
  release(): void {
    this.input.setTouchMove(0, 0);
    this.input.setTouchUp(0);
  }
}
