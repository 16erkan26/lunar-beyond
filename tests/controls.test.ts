import { describe, expect, it } from 'vitest';
import {
  applyDeadzone,
  CONTEXT_BINDS,
  CONTEXTS,
  Controls,
  defaultControls,
  isAxis,
  parseControls,
  PAD_STAGE_HOLD,
} from '../src/input/controls';
import { classifyPlatform, isUltrawide, resolutionClass, type PlatformProbe } from '../src/input/device';
import { DeviceTracker } from '../src/input/deviceTracker';
import { GamepadSource, type PadLike } from '../src/input/gamepad';
import { InputManager } from '../src/input/inputManager';
import { KeyboardSource } from '../src/input/keyboard';
import { DoublePressGuard, HoldGuard } from '../src/input/stageGuard';

/** Minimal window stand-in: lets the keyboard source run under Node. */
class FakeWindow {
  private l = new Map<string, ((e: unknown) => void)[]>();
  addEventListener(t: string, f: (e: unknown) => void): void {
    this.l.set(t, [...(this.l.get(t) ?? []), f]);
  }
  removeEventListener(t: string, f: (e: unknown) => void): void {
    this.l.set(t, (this.l.get(t) ?? []).filter((x) => x !== f));
  }
  key(type: 'keydown' | 'keyup', code: string, repeat = false): { prevented: boolean } {
    const ev = { code, repeat, target: null, prevented: false, preventDefault() { this.prevented = true; } };
    for (const f of this.l.get(type) ?? []) f(ev);
    return ev;
  }
}

function keyboard(ctx: 'flight' | 'interior' | 'lander' | 'eva' = 'flight') {
  const m = new InputManager();
  m.context = ctx;
  const c = new Controls();
  const w = new FakeWindow();
  let now = 0;
  const k = new KeyboardSource(m, c, w as unknown as Window, () => now);
  m.addSource(k);
  return { m, c, w, k, setNow: (t: number) => (now = t) };
}

function pad(buttons: number[] = [], axes: number[] = [0, 0, 0, 0]): PadLike {
  return {
    index: 0,
    connected: true,
    mapping: 'standard',
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i), value: buttons.includes(i) ? 1 : 0 })),
    axes,
  };
}

describe('default key map (Phase 4 spec)', () => {
  const c = new Controls();
  it('flight: Shift/Ctrl throttle, Z/X full/cut, W/S pitch, Space stage, C camera, P auto, Esc pause, F5/F9', () => {
    expect(c.codes('flight', 'throttleUp')[0]).toBe('ShiftLeft');
    expect(c.codes('flight', 'throttleDown')[0]).toBe('ControlLeft');
    expect(c.action('flight', 'KeyZ')).toBe('throttleMax');
    expect(c.action('flight', 'KeyX')).toBe('throttleCut');
    expect(c.codes('flight', 'pitchDown')).toContain('KeyW');
    expect(c.codes('flight', 'pitchUp')).toContain('KeyS');
    expect(c.action('flight', 'Space')).toBe('stage');
    expect(c.action('flight', 'KeyC')).toBe('toggleCamera');
    expect(c.action('flight', 'KeyP')).toBe('guidanceAuto');
    for (const ctx of CONTEXTS) {
      expect(c.action(ctx, 'Escape')).toBe('pause');
      expect(c.action(ctx, 'F5')).toBe('quickSave');
      expect(c.action(ctx, 'F9')).toBe('quickLoad');
    }
  });
  it('interior: WASD walk, Space up/jump, Ctrl crouch, E interact, F / left click grab', () => {
    expect(c.codes('interior', 'moveForward')[0]).toBe('KeyW');
    expect(c.codes('interior', 'moveUp')).toContain('Space');
    expect(c.codes('interior', 'moveDown')).toContain('ControlLeft');
    expect(c.action('interior', 'KeyE')).toBe('interact');
    expect(c.action('interior', 'KeyF')).toBe('grab');
    expect(c.action('interior', 'Mouse0')).toBe('grab');
  });
  it('lander: Q/E roll, A/D yaw, G gear, P autopilot handover', () => {
    expect(c.codes('lander', 'rollLeft')).toContain('KeyQ');
    expect(c.codes('lander', 'rollRight')).toContain('KeyE');
    expect(c.codes('lander', 'yawLeft')).toContain('KeyA');
    expect(c.action('lander', 'KeyG')).toBe('gear');
    expect(c.action('lander', 'KeyP')).toBe('takeover');
  });
  it('no key is bound twice inside one context', () => {
    const d = defaultControls();
    for (const ctx of CONTEXTS) {
      const seen = new Map<string, string>();
      for (const [id, codes] of Object.entries(d.keys[ctx])) {
        for (const code of codes ?? []) {
          expect(seen.get(code), `${ctx}: ${code} on ${id} and ${seen.get(code)}`).toBeUndefined();
          seen.set(code, id);
        }
      }
    }
  });
  it('every bind listed in the menu has at least one default key', () => {
    for (const ctx of CONTEXTS) for (const id of CONTEXT_BINDS[ctx]) expect(c.codes(ctx, id).length, `${ctx}.${id}`).toBeGreaterThan(0);
  });
});

describe('rebinding', () => {
  it('moves a key and reports the bind it was taken from', () => {
    const c = new Controls();
    let changes = 0;
    c.onChange(() => changes++);
    const r = c.rebind('flight', 'toggleCamera', 'KeyN');
    expect(r?.displaced).toEqual(['nav']);
    expect(c.action('flight', 'KeyN')).toBe('toggleCamera');
    expect(c.codes('flight', 'nav')).not.toContain('KeyN');
    // Other contexts keep their own map.
    expect(c.action('interior', 'KeyN')).toBe('nav');
    expect(changes).toBe(1);
  });
  it('secondary slot appends; Esc and the pause bind cannot be changed', () => {
    const c = new Controls();
    c.rebind('flight', 'burn', 'KeyY', 1);
    expect(c.codes('flight', 'burn')).toEqual(['KeyB', 'KeyY']);
    expect(c.rebind('flight', 'burn', 'Escape')).toBeNull();
    expect(c.rebind('flight', 'pause', 'KeyQ')).toBeNull();
    expect(c.action('flight', 'Escape')).toBe('pause');
  });
  it('gamepad rebinding displaces the previous owner', () => {
    const c = new Controls();
    const d = c.rebindPad('flight', 'nav', 0);
    expect(d).toContain('stage');
    expect(c.padAction('flight', 0)).toBe('nav');
  });
  it('serialises, parses back, resets', () => {
    const c = new Controls();
    c.rebind('eva', 'build', 'KeyK');
    c.setMouse({ sensitivity: 1.7, wheel: 'throttle' });
    c.setGamepad({ deadzone: 0.25 });
    const back = new Controls(parseControls(c.serialize()));
    expect(back.action('eva', 'KeyK')).toBe('build');
    expect(back.value.mouse.wheel).toBe('throttle');
    expect(back.value.gamepad.deadzone).toBe(0.25);
    back.reset();
    expect(back.value).toEqual(defaultControls());
  });
  it('parse is lenient: garbage gives defaults, Esc always pauses, unknown keys dropped', () => {
    expect(parseControls('not json')).toEqual(defaultControls());
    expect(parseControls(null)).toEqual(defaultControls());
    const raw = JSON.stringify({ version: 1, keys: { flight: { pause: ['KeyQ'], bogus: ['KeyA'], stage: [5] } }, mouse: { sensitivity: 'x' } });
    const p = new Controls(parseControls(raw));
    expect(p.action('flight', 'Escape')).toBe('pause');
    expect(p.value.mouse.sensitivity).toBe(1);
    expect(isAxis('throttleUp')).toBe(true);
  });
});

describe('keyboard source', () => {
  it('maps keys to actions and held keys to axes per context', () => {
    const { m, w } = keyboard('flight');
    w.key('keydown', 'KeyZ');
    w.key('keydown', 'ShiftLeft');
    w.key('keydown', 'KeyW');
    const f = m.frame();
    expect(f.actions).toEqual(['throttleMax']);
    expect(f.throttleRate).toBeGreaterThan(0);
    expect(f.pitch).toBeGreaterThan(0);
    w.key('keyup', 'ShiftLeft');
    w.key('keyup', 'KeyW');
    const g = m.frame();
    expect(g.throttleRate).toBe(0);
    expect(g.pitch).toBe(0);
  });
  it('interior: WASD walk, Space up, Ctrl down (crouch)', () => {
    const { m, w } = keyboard('interior');
    w.key('keydown', 'KeyW');
    w.key('keydown', 'KeyD');
    w.key('keydown', 'ControlLeft');
    const f = m.frame();
    expect(f.moveY).toBe(1);
    expect(f.moveX).toBe(1);
    expect(f.moveUp).toBe(-1);
  });
  it('stage needs a second press inside 2 s; a lone press only arms (hint)', () => {
    const { m, w, setNow } = keyboard('flight');
    w.key('keydown', 'Space');
    expect(m.frame().actions).toEqual([]);
    expect(m.drainHints()).toEqual([{ kind: 'stageArmed' }]);
    w.key('keyup', 'Space');
    setNow(3); // too late: arms again
    w.key('keydown', 'Space');
    w.key('keyup', 'Space');
    expect(m.frame().actions).toEqual([]);
    setNow(4);
    w.key('keydown', 'Space');
    expect(m.frame().actions).toEqual(['stage']);
  });
  it('key repeat does not re-trigger, bound keys suppress the browser default', () => {
    const { m, w } = keyboard('flight');
    expect(w.key('keydown', 'KeyC').prevented).toBe(true);
    w.key('keydown', 'KeyC', true);
    expect(m.frame().actions).toEqual(['toggleCamera']);
    expect(w.key('keydown', 'F5').prevented).toBe(true);
  });
  it('rebinding takes effect immediately; capture swallows the next key', () => {
    const { m, c, w } = keyboard('flight');
    c.rebind('flight', 'toggleCamera', 'KeyO');
    w.key('keydown', 'KeyO');
    expect(m.frame().actions).toEqual(['toggleCamera']);
    let got = '';
    m.capture = (code) => {
      got = code;
      m.capture = null;
    };
    w.key('keydown', 'KeyZ');
    expect(got).toBe('KeyZ');
    expect(m.frame().actions).toEqual([]);
  });
});

describe('gamepad source', () => {
  it('dead zone is rescaled and sticks drive pitch / move', () => {
    expect(applyDeadzone(0.1, 0.15)).toBe(0);
    expect(applyDeadzone(1, 0.15)).toBeCloseTo(1);
    expect(applyDeadzone(-0.575, 0.15)).toBeCloseTo(-0.5);
    const c = new Controls();
    let p = pad([], [0.6, 0, 0, 0]);
    const g = new GamepadSource(c, () => [p], () => 0);
    const m = new InputManager();
    m.addSource(g);
    expect(m.frame().pitch).toBeGreaterThan(0.4);
    m.context = 'interior';
    p = pad([], [0, -1, 0, 0]);
    expect(m.frame().moveY).toBeCloseTo(1);
    c.setGamepad({ deadzone: 0.4 });
    p = pad([], [0.3, 0, 0, 0]);
    expect(m.frame().moveX).toBe(0);
  });
  it('triggers are throttle; buttons are edge-detected actions', () => {
    const c = new Controls();
    let p = pad([7]);
    const m = new InputManager();
    m.addSource(new GamepadSource(c, () => [p], () => 0));
    expect(m.frame().throttleRate).toBeGreaterThan(0);
    p = pad([3]);
    expect(m.frame().actions).toEqual(['toggleCamera']);
    expect(m.frame().actions).toEqual([]); // still held: no repeat
  });
  it('stage separation fires only after holding A for the hold time', () => {
    const c = new Controls();
    let t = 0;
    const m = new InputManager();
    m.addSource(new GamepadSource(c, () => [pad([0])], () => t));
    let fired = 0;
    let hints = 0;
    for (let i = 0; i < 60; i++) {
      t = i / 60;
      fired += m.frame().actions.filter((a) => a === 'stage').length;
      hints += m.drainHints().length;
      if (t < PAD_STAGE_HOLD - 0.05) expect(fired).toBe(0);
    }
    expect(fired).toBe(1);
    expect(hints).toBeGreaterThan(5);
  });
  it('capture receives pad buttons for rebinding', () => {
    const c = new Controls();
    const m = new InputManager();
    m.addSource(new GamepadSource(c, () => [pad([5])], () => 0));
    let got = '';
    m.capture = (code) => (got = code);
    m.frame();
    expect(got).toBe('Pad5');
  });
});

describe('guards, device and platform detection', () => {
  it('double-press and hold guards', () => {
    const d = new DoublePressGuard(2);
    expect(d.press(0)).toBe('armed');
    expect(d.press(1.5)).toBe('confirmed');
    expect(d.press(1.6)).toBe('armed');
    const h = new HoldGuard(0.5);
    expect(h.update(true, 0.3).fire).toBe(false);
    expect(h.update(true, 0.3).fire).toBe(true);
    expect(h.update(true, 0.3).fire).toBe(false);
    h.update(false, 0.1);
    expect(h.update(true, 0.6).fire).toBe(true);
  });
  it('tracks the active device and notifies on change only', () => {
    const t = new DeviceTracker('kbm');
    const seen: string[] = [];
    t.onChange((d) => seen.push(d));
    t.report('kbm');
    t.report('pad');
    t.report('pad');
    t.report('touch');
    expect(seen).toEqual(['pad', 'touch']);
    expect(t.active).toBe('touch');
  });
  it('classifies phones, tablets and desktops (incl. touch laptops and iPadOS)', () => {
    const base: PlatformProbe = { userAgent: 'Windows NT 10.0; Chrome', maxTouchPoints: 0, coarsePrimary: false, fineAny: true, screenW: 1920, screenH: 1080 };
    expect(classifyPlatform(base)).toBe('desktop');
    expect(classifyPlatform({ ...base, maxTouchPoints: 10 })).toBe('desktop');
    expect(classifyPlatform({ ...base, userAgent: 'iPhone OS 18', maxTouchPoints: 5, coarsePrimary: true, fineAny: false, screenW: 393, screenH: 852 })).toBe('phone');
    expect(classifyPlatform({ ...base, userAgent: 'Macintosh; Safari', maxTouchPoints: 5 })).toBe('tablet');
    expect(classifyPlatform({ ...base, userAgent: 'Android 14; Mobile', coarsePrimary: true, fineAny: false })).toBe('phone');
    expect(resolutionClass(1920, 1080, 1)).toBe('1080p');
    expect(resolutionClass(2560, 1440, 1)).toBe('1440p');
    expect(resolutionClass(1920, 1080, 2)).toBe('4k');
    expect(resolutionClass(844, 390, 2)).toBe('small');
    expect(isUltrawide(3440, 1440)).toBe(true);
    expect(isUltrawide(1920, 1080)).toBe(false);
  });
});
