import { t, type TranslationKey } from '../i18n/i18n';
import type { Action, InputContext } from '../input/actions';
import { CONTEXT_BINDS, CONTEXTS, isAxis, PAD_BUTTON_LABELS, RESERVED_CODES, type BindId, type Controls } from '../input/controls';
import type { InputManager } from '../input/inputManager';
import { bindName, keyName } from './keyLabels';
import { button, el, setText } from './dom';
import { tip } from './tooltip';

export interface ControlsMenuDeps {
  controls: Controls;
  input: InputManager;
  /** Persists the controls (called after every change). */
  save(): void;
  confirm(message: string): Promise<boolean>;
  onClose(): void;
}

function slider(
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
  fmt: (v: number) => string,
  onInput: (v: number) => void,
): HTMLElement {
  const input = el('input', { attrs: { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) } }) as HTMLInputElement;
  const out = el('span', { class: 'num slider-value', text: fmt(value) });
  input.addEventListener('input', () => {
    const v = Number(input.value);
    setText(out, fmt(v));
    onInput(v);
  });
  return el('div', { class: 'row' }, [el('span', { text: label }), el('div', { class: 'slider' }, [input, out])]);
}

function toggle(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  const b = button(value ? t('common.on') : t('common.off'), () => {
    value = !value;
    setText(b, value ? t('common.on') : t('common.off'));
    b.classList.toggle('selected', value);
    onChange(value);
  });
  b.classList.toggle('selected', value);
  return el('div', { class: 'row' }, [el('span', { text: label }), el('div', { class: 'choices' }, [b])]);
}

/**
 * Controls menu: every binding per control set (flight, interior, lander, EVA) for keyboard /
 * mouse and gamepad, click-to-rebind (next key, mouse button or pad button), conflict
 * report, reset to defaults, mouse and gamepad tuning. Changes are saved immediately.
 */
export class ControlsMenu {
  readonly root: HTMLElement;
  private ctx: InputContext = 'flight';
  private readonly list = el('div', { class: 'bind-list' });
  private readonly status = el('div', { class: 'note bind-status', attrs: { 'aria-live': 'polite' } });
  private readonly tabs: Record<InputContext, HTMLButtonElement>;
  private cancelCapture: (() => void) | null = null;

  constructor(private readonly d: ControlsMenuDeps) {
    this.tabs = Object.fromEntries(
      CONTEXTS.map((c) => [c, button(t(`ctx.${c}` as TranslationKey), () => this.setCtx(c), 'tab')]),
    ) as Record<InputContext, HTMLButtonElement>;
    const c = d.controls.value;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const tuning = el('div', { class: 'bind-tuning' }, [
      el('h3', { text: t('controls.mouse') }),
      slider(t('controls.mouseSens'), 0.2, 3, 0.05, c.mouse.sensitivity, pct, (v) => this.change(() => d.controls.setMouse({ sensitivity: v }))),
      toggle(t('controls.invertY'), c.mouse.invertY, (v) => this.change(() => d.controls.setMouse({ invertY: v }))),
      el('div', { class: 'row' }, [
        el('span', { text: t('controls.wheel') }),
        el('div', { class: 'choices' }, this.wheelButtons()),
      ]),
      el('h3', { text: t('controls.gamepad') }),
      slider(t('controls.deadzone'), 0, 0.4, 0.01, c.gamepad.deadzone, pct, (v) => this.change(() => d.controls.setGamepad({ deadzone: v }))),
      slider(t('controls.padSens'), 0.3, 2.5, 0.05, c.gamepad.sensitivity, pct, (v) => this.change(() => d.controls.setGamepad({ sensitivity: v }))),
      toggle(t('controls.invertY'), c.gamepad.invertY, (v) => this.change(() => d.controls.setGamepad({ invertY: v }))),
      toggle(t('controls.vibration'), c.gamepad.vibration, (v) => this.change(() => d.controls.setGamepad({ vibration: v }))),
      el('div', { class: 'note', text: t('controls.padNote') }),
    ]);
    const reset = button(t('controls.reset'), () => void this.reset(), 'danger');
    this.root = el('div', { class: 'overlay' }, [
      el('div', { class: 'panel wide controls-menu' }, [
        el('h2', { text: t('controls.title') }),
        el('div', { class: 'tabs' }, CONTEXTS.map((x) => this.tabs[x])),
        el('div', { class: 'bind-head' }, [
          el('span', { text: t('controls.action') }),
          el('span', { text: t('controls.primary') }),
          el('span', { text: t('controls.secondary') }),
          el('span', { text: t('controls.pad') }),
        ]),
        this.list,
        this.status,
        tuning,
        el('div', { class: 'actions' }, [reset, button(t('common.back'), () => this.close(), 'primary')]),
      ]),
    ]);
    // Mouse buttons can be bound too: while waiting, a click anywhere in the menu is the input.
    this.root.addEventListener(
      'pointerdown',
      (e) => {
        if (!d.input.capture || e.pointerType !== 'mouse') return;
        e.preventDefault();
        e.stopPropagation();
        d.input.capture(`Mouse${e.button}`);
      },
      true,
    );
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.setCtx('flight');
  }

  private wheelButtons(): HTMLButtonElement[] {
    const cur = this.d.controls.value.mouse.wheel;
    const mk = (id: 'zoom' | 'throttle', key: TranslationKey) => {
      const b = button(t(key), () => {
        btns.forEach((x) => x.classList.toggle('selected', x === b));
        this.change(() => this.d.controls.setMouse({ wheel: id }));
      });
      b.classList.toggle('selected', cur === id);
      return b;
    };
    const btns = [mk('zoom', 'controls.wheelZoom'), mk('throttle', 'controls.wheelThrottle')];
    return btns;
  }

  private change(fn: () => void): void {
    fn();
    this.d.save();
  }

  private setCtx(c: InputContext): void {
    this.stopCapture();
    this.ctx = c;
    for (const [k, b] of Object.entries(this.tabs)) b.classList.toggle('selected', k === c);
    this.render();
  }

  private render(): void {
    const { controls } = this.d;
    const rows = CONTEXT_BINDS[this.ctx].map((id) => {
      const codes = controls.codes(this.ctx, id);
      const locked = id === 'pause';
      const keyBtn = (slot: number) => {
        const code = codes[slot];
        const b = button(code ? keyName(code) : '—', () => this.captureKey(id, slot, b), 'key');
        b.disabled = locked && slot === 0;
        if (locked && slot === 0) tip(b, t('controls.reserved'));
        return b;
      };
      let padCell: HTMLElement;
      if (isAxis(id)) {
        padCell = el('span', { class: 'note', text: t('controls.analog') });
      } else {
        const pb = controls.padButton(this.ctx, id);
        const b = button(pb === undefined ? '—' : PAD_BUTTON_LABELS[pb] ?? `#${pb}`, () => this.capturePad(id, b), 'key');
        b.disabled = locked;
        padCell = b;
      }
      return el('div', { class: 'bind-row' }, [el('span', { class: 'bind-name', text: bindName(id) }), keyBtn(0), keyBtn(1), padCell]);
    });
    this.list.replaceChildren(...rows);
  }

  private stopCapture(): void {
    this.cancelCapture?.();
    this.cancelCapture = null;
    this.d.input.capture = null;
  }

  private beginCapture(b: HTMLButtonElement, prompt: string, onCode: (code: string) => void): void {
    this.stopCapture();
    const prev = b.textContent ?? '';
    b.classList.add('listening');
    setText(b, '…');
    setText(this.status, prompt);
    this.cancelCapture = () => {
      b.classList.remove('listening');
      setText(b, prev);
    };
    this.d.input.capture = (code) => {
      this.d.input.capture = null;
      this.cancelCapture = null;
      b.classList.remove('listening');
      if (code === 'Escape') {
        setText(b, prev);
        setText(this.status, t('controls.cancelled'));
        return;
      }
      onCode(code);
      this.render();
    };
  }

  private captureKey(id: BindId, slot: number, b: HTMLButtonElement): void {
    this.beginCapture(b, t('controls.pressKey', { action: bindName(id) }), (code) => {
      if (code.startsWith('Pad')) {
        setText(this.status, t('controls.useKey'));
        return;
      }
      if (RESERVED_CODES.includes(code)) {
        setText(this.status, t('controls.reserved'));
        return;
      }
      const r = this.d.controls.rebind(this.ctx, id, code, slot);
      if (!r) {
        setText(this.status, t('controls.reserved'));
        return;
      }
      this.d.save();
      setText(
        this.status,
        r.displaced.length
          ? t('controls.conflict', { key: keyName(code), others: r.displaced.map(bindName).join(', ') })
          : t('controls.bound', { action: bindName(id), key: keyName(code) }),
      );
    });
  }

  private capturePad(id: Action, b: HTMLButtonElement): void {
    this.beginCapture(b, t('controls.pressPad', { action: bindName(id) }), (code) => {
      if (!code.startsWith('Pad')) {
        setText(this.status, t('controls.usePad'));
        return;
      }
      const n = Number(code.slice(3));
      const displaced = this.d.controls.rebindPad(this.ctx, id, n);
      this.d.save();
      const label = PAD_BUTTON_LABELS[n] ?? `#${n}`;
      setText(
        this.status,
        displaced.length
          ? t('controls.conflict', { key: label, others: displaced.map(bindName).join(', ') })
          : t('controls.bound', { action: bindName(id), key: label }),
      );
    });
  }

  private async reset(): Promise<void> {
    this.stopCapture();
    if (!(await this.d.confirm(t('controls.confirmReset')))) return;
    this.d.controls.reset();
    this.d.save();
    setText(this.status, t('controls.resetDone'));
    // Sliders and toggles show the old values: rebuild the whole menu.
    this.d.onClose();
    this.reopen?.();
  }

  /** Set by the game so a reset can reopen a fresh menu. */
  reopen: (() => void) | null = null;

  close(): void {
    this.stopCapture();
    this.d.onClose();
  }
}
