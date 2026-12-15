import type { Action, InputContext } from './actions';

/**
 * Rebindable control scheme (Phase 4). Pure data + lookups, no DOM, so it can be unit
 * tested. Devices (keyboard, mouse, gamepad) read the live `Controls` object; the game
 * only ever sees `Action`s and axis values, exactly as before.
 *
 * Keyboard codes are `KeyboardEvent.code` values (physical keys, layout independent).
 * Mouse buttons use the pseudo codes `Mouse0` (left), `Mouse1` (middle), `Mouse2` (right),
 * so a mouse button can be bound to any action like a key.
 */

/** Held-key axes. Each is a half axis; the device combines opposite pairs. */
export type AxisId =
  | 'throttleUp'
  | 'throttleDown'
  | 'pitchDown'
  | 'pitchUp'
  | 'yawLeft'
  | 'yawRight'
  | 'rollLeft'
  | 'rollRight'
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'moveUp'
  | 'moveDown'
  | 'lope';

export type BindId = Action | AxisId;

export const AXIS_IDS: readonly AxisId[] = [
  'throttleUp',
  'throttleDown',
  'pitchDown',
  'pitchUp',
  'yawLeft',
  'yawRight',
  'rollLeft',
  'rollRight',
  'moveForward',
  'moveBack',
  'moveLeft',
  'moveRight',
  'moveUp',
  'moveDown',
  'lope',
];

export function isAxis(id: BindId): id is AxisId {
  return (AXIS_IDS as readonly string[]).includes(id);
}

export type KeyMap = Partial<Record<BindId, string[]>>;
export type PadMap = Partial<Record<Action, number>>;

export type WheelRole = 'zoom' | 'throttle';

export interface ControlsData {
  version: 1;
  keys: Record<InputContext, KeyMap>;
  pad: Record<InputContext, PadMap>;
  mouse: { sensitivity: number; invertY: boolean; wheel: WheelRole };
  gamepad: { deadzone: number; sensitivity: number; invertY: boolean; vibration: boolean };
}

export const CONTEXTS: readonly InputContext[] = ['flight', 'interior', 'lander', 'eva'];

/** Shown in the controls menu, in this order (also the set that can be rebound). */
export const CONTEXT_BINDS: Record<InputContext, BindId[]> = {
  flight: [
    'throttleUp',
    'throttleDown',
    'throttleMax',
    'throttleCut',
    'pitchDown',
    'pitchUp',
    'stage',
    'startCountdown',
    'abort',
    'guidanceAuto',
    'missionAuto',
    'timeWarp',
    'burn',
    'cutoff',
    'toggleCamera',
    'lookMoon',
    'nav',
    'toggleInterior',
    'quickSave',
    'quickLoad',
    'togglePerf',
    'pause',
  ],
  interior: [
    'moveForward',
    'moveBack',
    'moveLeft',
    'moveRight',
    'moveUp',
    'moveDown',
    'interact',
    'grab',
    'drop',
    'throw',
    'nav',
    'burn',
    'cutoff',
    'toggleInterior',
    'quickSave',
    'quickLoad',
    'togglePerf',
    'pause',
  ],
  lander: [
    'throttleUp',
    'throttleDown',
    'throttleMax',
    'throttleCut',
    'pitchDown',
    'pitchUp',
    'yawLeft',
    'yawRight',
    'rollLeft',
    'rollRight',
    'gear',
    'sas',
    'takeover',
    'timeWarp',
    'toggleCamera',
    'toggleInterior',
    'quickSave',
    'quickLoad',
    'togglePerf',
    'pause',
  ],
  eva: [
    'moveForward',
    'moveBack',
    'moveLeft',
    'moveRight',
    'lope',
    'jump',
    'interact',
    'build',
    'equipment',
    'rotate',
    'status',
    'cancel',
    'quickSave',
    'quickLoad',
    'togglePerf',
    'pause',
  ],
};

/** Keys that are never offered for rebinding (Esc must always reach the pause menu). */
export const RESERVED_CODES = ['Escape'];

const COMMON: KeyMap = {
  pause: ['Escape'],
  quickSave: ['F5'],
  quickLoad: ['F9'],
  togglePerf: ['F3'],
};

/**
 * PC defaults (Phase 4 spec): throttle Shift/Ctrl, full/cut Z/X, attitude W/A/S/D + Q/E,
 * stage Space (with a confirmation window), camera C, gear G, autopilot P, pause Esc,
 * quick save F5 / quick load F9. Arrow keys are secondary bindings.
 */
export function defaultControls(): ControlsData {
  return {
    version: 1,
    keys: {
      flight: {
        ...COMMON,
        throttleUp: ['ShiftLeft', 'ShiftRight', 'ArrowUp'],
        throttleDown: ['ControlLeft', 'ControlRight', 'ArrowDown'],
        throttleMax: ['KeyZ'],
        throttleCut: ['KeyX'],
        // The ascent is planar: only pitch exists. W / D tip the nose downrange.
        pitchDown: ['KeyW', 'KeyD', 'ArrowRight'],
        pitchUp: ['KeyS', 'KeyA', 'ArrowLeft'],
        stage: ['Space'],
        startCountdown: ['Enter'],
        abort: ['Backspace'],
        guidanceAuto: ['KeyP', 'KeyT'],
        burn: ['KeyB'],
        cutoff: ['KeyK'],
        toggleCamera: ['KeyC', 'KeyV'],
        nav: ['KeyN'],
        toggleInterior: ['KeyI'],
        missionAuto: ['KeyO'],
        lookMoon: ['KeyL'],
        timeWarp: ['Period', 'NumpadAdd'],
        repairEngine: ['KeyR'],
      },
      interior: {
        ...COMMON,
        moveForward: ['KeyW', 'ArrowUp'],
        moveBack: ['KeyS', 'ArrowDown'],
        moveLeft: ['KeyA', 'ArrowLeft'],
        moveRight: ['KeyD', 'ArrowRight'],
        moveUp: ['Space'],
        moveDown: ['ControlLeft', 'ControlRight', 'KeyC'],
        interact: ['KeyE'],
        grab: ['KeyF', 'Mouse0'],
        drop: ['KeyQ'],
        throw: ['Mouse2', 'KeyG'],
        nav: ['KeyN'],
        burn: ['KeyB'],
        cutoff: ['KeyK'],
        toggleInterior: ['KeyI'],
      },
      lander: {
        ...COMMON,
        throttleUp: ['ShiftLeft', 'ShiftRight'],
        throttleDown: ['ControlLeft', 'ControlRight'],
        throttleMax: ['KeyZ'],
        throttleCut: ['KeyX'],
        pitchDown: ['KeyW', 'ArrowUp'],
        pitchUp: ['KeyS', 'ArrowDown'],
        yawLeft: ['KeyA', 'ArrowLeft'],
        yawRight: ['KeyD', 'ArrowRight'],
        rollLeft: ['KeyQ'],
        rollRight: ['KeyE'],
        gear: ['KeyG'],
        sas: ['KeyH'],
        takeover: ['KeyP', 'KeyM'],
        toggleCamera: ['KeyC', 'KeyV'],
        toggleInterior: ['KeyI'],
        timeWarp: ['Period', 'NumpadAdd'],
      },
      eva: {
        ...COMMON,
        moveForward: ['KeyW', 'ArrowUp'],
        moveBack: ['KeyS', 'ArrowDown'],
        moveLeft: ['KeyA', 'ArrowLeft'],
        moveRight: ['KeyD', 'ArrowRight'],
        lope: ['ShiftLeft', 'ShiftRight'],
        jump: ['Space'],
        interact: ['KeyE', 'Mouse0'],
        build: ['KeyB'],
        equipment: ['KeyG'],
        rotate: ['KeyR'],
        status: ['Tab', 'KeyL'],
        cancel: ['KeyQ', 'Backspace', 'Mouse2'],
      },
    },
    // Standard Gamepad mapping: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back,
    // 9 Start, 10 L3, 11 R3, 12–15 D-pad up/down/left/right.
    pad: {
      flight: {
        stage: 0,
        guidanceAuto: 1,
        startCountdown: 2,
        toggleCamera: 3,
        nav: 8,
        pause: 9,
        throttleMax: 12,
        throttleCut: 13,
        toggleInterior: 14,
        burn: 15,
      },
      interior: { interact: 0, drop: 1, throw: 2, toggleInterior: 3, nav: 8, pause: 9, grab: 10, burn: 15 },
      lander: { gear: 0, sas: 1, takeover: 2, toggleCamera: 3, pause: 9, throttleMax: 12, throttleCut: 13, toggleInterior: 14 },
      eva: { jump: 0, cancel: 1, interact: 2, build: 3, status: 8, pause: 9, equipment: 12, rotate: 15 },
    },
    mouse: { sensitivity: 1, invertY: false, wheel: 'zoom' },
    gamepad: { deadzone: 0.15, sensitivity: 1, invertY: false, vibration: true },
  };
}

/** Fixed (not rebindable) gamepad analog layout, documented in the controls menu. */
export const PAD_AXES = {
  throttleUp: 7, // RT
  throttleDown: 6, // LT
  bumperRight: 5, // RB: zoom in / float up / yaw right
  bumperLeft: 4, // LB: zoom out / float down / yaw left
} as const;

/** Seconds the gamepad stage button must be held (accidental-press protection). */
export const PAD_STAGE_HOLD = 0.6;

const clampNum = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

/** Lenient parse: anything missing or malformed falls back to the defaults. */
export function parseControls(raw: string | null): ControlsData {
  const c = defaultControls();
  if (!raw) return c;
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return c;
  }
  const keys = d.keys as Record<string, Record<string, unknown>> | undefined;
  const pad = d.pad as Record<string, Record<string, unknown>> | undefined;
  for (const ctx of CONTEXTS) {
    const k = keys?.[ctx];
    if (k && typeof k === 'object') {
      for (const id of CONTEXT_BINDS[ctx]) {
        const v = k[id];
        if (Array.isArray(v) && v.every((x) => typeof x === 'string')) {
          c.keys[ctx][id] = (v as string[]).slice(0, 4);
        }
      }
      // Pause always keeps Escape.
      const p = c.keys[ctx].pause ?? [];
      if (!p.includes('Escape')) c.keys[ctx].pause = ['Escape', ...p];
    }
    const pm = pad?.[ctx];
    if (pm && typeof pm === 'object') {
      const next: PadMap = {};
      for (const id of CONTEXT_BINDS[ctx]) {
        const v = pm[id];
        if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 16 && !isAxis(id)) next[id as Action] = v;
      }
      if (Object.keys(next).length > 0) c.pad[ctx] = next;
    }
  }
  const m = d.mouse as Record<string, unknown> | undefined;
  if (m) {
    c.mouse.sensitivity = clampNum(m.sensitivity, 0.2, 4, 1);
    c.mouse.invertY = m.invertY === true;
    c.mouse.wheel = m.wheel === 'throttle' ? 'throttle' : 'zoom';
  }
  const g = d.gamepad as Record<string, unknown> | undefined;
  if (g) {
    c.gamepad.deadzone = clampNum(g.deadzone, 0.02, 0.5, 0.15);
    c.gamepad.sensitivity = clampNum(g.sensitivity, 0.3, 3, 1);
    c.gamepad.invertY = g.invertY === true;
    c.gamepad.vibration = g.vibration !== false;
  }
  return c;
}

/** Radial dead zone with rescaling, so the usable range still reaches ±1. */
export function applyDeadzone(v: number, deadzone: number): number {
  const a = Math.abs(v);
  if (a <= deadzone) return 0;
  return Math.sign(v) * Math.min(1, (a - deadzone) / (1 - deadzone));
}

export interface RebindResult {
  /** Binds in the same context that lost this code. */
  displaced: BindId[];
}

/**
 * Live controls: lookups for devices, rebinding for the menu. Lookup tables are rebuilt
 * after every change.
 */
export class Controls {
  private data: ControlsData;
  private actionByCode = new Map<string, Action>();
  private listeners = new Set<() => void>();

  constructor(data: ControlsData = defaultControls()) {
    this.data = data;
    this.rebuild();
  }

  get value(): ControlsData {
    return this.data;
  }

  onChange(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private changed(): void {
    this.rebuild();
    this.listeners.forEach((l) => l());
  }

  private rebuild(): void {
    this.actionByCode.clear();
    for (const ctx of CONTEXTS) {
      for (const [id, codes] of Object.entries(this.data.keys[ctx])) {
        if (isAxis(id as BindId)) continue;
        for (const code of codes ?? []) this.actionByCode.set(`${ctx}:${code}`, id as Action);
      }
    }
  }

  /** Discrete action for a key / mouse code in a context. */
  action(ctx: InputContext, code: string): Action | undefined {
    return this.actionByCode.get(`${ctx}:${code}`);
  }

  codes(ctx: InputContext, id: BindId): string[] {
    return this.data.keys[ctx][id] ?? [];
  }

  /** True when any code of this bind is in the held set. */
  held(ctx: InputContext, id: BindId, held: ReadonlySet<string>): boolean {
    const c = this.data.keys[ctx][id];
    if (!c) return false;
    for (const code of c) if (held.has(code)) return true;
    return false;
  }

  /** Any code used in this context (to suppress browser defaults such as F5 or Tab). */
  isBound(ctx: InputContext, code: string): boolean {
    for (const codes of Object.values(this.data.keys[ctx])) if (codes?.includes(code)) return true;
    return false;
  }

  padAction(ctx: InputContext, button: number): Action | undefined {
    for (const [a, b] of Object.entries(this.data.pad[ctx])) if (b === button) return a as Action;
    return undefined;
  }

  padButton(ctx: InputContext, action: Action): number | undefined {
    return this.data.pad[ctx][action];
  }

  /**
   * Binds `code` to `id` in `ctx`. `slot` 0 replaces the primary key, 1 the secondary
   * (appending when absent). The code is removed from every other bind of the context.
   */
  rebind(ctx: InputContext, id: BindId, code: string, slot = 0): RebindResult | null {
    if (RESERVED_CODES.includes(code) || id === 'pause') return null;
    const map = this.data.keys[ctx];
    const displaced: BindId[] = [];
    for (const [other, codes] of Object.entries(map) as [BindId, string[]][]) {
      if (other === id || !codes?.includes(code)) continue;
      map[other] = codes.filter((c) => c !== code);
      displaced.push(other);
    }
    const cur = [...(map[id] ?? [])].filter((c) => c !== code);
    if (slot <= 0 || cur.length === 0) cur.unshift(code);
    else cur.splice(Math.min(slot, cur.length), cur[slot] !== undefined ? 1 : 0, code);
    map[id] = cur.slice(0, 4);
    this.changed();
    return { displaced };
  }

  /** Removes all keys of a bind except reserved ones. */
  clear(ctx: InputContext, id: BindId): void {
    if (id === 'pause') return;
    this.data.keys[ctx][id] = [];
    this.changed();
  }

  rebindPad(ctx: InputContext, action: Action, button: number): Action[] {
    if (action === 'pause') return [];
    const map = this.data.pad[ctx];
    const displaced: Action[] = [];
    for (const [a, b] of Object.entries(map) as [Action, number][]) {
      if (a !== action && b === button) {
        delete map[a];
        displaced.push(a);
      }
    }
    map[action] = button;
    this.changed();
    return displaced;
  }

  setMouse(patch: Partial<ControlsData['mouse']>): void {
    this.data.mouse = { ...this.data.mouse, ...patch };
    this.changed();
  }

  setGamepad(patch: Partial<ControlsData['gamepad']>): void {
    this.data.gamepad = { ...this.data.gamepad, ...patch };
    this.changed();
  }

  reset(): void {
    this.data = defaultControls();
    this.changed();
  }

  serialize(): string {
    return JSON.stringify(this.data);
  }
}

export const CONTROLS_KEY = 'lunar-beyond.controls';

/** Human-readable label of a code without a layout map (fallback). */
export function codeLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const punct: Record<string, string> = { Period: '.', Comma: ',', Slash: '/', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`', Backslash: '\\' };
  if (punct[code]) return punct[code];
  if (code === 'NumpadAdd') return 'Num +';
  if (code === 'NumpadSubtract') return 'Num -';
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

/** Standard-mapping button glyphs (Xbox naming, the most common on Windows). */
export const PAD_BUTTON_LABELS = [
  'A',
  'B',
  'X',
  'Y',
  'LB',
  'RB',
  'LT',
  'RT',
  'Back',
  'Start',
  'L3',
  'R3',
  'D↑',
  'D↓',
  'D←',
  'D→',
  'Home',
];
