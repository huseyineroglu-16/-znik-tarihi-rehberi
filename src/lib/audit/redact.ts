import type { Prisma } from '@prisma/client';

/**
 * beforeData/afterData özetleyici — audit log'a giren HER JSON veri için
 * ZORUNLU giriş noktası (spec §7.12/§17.3: loglarda password, token,
 * secret ve gereksiz PII YASAK).
 *
 * Sahiplik: audit-logging (AGENTS.md §4). writeAuditLog bu fonksiyonu
 * çağırmadan Json alanı YAZMAZ; çağıranların bypass etmesi beklenmez.
 */

/** Redakte edilen alanların yerine geçen işaret. */
export const REDACTED_PLACEHOLDER = '[REDACTED]';

/**
 * Hassas kabul edilen anahtar desenleri (case-insensitive substring).
 * Spec §7.12: password, token, secret, mfaSecret, authorization, cookie.
 */
const SENSITIVE_KEY_PATTERNS: readonly RegExp[] = [
  /password/i,
  /passphrase/i,
  /token/i,
  /secret/i,
  /authorization/i,
  /cookie/i,
  /session/i,
  /credential/i,
  /api[-_]?key/i,
  /private[-_]?key/i,
  /otpauth/i,
  /totp/i,
];

/** Boyut sınırları — özet amaçlı; tam payload kopyası YASAK. */
export const REDACT_LIMITS = {
  /** Nesne başına en fazla alan sayımı */
  MAX_FIELDS: 20,
  /** Dizi başına en fazla öğe */
  MAX_ITEMS: 20,
  /** String uzunluk sınırı (karakter) */
  MAX_STRING_LENGTH: 200,
  /** Maksimum derinlik (derin iç içe veriyi kes) */
  MAX_DEPTH: 6,
} as const;

const TRUNCATION_SUFFIX = '…[TRUNCATED]';
const DEPTH_MARKER = '[MAX_DEPTH]';
const FIELDS_MARKER = '[TRUNCATED_FIELDS]';
const ITEMS_MARKER = '[TRUNCATED_ITEMS]';
const CIRCULAR_MARKER = '[CIRCULAR]';

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

function truncateString(value: string): string {
  if (value.length <= REDACT_LIMITS.MAX_STRING_LENGTH) return value;
  return (
    value.slice(0, REDACT_LIMITS.MAX_STRING_LENGTH) + TRUNCATION_SUFFIX
  );
}

function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Prisma Json olarak serileştirilebilir değer tipi. */
type JsonSafe =
  | string
  | number
  | boolean
  | null
  | JsonSafe[]
  | { [key: string]: JsonSafe };

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): JsonSafe {
  if (value === null) return null;

  const type = typeof value;
  if (type === 'string') return truncateString(value as string);
  if (type === 'number') {
    return Number.isFinite(value as number) ? (value as number) : null;
  }
  if (type === 'boolean') return value as boolean;

  // bigint / symbol / function / undefined vb. Json'a yazılamaz → string özeti
  if (type === 'bigint') return `[bigint:${(value as bigint).toString()}]`;
  if (type === 'undefined') return null;
  if (type !== 'object') return `[unserializable:${type}]`;

  const obj = value as object;

  if (seen.has(obj)) return CIRCULAR_MARKER;
  if (depth >= REDACT_LIMITS.MAX_DEPTH) return DEPTH_MARKER;

  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const items: JsonSafe[] = [];
      const count = Math.min(obj.length, REDACT_LIMITS.MAX_ITEMS);
      for (let i = 0; i < count; i++) {
        items.push(redactValue(obj[i], depth + 1, seen));
      }
      if (obj.length > REDACT_LIMITS.MAX_ITEMS) items.push(ITEMS_MARKER);
      return items;
    }

    if (value instanceof Date) return value.toISOString();
    if (value instanceof Error) return truncateString(value.message);

    const entries = Object.entries(obj as Record<string, unknown>);
    const result: Record<string, JsonSafe> = {};
    const count = Math.min(entries.length, REDACT_LIMITS.MAX_FIELDS);
    for (let i = 0; i < count; i++) {
      const [key, raw] = entries[i]!;
      // Hassas anahtar: değerine BAKILMAZ, doğrudan redakte edilir.
      result[key] = isSensitiveKey(key)
        ? REDACTED_PLACEHOLDER
        : redactValue(raw, depth + 1, seen);
    }
    if (entries.length > REDACT_LIMITS.MAX_FIELDS) {
      result['__truncated__'] = FIELDS_MARKER;
    }
    return result;
  } finally {
    seen.delete(obj);
  }
}

/**
 * Audit Json alanı (beforeData/afterData) için güvenli özet üretir.
 *
 * - Derin nesne/dizi taraması; hassas anahtar desenleri REDACTED olur.
 * - Boyut sınırları: alan/öğe ≤ 20, string ≤ 200 karakter, derinlik ≤ 6.
 * - Döngüsel referanslar işaretlenir; serileştirilemeyen tipler özetlenir.
 * - `undefined` ve `null` → `null` (alan yazılmaz).
 */
export function redactAuditData(
  data: unknown,
): Prisma.InputJsonValue | null {
  if (data === undefined || data === null) return null;
  return redactValue(data, 0, new WeakSet<object>()) as Prisma.InputJsonValue;
}
