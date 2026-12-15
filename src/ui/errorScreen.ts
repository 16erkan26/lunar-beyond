import { t } from '../i18n/i18n';

/** sessionStorage flag: after a reload, continue straight from the last autosave. */
export const RESUME_FLAG = 'lunar-beyond.resumeAfterError';

export interface ErrorScreenDeps {
  hasSave(): boolean;
  /** Called before reloading (e.g. to stop audio). */
  beforeReload?(): void;
}

let shown = false;
let deps: ErrorScreenDeps | null = null;

function describe(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  try {
    return typeof err === 'string' ? err : JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function safeT(key: Parameters<typeof t>[0], fallback: string): string {
  try {
    return t(key);
  } catch {
    return fallback;
  }
}

/**
 * Shows the "something went wrong" screen (Turkish by default, via i18n with literal
 * fallbacks in case i18n itself failed) and logs the error clearly. Only the first error
 * opens the screen; later ones are logged.
 */
export function showFatalError(err: unknown, where = 'runtime'): void {
  console.error(`[LUNAR: BEYOND] Beklenmeyen hata (${where}):`, err);
  if (shown) return;
  shown = true;
  const root = document.createElement('div');
  root.className = 'error-screen';
  root.setAttribute('role', 'alertdialog');
  const h = document.createElement('h2');
  h.textContent = safeT('error.title', 'Beklenmeyen bir hata oluştu');
  const p = document.createElement('p');
  p.textContent = safeT('error.body', 'Oyun durdu. Son otomatik kayıttan devam edebilir ya da ana menüye dönebilirsiniz.');
  const pre = document.createElement('pre');
  pre.textContent = describe(err);
  const hint = document.createElement('p');
  hint.className = 'note';
  hint.textContent = safeT('error.console', 'Ayrıntılar tarayıcı konsolunda (F12) yazıyor.');
  const actions = document.createElement('div');
  actions.className = 'actions';
  const mk = (text: string, cls: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `interactive ${cls}`;
    b.textContent = text;
    b.addEventListener('click', fn);
    actions.append(b);
    return b;
  };
  const reload = (resume: boolean) => {
    try {
      deps?.beforeReload?.();
      if (resume) sessionStorage.setItem(RESUME_FLAG, '1');
      else sessionStorage.removeItem(RESUME_FLAG);
    } catch {
      /* storage blocked: plain reload */
    }
    location.reload();
  };
  const canResume = deps ? deps.hasSave() : false;
  const cont = mk(safeT('error.continue', 'Son otomatik kayıttan devam et'), 'primary', () => reload(true));
  cont.disabled = !canResume;
  mk(safeT('error.menu', 'Ana menüye dön'), '', () => reload(false));
  if (!canResume) {
    const n = document.createElement('p');
    n.className = 'note';
    n.textContent = safeT('error.noSave', 'Henüz otomatik kayıt yok.');
    actions.append(n);
  }
  root.append(h, p, pre, hint, actions);
  document.body.append(root);
}

/** Installs global handlers (uncaught errors and unhandled promise rejections). */
/**
 * Browser input / media refusals (pointer capture or pointer lock refused, audio play
 * interrupted…) come from a single event handler and leave the game running: they are
 * logged, never shown as a fatal error.
 */
const BENIGN_DOM_ERRORS = new Set(['InvalidStateError', 'NotFoundError', 'NotAllowedError', 'AbortError', 'SecurityError', 'WrongDocumentError']);

export function isBenignError(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  if (typeof name === 'string' && BENIGN_DOM_ERRORS.has(name)) return true;
  const msg = String((err as { message?: unknown } | null)?.message ?? err ?? '');
  return /setPointerCapture|releasePointerCapture|requestPointerLock|pointer lock|ResizeObserver loop/i.test(msg);
}

export function installErrorHandlers(d: ErrorScreenDeps): void {
  deps = d;
  window.addEventListener('error', (e) => {
    // Resource load errors (img/script) have no `error`; ignore those.
    if (!e.error && !e.message) return;
    const err = e.error ?? e.message;
    if (isBenignError(err)) {
      console.warn('[ignored]', err);
      return;
    }
    showFatalError(err, 'window.onerror');
  });
  window.addEventListener('unhandledrejection', (e) => {
    if (isBenignError(e.reason)) {
      console.warn('[ignored]', e.reason);
      e.preventDefault();
      return;
    }
    showFatalError(e.reason, 'unhandledrejection');
  });
}

/** True once per reload that was requested with "continue from last autosave". */
export function consumeResumeFlag(): boolean {
  try {
    const v = sessionStorage.getItem(RESUME_FLAG) === '1';
    sessionStorage.removeItem(RESUME_FLAG);
    return v;
  } catch {
    return false;
  }
}

export function errorShown(): boolean {
  return shown;
}
