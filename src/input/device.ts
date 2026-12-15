/** Best-effort device classification used for UI layout, default quality and hints. */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as Mac with touch.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export type FormFactor = 'phone' | 'tablet' | 'desktop';

export interface PlatformProbe {
  userAgent: string;
  maxTouchPoints: number;
  /** Primary pointer is coarse (finger). */
  coarsePrimary: boolean;
  /** Some pointer is fine (mouse / trackpad). */
  fineAny: boolean;
  screenW: number;
  screenH: number;
}

/**
 * Phone / tablet / desktop. A Windows laptop with a touch screen is a desktop (it has a
 * fine pointer); an iPad that claims to be a Mac is a tablet.
 */
export function classifyPlatform(p: PlatformProbe): FormFactor {
  const ua = p.userAgent;
  const short = Math.min(p.screenW, p.screenH);
  if (/iPhone|iPod/.test(ua)) return 'phone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && p.maxTouchPoints > 1)) return 'tablet';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'phone' : 'tablet';
  if (p.coarsePrimary && !p.fineAny) return short < 600 ? 'phone' : 'tablet';
  return 'desktop';
}

export type ResolutionClass = 'small' | '1080p' | '1440p' | '4k';

/** Physical resolution class of the viewport (CSS px × devicePixelRatio). */
export function resolutionClass(cssW: number, cssH: number, dpr: number): ResolutionClass {
  const h = Math.min(cssW, cssH) * dpr;
  if (h >= 2000) return '4k';
  if (h >= 1300) return '1440p';
  if (h >= 1000) return '1080p';
  return 'small';
}

/** Aspect ratios wider than ~2.2:1 (21:9, 32:9) get a centred HUD safe area. */
export function isUltrawide(w: number, h: number): boolean {
  return w / Math.max(1, h) > 2.2;
}

export interface PlatformInfo {
  formFactor: FormFactor;
  touch: boolean;
  mouse: boolean;
  ios: boolean;
  gamepads: number;
}

export function probePlatform(): PlatformProbe {
  const mm = (q: string) => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(q).matches : false);
  return {
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
    coarsePrimary: mm('(pointer: coarse)'),
    fineAny: mm('(any-pointer: fine)'),
    screenW: typeof screen !== 'undefined' ? screen.width : 1920,
    screenH: typeof screen !== 'undefined' ? screen.height : 1080,
  };
}

export function detectPlatform(gamepads = 0): PlatformInfo {
  const p = probePlatform();
  return {
    formFactor: classifyPlatform(p),
    touch: p.maxTouchPoints > 0 || p.coarsePrimary,
    mouse: p.fineAny,
    ios: isIOS(),
    gamepads,
  };
}
