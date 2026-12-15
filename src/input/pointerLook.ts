import { capturePointer } from '../ui/dom';
import type { InputManager } from './inputManager';

/**
 * Camera look/zoom from the 3D view: one-finger / mouse drag rotates, two-finger pinch
 * zooms (the mouse wheel is handled by `MouseSource`). Uses Pointer Events so touch and mouse share one code path.
 */
export class PointerLook {
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private readonly handlers: [keyof HTMLElementEventMap, EventListener][];

  constructor(
    private readonly el: HTMLElement,
    private readonly manager: InputManager,
  ) {
    const down = (e: PointerEvent) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      capturePointer(el, e.pointerId);
      if (this.pointers.size === 2) this.pinchDist = this.distance();
    };
    const move = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const w = Math.max(1, el.clientWidth);
      if (this.pointers.size === 1) {
        this.manager.addLook((e.clientX - p.x) / w, (e.clientY - p.y) / w);
      }
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size === 2) {
        const d = this.distance();
        if (this.pinchDist > 0) this.manager.addZoom((this.pinchDist - d) / w);
        this.pinchDist = d;
      }
    };
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinchDist = this.pointers.size === 2 ? this.distance() : 0;
    };
    this.handlers = [
      ['pointerdown', down as EventListener],
      ['pointermove', move as EventListener],
      ['pointerup', up as EventListener],
      ['pointercancel', up as EventListener],
    ];
    for (const [type, h] of this.handlers) el.addEventListener(type, h, { passive: true });
  }

  private distance(): number {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  dispose(): void {
    for (const [type, h] of this.handlers) this.el.removeEventListener(type, h);
  }
}
