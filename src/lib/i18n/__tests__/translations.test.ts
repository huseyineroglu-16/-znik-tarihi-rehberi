import { describe, expect, it } from 'vitest';
import { isValidTranslations, resolveTranslation } from '../translations';

describe('translations (i18n-content-security kanonik yol)', () => {
  it('geçerli translation objesi kabul edilir', () => {
    expect(isValidTranslations({ tr: 'Yeşil Cami', en: 'Green Mosque' })).toBe(true);
    expect(isValidTranslations({ tr: 'Yeşil Cami' })).toBe(true);
  });

  it('whitelist dışı dil anahtarı RED', () => {
    expect(isValidTranslations({ tr: 'a', de: 'b' })).toBe(false);
    expect(isValidTranslations({ '': 'a' })).toBe(false);
  });

  it('string olmayan değer / boş obje / dizi RED', () => {
    expect(isValidTranslations({})).toBe(false);
    expect(isValidTranslations({ tr: 123 })).toBe(false);
    expect(isValidTranslations(['tr'])).toBe(false);
    expect(isValidTranslations(null)).toBe(false);
    expect(isValidTranslations('tr')).toBe(false);
  });

  it('XSS payload değer olarak DEĞİL — değer düz string olarak taşınır (render katmanı encode eder)', () => {
    // Validation değer içeriğini filtrelemez (sanitization storage kabulünde
    // admin fazında; public render output-encode ile korunur). Buradaki
    // sözleşme: değer her zaman string'e sınırlıdır, nesne/enjeksiyon yok.
    const evil = { tr: '<script>alert(1)</script>' };
    expect(isValidTranslations(evil)).toBe(true);
    expect(resolveTranslation(evil, 'tr')).toBe('<script>alert(1)</script>');
    expect(resolveTranslation({ tr: { nested: 'x' } as unknown }, 'tr')).toBe('');
  });

  it('resolveTranslation: istenen dil → default → ilk mevcut fallback', () => {
    expect(resolveTranslation({ tr: 'Türkçe', en: 'English' }, 'en')).toBe('English');
    expect(resolveTranslation({ tr: 'Türkçe' }, 'en')).toBe('Türkçe'); // default fallback
    expect(resolveTranslation({ en: 'English' }, 'tr')).toBe('English'); // ilk mevcut
    expect(resolveTranslation(null, 'tr')).toBe('');
    expect(resolveTranslation({}, 'tr')).toBe('');
  });
});
