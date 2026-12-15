/**
 * Accidental-press protection for irreversible actions (stage separation).
 * Keyboard / mouse: press twice within the window. Gamepad: hold the button.
 * Touch keeps its single, deliberate on-screen button (unchanged from the mobile version).
 */
export class DoublePressGuard {
  private armedAt = -Infinity;

  constructor(readonly window = 2) {}

  /** Returns 'armed' on the first press, 'confirmed' on a second press inside the window. */
  press(now: number): 'armed' | 'confirmed' {
    if (now - this.armedAt <= this.window) {
      this.armedAt = -Infinity;
      return 'confirmed';
    }
    this.armedAt = now;
    return 'armed';
  }

  armed(now: number): boolean {
    return now - this.armedAt <= this.window;
  }

  reset(): void {
    this.armedAt = -Infinity;
  }
}

export class HoldGuard {
  private held = 0;
  private fired = false;

  constructor(readonly duration = 0.6) {}

  /** Feed the button state each frame. Fires once per hold when the duration is reached. */
  update(pressed: boolean, dt: number): { progress: number; fire: boolean } {
    if (!pressed) {
      this.held = 0;
      this.fired = false;
      return { progress: 0, fire: false };
    }
    this.held += dt;
    if (!this.fired && this.held >= this.duration) {
      this.fired = true;
      return { progress: 1, fire: true };
    }
    return { progress: this.fired ? 1 : Math.min(1, this.held / this.duration), fire: false };
  }
}
