type Child = Node | string | null | undefined | false;

export interface ElOptions {
  class?: string;
  text?: string;
  attrs?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>;
}

/** Tiny DOM builder. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: ElOptions = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (opts.class) e.className = opts.class;
  if (opts.text !== undefined) e.textContent = opts.text;
  if (opts.attrs) for (const [k, v] of Object.entries(opts.attrs)) e.setAttribute(k, v);
  if (opts.on) {
    for (const [k, fn] of Object.entries(opts.on)) if (fn) e.addEventListener(k, fn as EventListener);
  }
  for (const c of children) if (c) e.append(c);
  return e;
}

/** Button that reacts on pointer-up (fast on touch, no 300 ms delay, no ghost clicks). */
export function button(text: string, onPress: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', { class: `interactive ${cls}`.trim(), text, attrs: { type: 'button' } });
  b.addEventListener('click', (e) => {
    e.preventDefault();
    if (!b.disabled) onPress();
  });
  return b;
}

export function setText(node: HTMLElement, text: string): void {
  // Buttons may carry a key badge (<kbd class="btn-key">) after their label: keep it.
  const badge = node.lastElementChild;
  if (badge && badge.tagName === 'KBD' && badge.classList.contains('btn-key')) {
    const first = node.firstChild;
    if (first && first.nodeType === Node.TEXT_NODE) {
      if (first.nodeValue !== text) first.nodeValue = text;
    } else node.insertBefore(document.createTextNode(text), badge);
    return;
  }
  if (node.textContent !== text) node.textContent = text;
}

export function toggleClass(node: HTMLElement, cls: string, on: boolean): void {
  if (node.classList.contains(cls) !== on) node.classList.toggle(cls, on);
}

/**
 * Pointer capture that never throws: browsers refuse it (InvalidStateError) for a pointer
 * that is no longer active, e.g. a mouse button released before the handler ran, or while
 * the pointer is locked.
 */
export function capturePointer(target: Element, pointerId: number): void {
  try {
    target.setPointerCapture?.(pointerId);
  } catch {
    /* capture is only a convenience: the control still works without it */
  }
}
