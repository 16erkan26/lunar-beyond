import { describe, expect, it } from 'vitest';
import { TRANSLUNAR_TIME_SCALE, timeScaleFor } from '../src/core/config';
import { en } from '../src/i18n/en';
import { t } from '../src/i18n/i18n';
import { tr } from '../src/i18n/tr';

describe('time scale config', () => {
  it('compresses ~3 game days into 20 real minutes', () => {
    expect(TRANSLUNAR_TIME_SCALE).toBe(216);
    expect(timeScaleFor('translunarCoast') * 20 * 60).toBe(3 * 24 * 3600);
    expect(timeScaleFor('realtime')).toBe(1);
  });
});

describe('i18n', () => {
  it('English covers every Turkish key with non-empty text', () => {
    for (const k of Object.keys(tr)) {
      expect(en[k as keyof typeof en], k).toBeTruthy();
    }
  });

  it('Turkish texts use proper Turkish letters', () => {
    const all = Object.values(tr).join(' ');
    for (const ch of ['ç', 'ğ', 'ı', 'İ', 'ö', 'ş', 'ü', 'Ç', 'Ş', 'Ü']) expect(all, ch).toContain(ch);
  });

  it('interpolates parameters', () => {
    expect(t('copilot.stageEmpty', { stage: 2 })).toBe('2. kademe boş! Kademeyi şimdi ayırın.');
    expect(t('hud.stage', { n: 1, total: 3 }, 'en')).toBe('STAGE 1/3');
  });
});
