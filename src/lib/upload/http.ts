/**
 * Admin upload route'larının ortak HTTP yardımcıları (spec §8.4/§8.5/§10).
 *
 * Sahiplik: upload-media-security uygulaması (backend-api). Bu modül kanonik
 * primitifleri (api-security, i18n, audit) ÇAĞIRIR — kopyalama YOK.
 *
 * İçerik:
 *  - multipart alan çıkarımı (dosya/metin) + bilinmeyen alan reddi
 *  - translation alanları: KANONİK isValidTranslations yolu (i18n-content-security)
 *  - post-auth upload rate limit (kullanıcı+IP; §8.5)
 *  - karantina URL referans biçimi (public URL yalnız publish'de üretilir)
 *  - çok dosyalı yüklemelerde en kötü scan durumu birleştirme
 */

import type { NextRequest } from 'next/server';
import { ApiError } from '@/lib/api-security/safeError';
import {
  enforceNamedRateLimit,
  resolveIpKey,
} from '@/lib/api-security/rate-limit';
import { rateLimitedResponse } from '@/lib/api-security/withApiHandler';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { extractAuditRequestContext } from '@/lib/audit/request-context';
import { isValidTranslations, type Translations } from '@/lib/i18n/translations';
import { safeExternalHttpUrl } from '@/lib/seo/safe-external-url';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import type { MalwareScanOutcome } from './malware-scan';

// ─────────────────────────── Multipart alan çıkarımı ───────────────────────────

export function getFormFile(form: FormData, name: string): File | null {
  const value = form.get(name);
  return value instanceof File ? value : null;
}

export function requireFormFile(form: FormData, name: string): File {
  const file = getFormFile(form, name);
  if (!file) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: name, reason: 'dosya zorunludur' }] },
    });
  }
  return file;
}

export function getFormString(form: FormData, name: string): string | null {
  const value = form.get(name);
  if (typeof value !== 'string') return null;
  return value.length === 0 ? null : value;
}

/** Bilinmeyen multipart alan adlarını REDDER (§8.5 unknown-field policy). */
export function rejectUnknownFormFields(
  form: FormData,
  allowedFields: readonly string[],
): void {
  const allowed = new Set(allowedFields);
  const unknown: string[] = [];
  for (const key of form.keys()) {
    if (!allowed.has(key)) unknown.push(key);
  }
  if (unknown.length > 0) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: unknown.map((field) => ({ field, reason: 'bilinmeyen alan' })) },
    });
  }
}

// ─────────────────────────── Translation alanları (kanonik yol) ───────────────────────────

/**
 * Form alanındaki JSON translation objesini KANONİK doğrulamayla çözer.
 * JSON string → parse → isValidTranslations (dil whitelist + uzunluk;
 * i18n-content-security). Rich text YOK — düz string.
 */
export function parseTranslationsField(
  form: FormData,
  name: string,
  options: { required: boolean },
): Translations | null {
  const raw = getFormString(form, name);
  if (raw === null) {
    if (options.required) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: name, reason: 'zorunlu alan' }] },
      });
    }
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: name, reason: 'geçerli JSON bekleniyor' }] },
    });
  }
  if (!isValidTranslations(parsed)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: name, reason: 'çeviri alanı biçimi geçersiz' }] },
    });
  }
  return parsed;
}

/**
 * Transcript sanitizasyonu (§10.6 "Transcript alanları XSS'e karşı
 * temizlenir"): kanonik translation doğrulamasının ÜZERİNE alan-özel
 * kontrol karakteri temizliği. Değerler düz metin olarak saklanır ve
 * render katmanı escape eder — burada saklama öncisi normalize edilir.
 */
export function sanitizeTranscriptTranslations(value: Translations): Translations {
  const cleaned: Translations = {};
  for (const [lang, text] of Object.entries(value)) {
    // Kontrol karakterleri (C0 + DEL) ve Unicode satır ayraçları hariç tutulur
    cleaned[lang as keyof Translations] = text
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .slice(0, 20_000);
  }
  return cleaned;
}

// ─────────────────────────── Sayısal form alanları ───────────────────────────

export function parseFormFloat(
  form: FormData,
  name: string,
  options: { min: number; max: number; default?: number },
): number {
  const raw = getFormString(form, name);
  if (raw === null) {
    if (options.default === undefined) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: name, reason: 'zorunlu alan' }] },
      });
    }
    return options.default;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < options.min || n > options.max) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: {
        fields: [{ field: name, reason: `${options.min}..${options.max} aralığında sayı bekleniyor` }],
      },
    });
  }
  return n;
}

export function parseFormInt(
  form: FormData,
  name: string,
  options: { min: number; max: number; default?: number },
): number {
  const value = parseFormFloat(form, name, options);
  if (!Number.isInteger(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: name, reason: 'tam sayı bekleniyor' }] },
    });
  }
  return value;
}

export function parseFormBoolean(
  form: FormData,
  name: string,
  defaultValue = false,
): boolean {
  const raw = getFormString(form, name);
  if (raw === null) return defaultValue;
  return raw === 'true';
}

/** Sınırlı uzunlukta serbest metin (sourceName, licenseType vb.). */
export function parseBoundedFormString(
  form: FormData,
  name: string,
  options: { max: number },
): string | null {
  const raw = getFormString(form, name);
  if (raw === null) return null;
  if (raw.length > options.max) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: name, reason: `en fazla ${options.max} karakter` }] },
    });
  }
  // Kontrol karakterleri reddi (header/JSON injection yüzeyi kapatma)
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: name, reason: 'izin verilmeyen karakterler' }] },
    });
  }
  return raw;
}

/** sourceUrl alanı: yalnızca http(s) — kanonik safeExternalHttpUrl. */
export function parseFormHttpUrl(form: FormData, name: string): string | null {
  const raw = getFormString(form, name);
  if (raw === null) return null;
  const safe = safeExternalHttpUrl(raw);
  if (!safe) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: name, reason: 'yalnızca http/https URL kabul edilir' }] },
    });
  }
  return safe;
}

// ─────────────────────────── Post-auth upload rate limit ───────────────────────────

/**
 * Kullanıcı+IP bazlı upload rate limit'i requireRole'DAN SONRA uygular
 * (§8.5 "Admin upload: kullanıcı ve IP bazlı limit"). withApiHandler'ın
 * pre-auth IP katmanının ÜSTÜNE ikinci katmandır.
 *
 * @returns null — izin verildi; aksi halde 429 Response (audit'i yazıldı).
 */
export async function enforceAdminUploadRateLimit(
  request: NextRequest,
  adminUserId: string,
): Promise<Response | null> {
  const decision = await enforceNamedRateLimit('adminUpload', {
    ip: resolveIpKey(request),
    userId: adminUserId,
  });
  if (decision.ok) return null;
  const ctx = extractAuditRequestContext(request);
  const audit = await writeAuditLog({
    actorId: adminUserId,
    action: AUDIT_ACTIONS.RATE_LIMIT_BLOCK,
    entityType: 'api',
    entityId: new URL(request.url).pathname,
    afterData: { rule: 'adminUpload', layer: 'post-auth' },
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
    result: 'failure',
  });
  if (!audit.ok) {
    console.error('[upload] post-auth rate limit audit could not be persisted');
  }
  return rateLimitedResponse(decision.decision?.retryAfterSec ?? 60);
}

// ─────────────────────────── Karantina referansı ───────────────────────────

export const QUARANTINE_URL_PREFIX = 'quarantine://';

/** Karantina dosya referansı — DB'de URL alanına publish ÖNCESİ yazılır. */
export function quarantineRef(key: string): string {
  return `${QUARANTINE_URL_PREFIX}${key}`;
}

/** Karantina referansından anahtarı çıkarır; public URL'de null döner. */
export function parseQuarantineRef(url: string): string | null {
  if (!url.startsWith(QUARANTINE_URL_PREFIX)) return null;
  return url.slice(QUARANTINE_URL_PREFIX.length);
}

/**
 * Publish kaynağı: karantina referansı promote edilmek üzere kabul edilir;
 * zaten public olan değerler ise yalnız canonical CDN allowlist'ten geçerse
 * korunabilir. Harici URL'ler publish akışına giremez.
 */
export function isAllowedPublishSourceUrl(url: string): boolean {
  return parseQuarantineRef(url) !== null || isAllowedCdnUrl(url);
}

// ─────────────────────────── Scan durumu birleştirme ───────────────────────────

/**
 * Çok dosyalı yüklemelerde (model + poster + low-poly) kaydın TEK
 * malwareScanStatus alanı için en kötü durumu seçer: INFECTED > ERROR > CLEAN.
 */
export function combineScanStatuses(statuses: readonly MalwareScanOutcome[]): MalwareScanOutcome {
  if (statuses.includes('INFECTED')) return 'INFECTED';
  if (statuses.includes('ERROR')) return 'ERROR';
  return 'CLEAN';
}
