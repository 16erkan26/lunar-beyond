import { t } from '../i18n/i18n';
import { button, el } from './dom';

/** Transient message at the top of the screen. */
export class Toast {
  readonly root = el('div', { class: 'toast' });
  private timer = 0;
  show(text: string, ms = 2600): void {
    this.root.textContent = text;
    this.root.classList.add('show');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.root.classList.remove('show'), ms);
  }
}

/** Custom confirm dialog (native confirm() blocks the game loop and looks out of place). */
export function confirmDialog(host: HTMLElement, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const close = (v: boolean) => {
      overlay.remove();
      resolve(v);
    };
    const overlay = el('div', { class: 'overlay' }, [
      el('div', { class: 'panel center' }, [
        el('p', { text: message }),
        el('div', { class: 'actions' }, [
          button(t('common.yes'), () => close(true), 'danger'),
          button(t('common.no'), () => close(false)),
        ]),
      ]),
    ]);
    host.append(overlay);
  });
}

export function rotateNotice(): HTMLElement {
  return el('div', { class: 'rotate' }, [el('div', { class: 'phone' }), el('div', { text: t('app.rotate') })]);
}
