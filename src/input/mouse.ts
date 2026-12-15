import type { Controls } from './controls';
import type { InputManager, InputSource } from './inputManager';
import type { KeyboardSource } from './keyboard';

/**
 * Mouse for PC: buttons (bound like keys as Mouse0/1/2), pointer-lock mouse look while
 * walking (ship interior, EVA), and the wheel (zoom or throttle, configurable).
 * Drag-to-look without lock stays in `PointerLook` (shared with touch).
 */
export class MouseSource implements InputSource {
  private locked = false;
  private expectUnlock = false;
  private readonly handlers: [EventTarget, string, EventListener, AddEventListenerOptions?][] = [];
  /** Whether the current view wants a captured cursor (set by the game every frame). */
  wantLock: () => boolean = () => false;
  /** The lock ended without the game asking (Esc, alt-tab): the game pauses. */
  onLockLost: (() => void) | null = null;
  onActivity: (() => void) | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly manager: InputManager,
    private readonly controls: Controls,
    private readonly keys: KeyboardSource,
  ) {
    const doc = el.ownerDocument;
    this.listen(el, 'pointerdown', ((e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      this.onActivity?.();
      if (this.manager.capture) {
        e.preventDefault();
        this.manager.capture(`Mouse${e.button}`);
        return;
      }
      if (!this.locked && this.wantLock()) {
        // The first click only captures the cursor.
        this.request();
        return;
      }
      this.keys.press(`Mouse${e.button}`);
    }) as EventListener);
    this.listen(doc, 'pointerup', ((e: PointerEvent) => {
      if (e.pointerType === 'mouse') this.keys.release(`Mouse${e.button}`);
    }) as EventListener);
    this.listen(doc, 'mousemove', ((e: MouseEvent) => {
      if (!this.locked) return;
      const w = Math.max(1, el.clientWidth);
      const s = this.controls.value.mouse.sensitivity;
      const inv = this.controls.value.mouse.invertY ? -1 : 1;
      this.manager.addLook((e.movementX / w) * s, (e.movementY / w) * s * inv);
    }) as EventListener);
    this.listen(
      el,
      'wheel',
      ((e: WheelEvent) => {
        e.preventDefault();
        this.onActivity?.();
        const ctx = this.manager.context;
        const throttle = this.controls.value.mouse.wheel === 'throttle' && (ctx === 'flight' || ctx === 'lander');
        // One notch ≈ 5 % throttle, or one zoom step.
        if (throttle) this.manager.addThrottleStep(-Math.sign(e.deltaY) * 0.05);
        else this.manager.addZoom(Math.sign(e.deltaY) * 0.06);
      }) as EventListener,
      { passive: false },
    );
    this.listen(doc, 'pointerlockchange', (() => {
      const now = doc.pointerLockElement === el;
      if (this.locked && !now && !this.expectUnlock) this.onLockLost?.();
      this.locked = now;
      this.expectUnlock = false;
      doc.body.classList.toggle('pointer-locked', now);
    }) as EventListener);
  }

  private listen(t: EventTarget, type: string, h: EventListener, opts?: AddEventListenerOptions): void {
    t.addEventListener(type, h, opts);
    this.handlers.push([t, type, h, opts]);
  }

  get isLocked(): boolean {
    return this.locked;
  }

  private request(): void {
    try {
      const r = (this.el.requestPointerLock as (o?: unknown) => Promise<void> | void).call(this.el);
      if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined);
    } catch {
      /* not allowed (e.g. iframe sandbox) */
    }
  }

  /** Releases the cursor without treating it as a focus loss. */
  release(): void {
    if (!this.locked) return;
    this.expectUnlock = true;
    this.el.ownerDocument.exitPointerLock?.();
  }

  poll(): void {
    if (this.locked && !this.wantLock()) this.release();
  }

  dispose(): void {
    this.release();
    for (const [t, type, h, o] of this.handlers) t.removeEventListener(type, h, o);
  }
}
