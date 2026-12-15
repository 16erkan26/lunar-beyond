import type { InputContext } from './actions';
import type { BindId, Controls } from './controls';
import type { InputManager, InputSource } from './inputManager';
import { DoublePressGuard } from './stageGuard';

const THROTTLE_KEY_RATE = 0.5;

/** Keys the browser would otherwise act on (reload, focus change, find, scroll). */
const BROWSER_KEYS = new Set(['F5', 'F9', 'F3', 'Tab', 'Space', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/**
 * Keyboard (and mouse buttons, which arrive as `Mouse0..2` pseudo codes via `press`).
 * Reads the live rebindable `Controls`; emits only actions and axis values.
 */
export class KeyboardSource implements InputSource {
  private held = new Set<string>();
  private readonly onDown: (e: KeyboardEvent) => void;
  private readonly onUp: (e: KeyboardEvent) => void;
  private readonly onBlur: () => void;
  /** Stage separation needs a second press within 2 s. */
  readonly stageGuard = new DoublePressGuard(2);
  /** Called for every key press (device tracking). */
  onActivity: (() => void) | null = null;

  constructor(
    private readonly manager: InputManager,
    private readonly controls: Controls,
    private readonly target: Window = window,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {
    this.onDown = (e) => {
      if (isTextField(e.target)) return;
      if (this.manager.capture) {
        // The controls menu is listening for a new binding.
        e.preventDefault();
        if (!e.repeat) this.manager.capture(e.code);
        return;
      }
      this.onActivity?.();
      const bound = this.press(e.code, e.repeat);
      if (bound || BROWSER_KEYS.has(e.code)) e.preventDefault();
      this.held.add(e.code);
    };
    this.onUp = (e) => this.release(e.code);
    this.onBlur = () => this.held.clear();
    target.addEventListener('keydown', this.onDown);
    target.addEventListener('keyup', this.onUp);
    target.addEventListener('blur', this.onBlur);
  }

  /** A key or mouse-button press. Returns true when the code is bound in this context. */
  press(code: string, repeat = false): boolean {
    const ctx = this.manager.context;
    const action = this.controls.action(ctx, code);
    if (action && !repeat) {
      if (action === 'stage') {
        if (this.stageGuard.press(this.now()) === 'confirmed') this.manager.trigger('stage');
        else this.manager.hint({ kind: 'stageArmed' });
      } else {
        this.manager.trigger(action);
      }
    }
    if (code.startsWith('Mouse')) this.held.add(code);
    return !!action || this.controls.isBound(ctx, code);
  }

  release(code: string): void {
    this.held.delete(code);
  }

  /** Forget held keys (e.g. when the game pauses or focus moves to a panel). */
  releaseAll(): void {
    this.held.clear();
  }

  private on(ctx: InputContext, id: BindId): number {
    return this.controls.held(ctx, id, this.held) ? 1 : 0;
  }

  poll(into: InputManager): void {
    const c = into.context;
    if (c === 'lander') {
      // moveX = roll, moveY = pitch (forward +), moveUp = yaw (right +).
      into.addMove(
        this.on(c, 'rollRight') - this.on(c, 'rollLeft'),
        this.on(c, 'pitchDown') - this.on(c, 'pitchUp'),
        this.on(c, 'yawRight') - this.on(c, 'yawLeft'),
      );
      into.addThrottleRate((this.on(c, 'throttleUp') - this.on(c, 'throttleDown')) * THROTTLE_KEY_RATE);
      return;
    }
    const x = this.on(c, 'moveRight') - this.on(c, 'moveLeft');
    const y = this.on(c, 'moveForward') - this.on(c, 'moveBack');
    if (c === 'eva') {
      into.addMove(x, y, this.on(c, 'lope'));
      return;
    }
    if (c === 'interior') {
      into.addMove(x, y, this.on(c, 'moveUp') - this.on(c, 'moveDown'));
      return;
    }
    into.addThrottleRate((this.on(c, 'throttleUp') - this.on(c, 'throttleDown')) * THROTTLE_KEY_RATE);
    into.addPitch(this.on(c, 'pitchDown') - this.on(c, 'pitchUp'));
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onDown);
    this.target.removeEventListener('keyup', this.onUp);
    this.target.removeEventListener('blur', this.onBlur);
  }
}

function isTextField(t: EventTarget | null): boolean {
  const tag = (t as { tagName?: string } | null)?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
