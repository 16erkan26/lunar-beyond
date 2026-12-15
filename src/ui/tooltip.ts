/**
 * Mouse tooltips for the PC layout. Any element with `data-tip` (and optionally
 * `data-key`, a shortcut label) shows a tooltip after a short hover. Touch devices never
 * see them (pointer type filter), so the mobile UI is unchanged.
 */
export class Tooltips {
  readonly root = document.createElement('div');
  private timer: number | null = null;
  private target: HTMLElement | null = null;
  private readonly handlers: [string, EventListener][] = [];

  constructor(private readonly host: HTMLElement) {
    this.root.className = 'tooltip hidden';
    this.root.setAttribute('role', 'tooltip');
    // On the body, outside the (possibly zoomed) #ui, so its fixed position matches the screen.
    document.body.append(this.root);
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const t = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip]');
      if (t === this.target) return;
      this.hide();
      if (!t) return;
      this.target = t;
      this.timer = window.setTimeout(() => this.show(t), 450);
    };
    const out = (e: PointerEvent) => {
      const to = e.relatedTarget as HTMLElement | null;
      if (this.target && to && this.target.contains(to)) return;
      if (!(e.target as HTMLElement | null)?.closest('[data-tip]')) return;
      this.hide();
    };
    const down = () => this.hide();
    this.handlers.push(['pointerover', over as EventListener], ['pointerout', out as EventListener], ['pointerdown', down]);
    for (const [type, h] of this.handlers) host.addEventListener(type, h);
  }

  private show(t: HTMLElement): void {
    if (!t.isConnected) return;
    const tip = t.dataset.tip ?? '';
    const key = t.dataset.key ?? '';
    this.root.replaceChildren();
    const text = document.createElement('span');
    text.textContent = tip;
    this.root.append(text);
    if (key) {
      const k = document.createElement('kbd');
      k.textContent = key;
      this.root.append(k);
    }
    this.root.classList.remove('hidden');
    const r = t.getBoundingClientRect();
    const w = this.root.offsetWidth;
    const h = this.root.offsetHeight;
    let x = r.left + r.width / 2 - w / 2;
    let y = r.bottom + 8;
    if (y + h > window.innerHeight - 4) y = r.top - h - 8;
    x = Math.max(4, Math.min(window.innerWidth - w - 4, x));
    this.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(4, y))}px)`;
  }

  hide(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.target = null;
    this.root.classList.add('hidden');
  }

  dispose(): void {
    this.hide();
    for (const [type, h] of this.handlers) this.host.removeEventListener(type, h);
  }
}

/** Adds a tooltip (and optional shortcut badge) to an element; returns it for chaining. */
export function tip<T extends HTMLElement>(e: T, text: string, key = ''): T {
  e.dataset.tip = text;
  if (key) e.dataset.key = key;
  else delete e.dataset.key;
  return e;
}
