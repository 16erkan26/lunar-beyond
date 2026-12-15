import './ui/styles.css';
import { Game } from './core/game';
import { setLanguage, t } from './i18n/i18n';
import { hasWebGL2 } from './render/rendererFactory';
import { consumeResumeFlag, installErrorHandlers, showFatalError } from './ui/errorScreen';
import { SaveSystem } from './save/saveSystem';
import { SettingsStore } from './save/settings';
import { defaultStorage } from './save/storage';

function boot(): void {
  // Uncaught errors / rejections: a clear Turkish screen + console log, never a frozen page.
  installErrorHandlers({ hasSave: () => new SaveSystem(defaultStorage()).hasSave() });
  const canvas = document.getElementById('scene') as HTMLCanvasElement | null;
  const ui = document.getElementById('ui');
  if (!canvas || !ui) throw new Error('Missing #scene or #ui');

  if (!hasWebGL2()) {
    setLanguage(new SettingsStore(defaultStorage()).get().language);
    const msg = document.createElement('div');
    msg.className = 'overlay';
    const panel = document.createElement('div');
    panel.className = 'panel center';
    panel.textContent = t('app.webgl2Missing');
    msg.append(panel);
    ui.append(msg);
    return;
  }

  const resume = consumeResumeFlag();
  const game = new Game(canvas, ui);
  game.start();
  // "Continue from the last autosave" on the error screen reloads with this flag.
  if (resume) game.resumeFromAutosave();
}

try {
  boot();
} catch (err) {
  showFatalError(err, 'boot');
}
