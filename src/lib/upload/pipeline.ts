/**
 * TEK kanonik upload hattı orkestrasyonu (spec §10.1–§10.7;
 * upload-media-security politikasının uygulaması, backend-api).
 *
 * Fail-closed akış (skill: upload-media-security):
 *   1. validate  — uzantı/MIME/magic/boyut/tür bazlı derin doğrulama
 *   2. sanitize  — EXIF/GPS + metadata temizliği (checksum bu SONRA alınır)
 *   3. checksum  — SHA-256 (temizlenmiş içerik üzerinden, §10.1)
 *   4. quarantine— rastgele adla KARANTİNA alanına yaz (public erişilemez)
 *   5. scan      — malware taraması (CLEAN/INFECTED/ERROR)
 *   6. audit     — file_upload olayı; YAZILAMAZSA karantina dosyası silinir
 *                  ve işlem BAŞARISIZ döner (fail-closed mutasyon sözleşmesi)
 *
 * Scan INFECTED/ERROR → dosya karantinada KALIR (silinmez — inceleme için;
 * §10.4) ve ek SECURITY_SCAN_FAILURE audit'i yazılır. Kayıt route'u scan
 * durumunu DB'ye yazar; publish-gate CLEAN olmadan yayını kod seviyesinde
 * engeller.
 *
 * Hata mesajları generic'tir (§8.2): doğrulama detayı yalnız ApiError
 * details.fields içindeki GÜVENLI alan-hata notlarıyla döner.
 */

import { ApiError } from '@/lib/api-security/safeError';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { type UploadKind } from './config';
import { validateUpload, type ValidatedUpload } from './validate';
import { sanitizeByKind } from './metadata';
import { getUploadStorage } from './storage';
import { sha256Hex } from './checksum';
import { getMalwareScanner, type MalwareScanOutcome } from './malware-scan';

export interface UploadRequestContext {
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface ProcessUploadInput {
  kind: UploadKind;
  data: Uint8Array;
  /** Yalnızca metadata/audit için; URL/path ÜRETİLMEZ (§10.1). */
  originalFilename: string;
  actorId: string;
  cityId?: string | null;
  requestContext: UploadRequestContext;
}

export interface UploadMetadataSummary {
  width?: number;
  height?: number;
  durationSec?: number;
  triangleCount?: number;
  textureCount?: number;
  /** Temizlenen metadata kategorileri (değer İÇERMEZ). */
  stripped: string[];
}

export type ProcessUploadResult =
  | {
      ok: true;
      quarantineKey: string;
      /** SHA-256 hex (temizlenmiş içerik). */
      checksum: string;
      sizeBytes: number;
      contentType: string;
      scanStatus: MalwareScanOutcome;
      scannedAt: Date;
      metadata: UploadMetadataSummary;
    }
  | {
      ok: false;
      stage: 'validate' | 'sanitize' | 'storage' | 'audit';
      /** validate/sanitize için güvenli ApiError; diğer aşamalar generic 500. */
      error: ApiError;
    };

function internalError(): ApiError {
  return new ApiError('INTERNAL_ERROR', 'Beklenmeyen bir hata oluştu.');
}

/** Doğrulama/sanitize reddi — mutasyon YOK; audit best-effort. */
async function auditRejection(
  input: ProcessUploadInput,
  stage: string,
  error: ApiError,
): Promise<void> {
  const result = await writeAuditLog({
    actorId: input.actorId,
    action: AUDIT_ACTIONS.FILE_UPLOAD,
    entityType: 'media_file',
    cityId: input.cityId ?? undefined,
    afterData: {
      stage,
      kind: input.kind,
      // Güvenli kategori bilgisi (INVALID_FILE/PAYLOAD_TOO_LARGE) — mesaj değil
      code: error.code,
      originalFilename: input.originalFilename.slice(0, 128),
    },
    ipAddress: input.requestContext.ipAddress,
    userAgent: input.requestContext.userAgent,
    requestId: input.requestContext.requestId,
    result: 'failure',
  });
  if (!result.ok) {
    console.error('[upload] rejection audit could not be persisted', { stage });
  }
}

/**
 * Kanonik upload işleme. Tüm admin upload route'ları BURADAN geçer.
 * Depolama ve scanner bağımlılıkları kanonik fabrikalardan çözümlenir
 * (testler bu fabrikaları override eder — ikinci implementasyon YARATILMAZ).
 */
export async function processUpload(input: ProcessUploadInput): Promise<ProcessUploadResult> {
  // ---- 1) Doğrulama ----
  let validated: ValidatedUpload;
  try {
    validated = await validateUpload({
      kind: input.kind,
      data: input.data,
      originalFilename: input.originalFilename,
    });
  } catch (error) {
    const apiError =
      error instanceof ApiError
        ? error
        : internalError();
    if (!(error instanceof ApiError)) {
      console.error('[upload] unexpected validation failure');
    }
    await auditRejection(input, 'validate', apiError);
    return { ok: false, stage: 'validate', error: apiError };
  }

  // ---- 2) Metadata temizliği ----
  let sanitizedData: Uint8Array;
  let stripped: string[];
  try {
    const sanitized = await sanitizeByKind(input.kind, input.data, validated.mime);
    sanitizedData = sanitized.data;
    stripped = sanitized.stripped;
  } catch (error) {
    const apiError = error instanceof ApiError ? error : internalError();
    await auditRejection(input, 'sanitize', apiError);
    return { ok: false, stage: 'sanitize', error: apiError };
  }

  // ---- 3) Checksum (temizlenmiş içerik üzerinden; byteOffset/byteLength korunur) ----
  // Use the canonical checksum implementation shared with public viewers.
  const checksum = await sha256Hex(sanitizedData);

  // ---- 4) Karantina yazımı ----
  const storage = getUploadStorage();
  let stored;
  try {
    stored = await storage.putQuarantine(sanitizedData, {
      contentType: validated.mime,
      extension: validated.extension,
    });
  } catch (error) {
    console.error('[upload] quarantine write failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    const apiError = internalError();
    await auditRejection(input, 'storage', apiError);
    return { ok: false, stage: 'storage', error: apiError };
  }

  // ---- 5) Malware taraması ----
  const scanner = getMalwareScanner();
  let scan;
  try {
    scan = await scanner.scan({
      data: sanitizedData,
      contentType: stored.contentType,
      key: stored.key,
    });
  } catch (error) {
    // Scanner sözleşme ihlali → ERROR (fail-closed)
    console.error('[upload] scanner threw — treating as ERROR', {
      scanner: scanner.name,
      error: error instanceof Error ? error.message : String(error),
    });
    scan = { status: 'ERROR' as MalwareScanOutcome, scanner: scanner.name, detail: 'scanner exception' };
  }
  const scannedAt = new Date();

  // ---- 6) Audit (fail-closed) ----
  // Upload mutasyonu (karantina dosyası + ileride kayıt) ancak audit
  // yazılabiliyorsa ilerler; yazılamazsa karantina dosyası SİLİNİR.
  const auditResult = await writeAuditLog({
    actorId: input.actorId,
    action: AUDIT_ACTIONS.FILE_UPLOAD,
    entityType: 'media_file',
    entityId: stored.key,
    cityId: input.cityId ?? undefined,
    afterData: {
      kind: input.kind,
      contentType: stored.contentType,
      sizeBytes: stored.sizeBytes,
      checksum,
      scanStatus: scan.status,
      scanner: scan.scanner,
      strippedMetadata: stripped.slice(0, 10),
      originalFilename: input.originalFilename.slice(0, 128),
    },
    ipAddress: input.requestContext.ipAddress,
    userAgent: input.requestContext.userAgent,
    requestId: input.requestContext.requestId,
    result: 'success',
  });
  if (!auditResult.ok) {
    await storage.deleteQuarantine(stored.key).catch(() => undefined);
    console.error('[upload] file_upload audit failed — quarantine file removed (fail-closed)');
    return { ok: false, stage: 'audit', error: internalError() };
  }

  // Scan başarısızlığı ek güvenlik olayı (§17.1). Best-effort: birincil
  // file_upload kaydı (scanStatus ile) zaten kalıcılaştırıldı; dosya
  // karantinada ve publish-gate yayını zaten engelliyor.
  if (scan.status !== 'CLEAN') {
    const securityAudit = await writeAuditLog({
      actorId: input.actorId,
      action: AUDIT_ACTIONS.SECURITY_SCAN_FAILURE,
      entityType: 'media_file',
      entityId: stored.key,
      cityId: input.cityId ?? undefined,
      afterData: { scanStatus: scan.status, scanner: scan.scanner, kind: input.kind },
      ipAddress: input.requestContext.ipAddress,
      userAgent: input.requestContext.userAgent,
      requestId: input.requestContext.requestId,
      result: 'failure',
    });
    if (!securityAudit.ok) {
      console.error('[upload] security_scan_failure audit could not be persisted');
    }
  }

  return {
    ok: true,
    quarantineKey: stored.key,
    checksum,
    sizeBytes: stored.sizeBytes,
    contentType: stored.contentType,
    scanStatus: scan.status,
    scannedAt,
    metadata: {
      width: validated.width,
      height: validated.height,
      durationSec: validated.durationSec,
      triangleCount: validated.triangleCount,
      textureCount: validated.textureCount,
      stripped,
    },
  };
}
