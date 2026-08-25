import { randomUUID } from 'node:crypto';

/**
 * Next.js Request'ten güvenli audit bağlamı çıkarır (spec §17.2).
 *
 * Sahiplik: audit-logging (AGENTS.md §4).
 *
 * GÜVEN NOTU: `X-Forwarded-For` istemci tarafından taklit edilebilir.
 * Bu header YALNIZCA `RATE_LIMIT_TRUST_PROXY=true` iken (bilinen bir
 * ters proxy'nin arkasında koşulduğunda) okunur; aksi halde ipAddress
 * boş döner — sahte IP'in audit log'a sızmasına izin verilmez.
 */

export interface AuditRequestContext {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string;
}

const USER_AGENT_MAX_LENGTH = 256;
const REQUEST_ID_MAX_LENGTH = 128;
/** requestId olarak kabul edilen tek desen: alfanumerik + `-`/`_`. */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const IP_MAX_LENGTH = 45; // IPv6 maksimum uzunluk

function isTrustProxyEnabled(): boolean {
  return process.env.RATE_LIMIT_TRUST_PROXY === 'true';
}

/**
 * X-Forwarded-For'un SAĞDAN (rightmost) ilk elemanı alınır.
 *
 * Rightmost gerekçesi (güvenlik incelemesi M-2): append eden proxy
 * zincirinde sol elemanlar istemci tarafından spoof edilebilir
 * (`X-Forwarded-For: 1.1.1.1, <gerçek IP>`). Sağdan ilk eleman bize en
 * yakın trusted proxy'nin yazdığı değerdir. Değer basit biçim
 * doğrulamasından geçemezse yok sayılır.
 */
function extractForwardedFor(request: Request): string | null {
  const header = request.headers.get('x-forwarded-for');
  if (!header) return null;

  const parts = header.split(',');
  const rightmost = parts[parts.length - 1]?.trim() ?? '';
  if (!rightmost || rightmost.length > IP_MAX_LENGTH) return null;
  // IPv4 / IPv6 benzeri karakterler dışında bir şey kabul edilmez.
  if (!/^[0-9a-fA-F:.]+$/.test(rightmost)) return null;
  return rightmost;
}

/**
 * Header'dan gelen requestId yalnızca güvenli desenle kabul edilir
 * (log injection önleme); aksi halde yenisi üretilir.
 */
function resolveRequestId(request: Request): string {
  const header = request.headers.get('x-request-id');
  if (header && REQUEST_ID_PATTERN.test(header)) return header;
  return randomUUID();
}

function resolveUserAgent(request: Request): string | null {
  const ua = request.headers.get('user-agent');
  if (!ua) return null;
  return ua.length > USER_AGENT_MAX_LENGTH
    ? ua.slice(0, USER_AGENT_MAX_LENGTH)
    : ua;
}

/**
 * Request'ten audit bağlamını çıkarır.
 *
 * - ipAddress: trust-proxy KAPALIYSA her zaman `null` (IP sızıntısı yok).
 * - userAgent: 256 karaktere kırpılır.
 * - requestId: güvenli header değeri veya üretilen UUID.
 */
export function extractAuditRequestContext(
  request: Request,
): AuditRequestContext {
  return {
    ipAddress: isTrustProxyEnabled() ? extractForwardedFor(request) : null,
    userAgent: resolveUserAgent(request),
    requestId: resolveRequestId(request),
  };
}
