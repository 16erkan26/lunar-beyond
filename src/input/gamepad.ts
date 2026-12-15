import { applyDeadzone, PAD_AXES, PAD_STAGE_HOLD, type Controls } from './controls';
import type { InputManager, InputSource } from './inputManager';
import { HoldGuard } from './stageGuard';

/** Minimal view of a Gamepad (lets tests feed fake pads). */
export interface PadLike {
  index: number;
  connected: boolean;
  mapping?: string;
  buttons: readonly { pressed: boolean; value: number }[];
  axes: readonly number[];
  vibrationActuator?: { playEffect?: (type: string, params: Record<string, number>) => Promise<unknown> } | null;
}

const LOOK_RATE = 0.02;

function defaultPads(): readonly (PadLike | null)[] {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
  return navigator.getGamepads() as unknown as (PadLike | null)[];
}

/**
 * Standard Gamepad API source. Buttons are edge-detected into actions through the
 * rebindable `Controls`; sticks and triggers feed the axes with an adjustable dead zone
 * and sensitivity. Stage separation requires holding its button (`PAD_STAGE_HOLD`).
 */
export class GamepadSource implements InputSource {
  private prev = new Map<number, boolean[]>();
  private readonly stageHold = new HoldGuard(PAD_STAGE_HOLD);
  private lastT = -1;
  /** Index of the pad that was used last (for rumble). */
  activeIndex: number | null = null;
  onActivity: (() => void) | null = null;

  constructor(
    private readonly controls: Controls,
    private readonly pads: () => readonly (PadLike | null)[] = defaultPads,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {}

  connectedCount(): number {
    return this.pads().filter((p) => p && p.connected).length;
  }

  poll(into: InputManager): void {
    const t = this.now();
    const dt = this.lastT < 0 ? 0 : Math.min(0.1, t - this.lastT);
    this.lastT = t;
    const cfg = this.controls.value.gamepad;
    const dz = (v: number) => applyDeadzone(v, cfg.deadzone);
    const ctx = into.context;
    let stagePressed = false;
    for (const gp of this.pads()) {
      if (!gp || !gp.connected) continue;
      const prev = this.prev.get(gp.index) ?? [];
      const now = gp.buttons.map((b) => b.pressed);
      let active = false;
      now.forEach((pressed, i) => {
        if (pressed && !prev[i]) {
          active = true;
          if (into.capture) {
            into.capture(`Pad${i}`);
            return;
          }
          const a = this.controls.padAction(ctx, i);
          if (a && a !== 'stage') into.trigger(a);
        }
      });
      const stageBtn = this.controls.padButton(ctx, 'stage');
      if (stageBtn !== undefined && now[stageBtn]) stagePressed = true;
      this.prev.set(gp.index, now);
      if (into.capture) continue;

      const ax = (i: number) => dz(gp.axes[i] ?? 0);
      const lx = ax(0);
      const ly = -ax(1);
      const rx = ax(2) * cfg.sensitivity;
      const ry = ax(3) * cfg.sensitivity * (cfg.invertY ? -1 : 1);
      const rt = gp.buttons[PAD_AXES.throttleUp]?.value ?? 0;
      const lt = gp.buttons[PAD_AXES.throttleDown]?.value ?? 0;
      const rb = gp.buttons[PAD_AXES.bumperRight]?.pressed ? 1 : 0;
      const lb = gp.buttons[PAD_AXES.bumperLeft]?.pressed ? 1 : 0;
      if (Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) + rt + lt > 0.05) active = true;
      if (active) {
        this.activeIndex = gp.index;
        this.onActivity?.();
      }
      into.addLook(rx * LOOK_RATE, ry * LOOK_RATE);
      if (ctx === 'lander') {
        into.addMove(lx, ly, rb - lb);
        into.addThrottleRate((rt - lt) * 0.6);
      } else if (ctx === 'eva') {
        into.addMove(lx, ly, rt > 0.5 ? 1 : 0);
      } else if (ctx === 'interior') {
        into.addMove(lx, ly, rb - lb);
      } else {
        into.addThrottleRate((rt - lt) * 0.6);
        into.addPitch(lx);
        if (rb) into.addZoom(-0.03);
        if (lb) into.addZoom(0.03);
      }
    }
    if (into.capture) return;
    const h = this.stageHold.update(stagePressed, dt);
    if (stagePressed && !h.fire && h.progress < 1) into.hint({ kind: 'stageHold', progress: h.progress });
    if (h.fire) into.trigger('stage');
  }

  /**
   * Rumble on the last used pad (Chromium / Edge `vibrationActuator`; silently ignored
   * where unsupported). Magnitudes 0..1, duration in ms.
   */
  rumble(strong: number, weak: number, ms: number): void {
    if (!this.controls.value.gamepad.vibration || this.activeIndex === null) return;
    const gp = this.pads()[this.activeIndex];
    const act = gp?.vibrationActuator;
    if (!act?.playEffect) return;
    try {
      void act
        .playEffect('dual-rumble', {
          startDelay: 0,
          duration: ms,
          strongMagnitude: Math.min(1, Math.max(0, strong)),
          weakMagnitude: Math.min(1, Math.max(0, weak)),
        })
        .catch(() => undefined);
    } catch {
      /* unsupported */
    }
  }

  dispose(): void {
    this.prev.clear();
  }
}

/**
 * Continuous engine rumble: re-triggers short effects while the engine burns, scaled
 * with thrust. Call every frame.
 */
export class EngineRumble {
  private t = 0;

  constructor(private readonly pad: GamepadSource) {}

  update(dt: number, level: number): void {
    this.t -= dt;
    if (level < 0.05 || this.t > 0) return;
    this.t = 0.1;
    this.pad.rumble(level * 0.35, level * 0.15, 130);
  }
}
