import { languageInfo, t, type TranslationKey } from '../i18n/i18n';
import type { Action, InputContext } from '../input/actions';
import { codeLabel, PAD_BUTTON_LABELS, type BindId, type Controls } from '../input/controls';
import type { ActiveDevice } from '../input/inputManager';

/** Physical key → character on the user's layout (Chromium Keyboard Map API). */
let layoutMap: Map<string, string> | null = null;

export async function loadLayoutMap(): Promise<boolean> {
  const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
  if (!kb?.getLayoutMap) return false;
  try {
    layoutMap = await kb.getLayoutMap();
    return true;
  } catch {
    return false;
  }
}

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
const NAMED: Record<string, TranslationKey> = {
  Space: 'key.space',
  ShiftLeft: 'key.shiftLeft',
  ShiftRight: 'key.shiftRight',
  ControlLeft: 'key.ctrlLeft',
  ControlRight: 'key.ctrlRight',
  AltLeft: 'key.alt',
  AltRight: 'key.altGr',
  Mouse0: 'key.mouse0',
  Mouse1: 'key.mouse1',
  Mouse2: 'key.mouse2',
  Backspace: 'key.backspace',
};

/** Display name of a key / mouse / pad code. */
export function keyName(code: string): string {
  if (code.startsWith('Pad')) return PAD_BUTTON_LABELS[Number(code.slice(3))] ?? code;
  if (ARROWS[code]) return ARROWS[code]!;
  const named = NAMED[code];
  if (named) return t(named);
  if (code === 'Escape') return 'Esc';
  const fromLayout = layoutMap?.get(code);
  if (fromLayout && fromLayout.trim()) return fromLayout.toLocaleUpperCase(languageInfo().locale);
  return codeLabel(code);
}

export function bindName(id: BindId): string {
  return t(`bind.${id}` as TranslationKey);
}

/** Primary label of a bind for the active device ('' when unbound). */
export function bindLabel(controls: Controls, ctx: InputContext, id: BindId, device: ActiveDevice): string {
  if (device === 'pad') {
    const b = controls.padButton(ctx, id as Action);
    return b === undefined ? '' : PAD_BUTTON_LABELS[b] ?? '';
  }
  const c = controls.codes(ctx, id)[0];
  return c ? keyName(c) : '';
}

type HintItem = BindId | [BindId, BindId, TranslationKey];

const HINTS: Record<InputContext, HintItem[]> = {
  flight: [
    ['throttleUp', 'throttleDown', 'pair.throttle'],
    'throttleMax',
    'throttleCut',
    ['pitchDown', 'pitchUp', 'pair.pitch'],
    'stage',
    'startCountdown',
    'guidanceAuto',
    'missionAuto',
    'timeWarp',
    'burn',
    'toggleCamera',
    'nav',
    'toggleInterior',
    'quickSave',
  ],
  interior: [
    ['moveForward', 'moveBack', 'pair.walk'],
    'moveUp',
    'moveDown',
    'interact',
    'grab',
    'throw',
    'nav',
    'toggleInterior',
  ],
  lander: [
    ['throttleUp', 'throttleDown', 'pair.throttle'],
    'throttleMax',
    'throttleCut',
    ['pitchDown', 'pitchUp', 'pair.pitch'],
    ['yawLeft', 'yawRight', 'pair.yaw'],
    ['rollLeft', 'rollRight', 'pair.roll'],
    'gear',
    'sas',
    'takeover',
    'toggleCamera',
    'toggleInterior',
  ],
  eva: [['moveForward', 'moveBack', 'pair.walk'], 'lope', 'jump', 'interact', 'build', 'equipment', 'rotate', 'status', 'cancel'],
};

const PAD_ANALOG: Record<InputContext, TranslationKey> = {
  flight: 'padHint.flight',
  interior: 'padHint.interior',
  lander: 'padHint.lander',
  eva: 'padHint.eva',
};

/** One-line control summary built from the live bindings (follows rebinding). */
export function hintText(controls: Controls, ctx: InputContext, device: ActiveDevice): string {
  const parts: string[] = [];
  if (device === 'pad') {
    parts.push(t(PAD_ANALOG[ctx]));
    for (const item of HINTS[ctx]) {
      if (Array.isArray(item)) continue;
      const l = bindLabel(controls, ctx, item, 'pad');
      if (!l) continue;
      parts.push(`${l}${item === 'stage' ? ` (${t('hint.hold')})` : ''} ${bindName(item).toLocaleLowerCase(languageInfo().locale)}`);
    }
  } else {
    for (const item of HINTS[ctx]) {
      if (Array.isArray(item)) {
        const [a, b, name] = item;
        const la = bindLabel(controls, ctx, a, 'kbm');
        const lb = bindLabel(controls, ctx, b, 'kbm');
        if (la || lb) parts.push(`${[la, lb].filter(Boolean).join('/')} ${t(name)}`);
        continue;
      }
      const l = bindLabel(controls, ctx, item, 'kbm');
      if (l) parts.push(`${l} ${bindName(item).toLocaleLowerCase(languageInfo().locale)}`);
    }
    parts.push(`Esc ${t('bind.pause').toLocaleLowerCase(languageInfo().locale)}`);
  }
  return parts.join(' · ');
}

/** A hint bar element; `refreshHints` keeps every one on screen up to date. */
export function hintBar(ctx: InputContext): HTMLElement {
  const d = document.createElement('div');
  d.className = 'kbd-hint';
  d.dataset.ctx = ctx;
  if (hintSource) d.textContent = hintText(hintSource.controls, ctx, hintSource.device());
  return d;
}

let hintSource: { controls: Controls; device: () => ActiveDevice } | null = null;

export function setHintSource(controls: Controls, device: () => ActiveDevice): void {
  hintSource = { controls, device };
}

export function refreshHints(root: ParentNode = document): void {
  if (!hintSource) return;
  root.querySelectorAll<HTMLElement>('kbd.btn-key[data-bind]').forEach((k) => {
    k.textContent = shortcut(k.dataset.ctx as InputContext, k.dataset.bind as BindId);
  });
  root.querySelectorAll<HTMLElement>('.kbd-hint[data-ctx]').forEach((e) => {
    e.textContent = hintText(hintSource!.controls, e.dataset.ctx as InputContext, hintSource!.device());
  });
}

/** Short key badge text for a button tooltip / label (keyboard only; '' otherwise). */
export function shortcut(ctx: InputContext, id: BindId): string {
  if (!hintSource || hintSource.device() !== 'kbm') return '';
  return bindLabel(hintSource.controls, ctx, id, 'kbm');
}

/**
 * Small key badge for an on-screen button (PC keyboard only; empty and hidden for touch
 * and gamepad). `refreshHints` keeps it in step with rebinding and the active device.
 */
export function keyBadge<T extends HTMLElement>(button: T, ctx: InputContext, id: BindId): T {
  const k = document.createElement('kbd');
  k.className = 'btn-key';
  k.dataset.ctx = ctx;
  k.dataset.bind = id;
  k.textContent = shortcut(ctx, id);
  button.append(k);
  return button;
}
