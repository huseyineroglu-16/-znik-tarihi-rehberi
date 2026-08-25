/**
 * Upload FormData kurucuları — admin-frontend.
 *
 * ALAN ADLeri BACKEND SÖZLEŞMESİYLE BİREBİR (kabul kriteri 5; alan adları
 * şu route'lardan okundu — değişiklik olursa oralara senkron):
 *  - src/app/api/admin/map-models/route.ts (ALLOWED_FORM_FIELDS)
 *  - src/app/api/admin/sites/[id]/models/route.ts (ALLOWED_FORM_FIELDS)
 *  - src/app/api/admin/audios/route.ts (ALLOWED_FORM_FIELDS)
 *
 * Sunucu `rejectUnknownFormFields` ile bilinmeyen alanları REDDEDER; bu
 * yüzden burada YALNIZCA sözleşmedeki alanlar yazılır, boş opsiyonel
 * alanlar HİÇ eklenmez. Değer biçimleri sunucu parse* ailesiyle uyumlu:
 *  - sayılar → string (parseFormFloat/Int Number() ile okur)
 *  - boolean → 'true' (parseFormBoolean)
 *  - translation → JSON string (parseTranslationsField JSON.parse eder;
 *    dil anahtarları kanonik whitelist: tr/en)
 *
 * ⚠ Client doğrulaması YOKTUR (UX katmanı bile burada değil) — sunucu
 * otoritesi bağlayıcıdır (spec §10.3; kabul kriteri 6).
 */

/** Kanonik dil whitelist'i (src/lib/i18n/languages.ts) — UI yüzeyi tr/en. */
export interface TranslationInput {
  tr: string;
  en: string;
}

/** Boş olmayan dillerle translation JSON string'i üretir; hepsi boşsa null. */
export function translationsToJson(input: TranslationInput): string | null {
  const value: Record<string, string> = {};
  if (input.tr.trim().length > 0) value.tr = input.tr;
  if (input.en.trim().length > 0) value.en = input.en;
  if (Object.keys(value).length === 0) return null;
  return JSON.stringify(value);
}

function appendIfValue(form: FormData, name: string, value: string): void {
  if (value.length > 0) form.append(name, value);
}

function appendIfNotNull(form: FormData, name: string, value: string | null): void {
  if (value !== null) form.append(name, value);
}

// ─────────────────── Bağımsız 3D model (POST /api/admin/map-models) ───────────────────

export interface MapModelFormInput {
  cityId: string;
  siteId?: string;
  name: TranslationInput;
  description?: TranslationInput;
  category: string;
  lat: number;
  lng: number;
  rotationX?: number;
  rotationY?: number;
  rotationZ?: number;
  scale?: number;
  altitudeOffset?: number;
  minZoom?: number;
  maxZoom?: number;
  sourceName?: string;
  sourceUrl?: string;
  licenseType?: string;
  model: File;
  poster: File;
  lowModel?: File;
}

export function buildMapModelFormData(input: MapModelFormInput): FormData {
  const form = new FormData();
  // Dosyalar — zorunlu: model + poster; opsiyonel: lowModel
  form.append('model', input.model);
  form.append('poster', input.poster);
  if (input.lowModel) form.append('lowModel', input.lowModel);

  form.append('cityId', input.cityId);
  if (input.siteId) appendIfValue(form, 'siteId', input.siteId);

  appendIfNotNull(form, 'name', translationsToJson(input.name));
  if (input.description) {
    appendIfNotNull(form, 'description', translationsToJson(input.description));
  }
  appendIfValue(form, 'category', input.category);

  form.append('lat', String(input.lat));
  form.append('lng', String(input.lng));
  if (input.rotationX !== undefined) form.append('rotationX', String(input.rotationX));
  if (input.rotationY !== undefined) form.append('rotationY', String(input.rotationY));
  if (input.rotationZ !== undefined) form.append('rotationZ', String(input.rotationZ));
  if (input.scale !== undefined) form.append('scale', String(input.scale));
  if (input.altitudeOffset !== undefined) {
    form.append('altitudeOffset', String(input.altitudeOffset));
  }
  if (input.minZoom !== undefined) form.append('minZoom', String(input.minZoom));
  if (input.maxZoom !== undefined) form.append('maxZoom', String(input.maxZoom));

  if (input.sourceName) appendIfValue(form, 'sourceName', input.sourceName);
  if (input.sourceUrl) appendIfValue(form, 'sourceUrl', input.sourceUrl);
  if (input.licenseType) appendIfValue(form, 'licenseType', input.licenseType);
  return form;
}

// ─────────────────── Eser modeli (POST /api/admin/sites/{id}/models) ───────────────────

export interface SiteModelFormInput {
  name: TranslationInput;
  description?: TranslationInput;
  period?: string;
  sourceName?: string;
  sourceUrl?: string;
  licenseType?: string;
  model: File;
  poster: File;
  lowModel?: File;
}

export function buildSiteModelFormData(input: SiteModelFormInput): FormData {
  const form = new FormData();
  form.append('model', input.model);
  form.append('poster', input.poster);
  if (input.lowModel) form.append('lowModel', input.lowModel);

  appendIfNotNull(form, 'name', translationsToJson(input.name));
  if (input.description) {
    appendIfNotNull(form, 'description', translationsToJson(input.description));
  }
  if (input.period) appendIfValue(form, 'period', input.period);
  if (input.sourceName) appendIfValue(form, 'sourceName', input.sourceName);
  if (input.sourceUrl) appendIfValue(form, 'sourceUrl', input.sourceUrl);
  if (input.licenseType) appendIfValue(form, 'licenseType', input.licenseType);
  return form;
}

// ─────────────────── Ses kaydı (POST /api/admin/audios) ───────────────────

/** §7.7 type whitelist'i (audios/route.ts AUDIO_TYPE_MAP anahtarları). */
export const AUDIO_TYPE_OPTIONS = ['audio_guide', 'story', 'child', 'intro', 'short_info'] as const;

export type AudioTypeOption = (typeof AUDIO_TYPE_OPTIONS)[number];

export const AUDIO_TYPE_LABELS: Record<AudioTypeOption, string> = {
  audio_guide: 'Sesli Rehber',
  story: 'Hikâye',
  child: 'Çocuk Anlatımı',
  intro: 'Giriş',
  short_info: 'Kısa Bilgi',
};

export interface AudioFormInput {
  cityId: string;
  siteId?: string;
  lang: 'tr' | 'en';
  type: AudioTypeOption;
  title: TranslationInput;
  transcript?: TranslationInput;
  isPrimary?: boolean;
  sourceName?: string;
  sourceUrl?: string;
  licenseType?: string;
  audio: File;
}

export function buildAudioFormData(input: AudioFormInput): FormData {
  const form = new FormData();
  form.append('audio', input.audio);
  form.append('cityId', input.cityId);
  if (input.siteId) appendIfValue(form, 'siteId', input.siteId);
  form.append('lang', input.lang);
  form.append('type', input.type);
  appendIfNotNull(form, 'title', translationsToJson(input.title));
  if (input.transcript) {
    appendIfNotNull(form, 'transcript', translationsToJson(input.transcript));
  }
  if (input.isPrimary !== undefined) form.append('isPrimary', input.isPrimary ? 'true' : 'false');
  if (input.sourceName) appendIfValue(form, 'sourceName', input.sourceName);
  if (input.sourceUrl) appendIfValue(form, 'sourceUrl', input.sourceUrl);
  if (input.licenseType) appendIfValue(form, 'licenseType', input.licenseType);
  return form;
}
