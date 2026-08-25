import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUDIO_TYPE_OPTIONS,
  buildAudioFormData,
  buildMapModelFormData,
  buildSiteModelFormData,
} from '../upload-forms';

/**
 * Upload form alan adları ↔ backend route sözleşmesi (görev kabul kriteri
 * 3/5; spec §10.3).
 *
 * Route'lar `rejectUnknownFormFields` ile bilinmeyen alanları REDDEDER;
 * bu test formların ASLA sözleşme dışı alan üretmediğini doğrular.
 * ALLOWED_FORM_FIELDS doğrudan route KAYNAĞINDAN okunur (regex) —
 * sözleşme değişirse test otomatik yakalar.
 */

const ROUTE_MAP_MODELS = resolve(process.cwd(), 'src/app/api/admin/map-models/route.ts');
const ROUTE_SITE_MODELS = resolve(
  process.cwd(),
  'src/app/api/admin/sites/[id]/models/route.ts',
);
const ROUTE_AUDIOS = resolve(process.cwd(), 'src/app/api/admin/audios/route.ts');

/** Route kaynağından ALLOWED_FORM_FIELDS dizisini ayıklar. */
function extractAllowedFields(routePath: string): string[] {
  const source = readFileSync(routePath, 'utf8');
  const match = source.match(/ALLOWED_FORM_FIELDS\s*=\s*\[([\s\S]*?)\]\s*as const/);
  const block = match?.[1];
  if (block === undefined) throw new Error(`ALLOWED_FORM_FIELDS bulunamadı: ${routePath}`);
  return Array.from(block.matchAll(/'([^']+)'/g), (m) => m[1] as string);
}

/** audios route'undaki AUDIO_TYPE_MAP anahtarlarını (§7.7 whitelist) ayıklar. */
function extractAudioTypeWhitelist(): string[] {
  const source = readFileSync(ROUTE_AUDIOS, 'utf8');
  const match = source.match(/AUDIO_TYPE_MAP\s*=\s*\{([\s\S]*?)\}\s*as const/);
  const block = match?.[1];
  if (block === undefined) throw new Error('AUDIO_TYPE_MAP bulunamadı');
  return Array.from(block.matchAll(/(\w+)\s*:/g), (m) => m[1] as string);
}

function file(name: string): File {
  return new File(['dummy-content'], name, { type: 'application/octet-stream' });
}

function formKeys(form: FormData): string[] {
  return Array.from(form.keys());
}

const TRANSLATIONS = { tr: 'Türkçe ad', en: 'English name' };

describe('map-models form sözleşmesi (POST /api/admin/map-models)', () => {
  const allowed = extractAllowedFields(ROUTE_MAP_MODELS);

  it('TÜM alanlar doldurulduğunda üretilen anahtarlar sözleşmeye BİREBİR eşit', () => {
    const form = buildMapModelFormData({
      cityId: 'city-1',
      siteId: 'site-1',
      name: TRANSLATIONS,
      description: TRANSLATIONS,
      category: 'kubbe',
      lat: 40.4389,
      lng: 29.7198,
      rotationX: 0,
      rotationY: 90,
      rotationZ: 0,
      scale: 1.5,
      altitudeOffset: -2,
      minZoom: 12,
      maxZoom: 20,
      sourceName: 'Kaynak',
      sourceUrl: 'https://ornek.test/model',
      licenseType: 'CC-BY-4.0',
      model: file('model.glb'),
      poster: file('poster.jpg'),
      lowModel: file('low.glb'),
    });
    expect(formKeys(form).sort()).toEqual([...allowed].sort());
  });

  it('zorunlu alanlar her zaman gönderilir; opsiyonel boş alanlar HİÇ eklenmez', () => {
    const form = buildMapModelFormData({
      cityId: 'city-1',
      name: TRANSLATIONS,
      category: 'anit',
      lat: 40.4,
      lng: 29.7,
      model: file('model.glb'),
      poster: file('poster.jpg'),
    });
    const keys = formKeys(form);
    for (const required of ['model', 'poster', 'cityId', 'name', 'category', 'lat', 'lng']) {
      expect(keys, `zorunlu alan eksik: ${required}`).toContain(required);
    }
    for (const key of keys) {
      expect(allowed, `sözleşme DIŞI alan üretildi: ${key}`).toContain(key);
    }
    expect(keys).not.toContain('siteId');
    expect(keys).not.toContain('lowModel');
  });

  it('translation alanları JSON string olarak eklenir (parseTranslationsField uyumlu)', () => {
    const form = buildMapModelFormData({
      cityId: 'city-1',
      name: { tr: 'Ad', en: '' },
      category: 'anit',
      lat: 1,
      lng: 2,
      model: file('m.glb'),
      poster: file('p.jpg'),
    });
    expect(JSON.parse(form.get('name') as string)).toEqual({ tr: 'Ad' });
  });
});

describe('site-models form sözleşmesi (POST /api/admin/sites/{id}/models)', () => {
  const allowed = extractAllowedFields(ROUTE_SITE_MODELS);

  it('TÜM alanlar doldurulduğunda üretilen anahtarlar sözleşmeye BİREBİR eşit', () => {
    const form = buildSiteModelFormData({
      name: TRANSLATIONS,
      description: TRANSLATIONS,
      period: 'Osmanlı',
      sourceName: 'Kaynak',
      sourceUrl: 'https://ornek.test/model',
      licenseType: 'CC-BY-4.0',
      model: file('model.glb'),
      poster: file('poster.jpg'),
      lowModel: file('low.glb'),
    });
    expect(formKeys(form).sort()).toEqual([...allowed].sort());
  });

  it('lowModel dosyası GERÇEKTEN forma eklenir (regression: sessiz drop)', () => {
    const form = buildSiteModelFormData({
      name: TRANSLATIONS,
      model: file('model.glb'),
      poster: file('poster.jpg'),
      lowModel: file('low.glb'),
    });
    expect(form.get('lowModel')).toBeInstanceOf(File);
  });

  it('MediaUploadForm lowModel\'ı doğru alan adıyla yollar (kaynak taraması)', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/admin/MediaUploadForm.tsx'),
      'utf8',
    );
    // Yorumlar ayıklanır — düzeltme notundaki örnek desen ihlal SAYILMAZ.
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');
    // Düzeltilen bug: hatalı serpim olmayan anahtara yazıyordu.
    expect(code).toContain('lowModel: lowModelFile');
    expect(code).not.toMatch(/\{\s*lowModelFile\s*\}/);
  });

  it('MediaUploadForm pasif düğme yerine EKSİK ALAN ipucu gösterir (regression)',
    () => {
      const source = readFileSync(
        resolve(process.cwd(), 'src/components/admin/MediaUploadForm.tsx'),
        'utf8',
      );
      // Ana şikayet kök nedeni: "Yükle" düğmesi eksik alan yüzünden SESSİZCE
      // pasifti. Fix: missingFields listesi hesaplanır ve ipucu render edilir.
      // Bu tarama ipucunun kaybolmasını (regression) engeller.
      expect(source).toContain('const missingFields: string[] = []');
      expect(source).toContain('Eksik zorunlu alan:');
      expect(source).toContain('missingFields.join');
    });
});

describe('audios form sözleşmesi (POST /api/admin/audios)', () => {
  const allowed = extractAllowedFields(ROUTE_AUDIOS);

  it('TÜM alanlar doldurulduğunda üretilen anahtarlar sözleşmeye BİREBİR eşit', () => {
    const form = buildAudioFormData({
      cityId: 'city-1',
      siteId: 'site-1',
      lang: 'tr',
      type: 'audio_guide',
      title: TRANSLATIONS,
      transcript: TRANSLATIONS,
      isPrimary: true,
      sourceName: 'Kaynak',
      sourceUrl: 'https://ornek.test/audio',
      licenseType: 'CC-BY-4.0',
      audio: file('kayit.mp3'),
    });
    expect(formKeys(form).sort()).toEqual([...allowed].sort());
  });

  it('zorunlu alanlar gönderilir; opsiyonel boş alanlar eklenmez', () => {
    const form = buildAudioFormData({
      cityId: 'city-1',
      lang: 'en',
      type: 'story',
      title: TRANSLATIONS,
      audio: file('kayit.mp3'),
    });
    const keys = formKeys(form);
    for (const required of ['audio', 'cityId', 'lang', 'type', 'title']) {
      expect(keys, `zorunlu alan eksik: ${required}`).toContain(required);
    }
    for (const key of keys) {
      expect(allowed, `sözleşme DIŞI alan üretildi: ${key}`).toContain(key);
    }
  });

  it('isPrimary boolean\'ı sunucu biçimiyle (\'true\'/\'false\') gönderilir', () => {
    const base = {
      cityId: 'city-1',
      lang: 'tr' as const,
      type: 'intro' as const,
      title: TRANSLATIONS,
      audio: file('k.mp3'),
    };
    expect(buildAudioFormData({ ...base, isPrimary: true }).get('isPrimary')).toBe('true');
    expect(buildAudioFormData({ ...base, isPrimary: false }).get('isPrimary')).toBe('false');
  });

  it('AUDIO_TYPE_OPTIONS, route\'un §7.7 whitelist\'iyle (AUDIO_TYPE_MAP) birebir', () => {
    expect([...AUDIO_TYPE_OPTIONS].sort()).toEqual(extractAudioTypeWhitelist().sort());
  });
});
