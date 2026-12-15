import { t } from '../i18n/i18n';
import type { CopilotLine } from '../mission/copilot';
import { el } from './dom';

interface Queued {
  text: string;
  priority: number;
}

/** Copilot subtitles: shows one line at a time, critical lines jump the queue. */
export class Subtitles {
  readonly root = el('div', { class: 'subtitle' });
  private queue: Queued[] = [];
  private remaining = 0;
  enabled = true;

  /** Returns the localised text that was queued (for speech). */
  push(line: CopilotLine): string {
    const text = t(line.key, line.params);
    if (line.priority >= 2) {
      this.queue = this.queue.filter((q) => q.priority >= 2);
      this.queue.unshift({ text, priority: line.priority });
      this.remaining = 0;
    } else {
      this.queue.push({ text, priority: line.priority });
      if (this.queue.length > 3) this.queue.splice(0, this.queue.length - 3);
    }
    return text;
  }

  update(dt: number): void {
    this.remaining -= dt;
    if (this.remaining > 0) return;
    const next = this.queue.shift();
    if (!next) {
      this.root.classList.remove('show');
      return;
    }
    this.root.replaceChildren(el('b', { text: t('copilot.name') }), document.createTextNode(next.text));
    this.root.classList.toggle('critical', next.priority >= 2);
    if (this.enabled) this.root.classList.add('show');
    this.remaining = Math.max(3, next.text.length * 0.07);
  }

  clear(): void {
    this.queue = [];
    this.remaining = 0;
    this.root.classList.remove('show');
  }
}
