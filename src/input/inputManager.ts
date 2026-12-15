import type { Action, InputContext, InputFrame } from './actions';

/** Transient UI hints raised by devices (shown by the game, never game logic). */
export type InputHint =
  | { kind: 'stageArmed' }
  | { kind: 'stageHold'; progress: number };

/** Which kind of device the player used last (drives on-screen hints). */
export type ActiveDevice = 'touch' | 'kbm' | 'pad';

/** A device that contributes continuous values each frame (keyboard, gamepad). */
export interface InputSource {
  poll(into: InputManager): void;
  dispose(): void;
}

/**
 * Collects actions and axis values from all devices and hands the game one merged
 * `InputFrame` per rendered frame. The game never reads devices directly.
 */
export class InputManager {
  private actions: Action[] = [];
  private throttleAbsolute: number | null = null;
  private throttleRate = 0;
  private throttleStep = 0;
  private pitch = 0;
  private lookX = 0;
  private lookY = 0;
  private zoom = 0;
  private sources: InputSource[] = [];
  /** Pitch held by on-screen buttons, combined with device pitch. */
  private touchPitch = 0;
  private moveX = 0;
  private moveY = 0;
  private moveUp = 0;
  /** Held by the on-screen joystick / up-down buttons. */
  private touchMove = { x: 0, y: 0, up: 0 };
  private hints: InputHint[] = [];
  enabled = true;
  /**
   * When set, the next key / mouse button / gamepad button is delivered here instead of
   * being treated as input (controls menu rebinding).
   */
  capture: ((code: string) => void) | null = null;
  /** Active control set; devices read it to pick their bindings. */
  context: InputContext = 'flight';

  addSource(s: InputSource): void {
    this.sources.push(s);
  }

  trigger(a: Action): void {
    if (this.enabled) this.actions.push(a);
  }

  hint(h: InputHint): void {
    this.hints.push(h);
  }

  /** Hints raised since the last call. */
  drainHints(): InputHint[] {
    return this.hints.splice(0);
  }

  setThrottle(value: number): void {
    this.throttleAbsolute = value;
  }

  addThrottleRate(rate: number): void {
    this.throttleRate += rate;
  }

  addThrottleStep(delta: number): void {
    this.throttleStep += delta;
  }

  addPitch(p: number): void {
    this.pitch += p;
  }

  setTouchPitch(p: number): void {
    this.touchPitch = p;
  }

  addLook(dx: number, dy: number): void {
    this.lookX += dx;
    this.lookY += dy;
  }

  addZoom(z: number): void {
    this.zoom += z;
  }

  addMove(x: number, y: number, up: number): void {
    this.moveX += x;
    this.moveY += y;
    this.moveUp += up;
  }

  setTouchMove(x: number, y: number): void {
    this.touchMove.x = x;
    this.touchMove.y = y;
  }

  setTouchUp(up: number): void {
    this.touchMove.up = up;
  }

  /** Polls devices and returns the merged frame; resets per-frame accumulators. */
  frame(): InputFrame {
    for (const s of this.sources) s.poll(this);
    const f: InputFrame = {
      actions: this.actions,
      throttleAbsolute: this.throttleAbsolute,
      throttleRate: Math.max(-1, Math.min(1, this.throttleRate)),
      throttleStep: this.throttleStep,
      pitch: Math.max(-1, Math.min(1, this.pitch + this.touchPitch)),
      lookX: this.lookX,
      lookY: this.lookY,
      zoom: this.zoom,
      moveX: clamp1(this.moveX + this.touchMove.x),
      moveY: clamp1(this.moveY + this.touchMove.y),
      moveUp: clamp1(this.moveUp + this.touchMove.up),
    };
    this.actions = [];
    this.throttleAbsolute = null;
    this.throttleRate = 0;
    this.throttleStep = 0;
    this.pitch = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.zoom = 0;
    this.moveX = 0;
    this.moveY = 0;
    this.moveUp = 0;
    if (!this.enabled) {
      f.actions = [];
    }
    return f;
  }

  dispose(): void {
    this.sources.forEach((s) => s.dispose());
    this.sources = [];
  }
}

function clamp1(v: number): number {
  return Math.max(-1, Math.min(1, v));
}
