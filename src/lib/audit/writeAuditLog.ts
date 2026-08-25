import { prisma } from '@/lib/db/prisma';
import { isAuditAction, type AuditAction } from './events';
import { redactAuditData } from './redact';

/**
 * TEK kanonik audit yazıcı (spec §5.4, §7.12, §17.1–17.3, §20.1).
 *
 * Sahiplik: audit-logging (AGENTS.md §4). Tüm privileged mutasyonlar ve
 * güvenlik olayları bu fonksiyon üzerinden yazılır; ikinci/paralel audit
 * yazıcı YARATILMAZ ve bu implementasyon sarmalanarak değiştirilmez.
 *
 * Append-only: yalnızca `prisma.auditLog.create` kullanılır. Bu modülde
 * (ve kod tabanında) auditLog.update/delete ÇAĞRILMAZ; DB grant seviyesinde
 * de bu tabloya UPDATE/DELETE verilmemiştir (§7.12).
 *
 * Fail-closed sözleşmesi: dönüş Result pattern'lidir. `{ ok: false }`
 * döndüğünde çağıran, audit'i yazılamayan privileged mutasyonu İLERLETMEMELİDİR
 * (mutasyon rollback edilir veya reddedilir).
 */

export type AuditResult = 'success' | 'failure';

const AUDIT_RESULTS: ReadonlySet<string> = new Set(['success', 'failure']);

/** Alan uzunluk sınırları (§17.2 — özet kayıt; payload değil). */
const FIELD_LIMITS = {
  actorId: 64,
  entityType: 64,
  entityId: 128,
  cityId: 64,
  ipAddress: 45,
  userAgent: 256,
  requestId: 128,
} as const;

/** Kanonik audit kaydı girdisi — §7.12 AuditLog alanlarıyla birebir. */
export interface WriteAuditLogInput {
  /** İşlemi yapan admin kullanıcı id'si (anonim güvenlik olaylarında null). */
  actorId?: string | null;
  /** Kanonik action (AUDIT_ACTIONS sabitlerinden). */
  action: AuditAction;
  /** Etkilenen varlık tipi (örn. 'place', 'admin_user', 'sponsorship'). */
  entityType: string;
  entityId?: string | null;
  cityId?: string | null;
  /** Değişiklik öncesi özet — redactAuditData'dan geçer, secret YAZILMAZ. */
  beforeData?: unknown;
  /** Değişiklik sonrası özet — redactAuditData'dan geçer, secret YAZILMAZ. */
  afterData?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  result: AuditResult;
}

export type WriteAuditLogResult =
  | { ok: true }
  | { ok: false; error: AuditWriteError };

export interface AuditWriteError {
  code: 'AUDIT_INPUT_INVALID' | 'AUDIT_WRITE_FAILED';
  /** Çağırana güvenli, generic mesaj — iç detay sızdırılmaz. */
  message: string;
}

function invalid(message: string): WriteAuditLogResult {
  return { ok: false, error: { code: 'AUDIT_INPUT_INVALID', message } };
}

function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function normalizeOptional(
  value: string | null | undefined,
  max: number,
): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  return truncate(value, max);
}

/**
 * Audit olayını APPEND-ONLY yazar.
 *
 * - action ve result runtime whitelist'inden geçer (fail-closed).
 * - beforeData/afterData ZORUNLU olarak `redactAuditData` ile özetlenir;
 *   ham veri asla DB'ye ulaşmaz.
 * - Yazım hatasında generic hata döner; gerçek hata yalnızca sunucu
 *   log'una (console.error) düşer, çağırana sızdırılmaz.
 */
export async function writeAuditLog(
  input: WriteAuditLogInput,
): Promise<WriteAuditLogResult> {
  // ---- Girdi doğrulama (fail-closed) ----
  if (!isAuditAction(input.action)) {
    return invalid('Unknown audit action.');
  }
  if (input.result !== 'success' && input.result !== 'failure') {
    return invalid('Invalid audit result.');
  }
  if (
    typeof input.entityType !== 'string' ||
    input.entityType.length === 0 ||
    input.entityType.length > FIELD_LIMITS.entityType
  ) {
    return invalid('Invalid entityType.');
  }

  // ZORUNLU giriş noktası: redact olmadan Json alanı yazılmaz.
  // Null özet → alan hiç yazılmaz (özet yok demektir).
  const beforeData = redactAuditData(input.beforeData);
  const afterData = redactAuditData(input.afterData);

  try {
    await prisma.auditLog.create({
      data: {
        actorId: normalizeOptional(input.actorId, FIELD_LIMITS.actorId),
        action: input.action,
        entityType: truncate(input.entityType, FIELD_LIMITS.entityType),
        entityId: normalizeOptional(input.entityId, FIELD_LIMITS.entityId),
        cityId: normalizeOptional(input.cityId, FIELD_LIMITS.cityId),
        ...(beforeData !== null ? { beforeData } : {}),
        ...(afterData !== null ? { afterData } : {}),
        ipAddress: normalizeOptional(input.ipAddress, FIELD_LIMITS.ipAddress),
        userAgent: normalizeOptional(input.userAgent, FIELD_LIMITS.userAgent),
        requestId: normalizeOptional(input.requestId, FIELD_LIMITS.requestId),
        result: input.result,
      },
    });
    return { ok: true };
  } catch (error) {
    // İç detay yalnızca sunucu log'una; çağırana generic hata döner.
    console.error('[audit] writeAuditLog failed', {
      action: input.action,
      entityType: input.entityType,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      error: {
        code: 'AUDIT_WRITE_FAILED',
        message: 'Audit log could not be persisted.',
      },
    };
  }
}
