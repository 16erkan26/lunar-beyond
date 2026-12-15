import { BUILD_VERSION } from '../core/config';
import { languageInfo, t } from '../i18n/i18n';
import type { SaveFile } from '../save/schema';
import { button, el } from './dom';

export interface MenuActions {
  newJourney(): void;
  continueJourney(): void;
  openSettings(): void;
  openGraphics(): void;
}

/** Main menu over the animated Earth/Moon backdrop. */
export function buildMainMenu(actions: MenuActions, save: SaveFile | null): HTMLElement {
  const cont = button(t('menu.continue'), actions.continueJourney);
  cont.disabled = !save;
  const meta = save
    ? t('menu.savedAt', {
        date: new Date(save.savedAt).toLocaleString(languageInfo().locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      })
    : t('menu.noSave');
  return el('div', { class: 'screen menu' }, [
    el('h1', { text: t('app.title') }),
    el('div', { class: 'tagline', text: t('app.tagline') }),
    el('div', { class: 'buttons' }, [
      button(t('menu.newJourney'), actions.newJourney, 'primary'),
      cont,
      button(t('menu.settings'), actions.openSettings),
      button(t('menu.graphics'), actions.openGraphics),
    ]),
    el('div', { class: 'meta', text: meta }),
    el('div', { class: 'footer', text: `${t('menu.phaseNote')} · v${BUILD_VERSION}` }),
  ]);
}
