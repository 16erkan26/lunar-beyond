import type { ActiveDevice } from './inputManager';

/**
 * Tracks which input device the player is using right now (touch, keyboard + mouse,
 * gamepad) so on-screen hints and layout can follow it mid-game, e.g. plugging in a
 * gamepad switches the key labels to pad buttons.
 */
export class DeviceTracker {
  private current: ActiveDevice;
  private listeners = new Set<(d: ActiveDevice) => void>();
  gamepads = 0;

  constructor(initial: ActiveDevice) {
    this.current = initial;
  }

  get active(): ActiveDevice {
    return this.current;
  }

  report(d: ActiveDevice): void {
    if (d === this.current) return;
    this.current = d;
    this.listeners.forEach((l) => l(d));
  }

  onChange(l: (d: ActiveDevice) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}
