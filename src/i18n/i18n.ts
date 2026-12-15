import { en } from './en';
import { tr, type Dictionary, type TranslationKey } from './tr';

export type Language = 'tr' | 'en';
export type TranslationParams = Record<string, string | number>;

const DICTIONARIES: Record<Language, Dictionary> = { tr, en };
export const LANGUAGES: { id: Language; label: string; speechLang: string; locale: string }[] = [
  { id: 'tr', label: 'Türkçe', speechLang: 'tr-TR', locale: 'tr-TR' },
  { id: 'en', label: 'English', speechLang: 'en-US', locale: 'en-US' },
];

let current: Language = 'tr';

export function setLanguage(lang: Language): void {
  current = lang;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

export function languageInfo(lang: Language = current) {
  return LANGUAGES.find((l) => l.id === lang) ?? LANGUAGES[0]!;
}

export function format(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export function t(key: TranslationKey, params?: TranslationParams, lang: Language = current): string {
  return format(DICTIONARIES[lang][key] ?? tr[key], params);
}

/** Locale-aware number formatting (Turkish uses a decimal comma). */
export function formatNumber(value: number, digits = 0, lang: Language = current): string {
  return value.toLocaleString(languageInfo(lang).locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export type { TranslationKey };
