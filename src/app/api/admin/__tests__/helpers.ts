/**
 * Admin route test yardımcıları — YALNIZCA test.
 *
 * Kanonik primitifler (issueCsrfToken, validateSession sözleşme şekli)
 * yeniden KULLANILIR; ikinci auth implementasyonu YARATILMAZ.
 */

import { NextRequest } from 'next/server';
import type { AdminRole } from '@prisma/client';
import { issueCsrfToken } from '@/lib/auth/csrf';
import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session';

export const TEST_SESSION_TOKEN = 'test-session-token-1';

/** validateSession'ın adminSession.findUnique ile döndüğü kayıt şekli. */
export function buildSessionRecord(overrides: {
  role?: AdminRole;
  userId?: string;
  isActive?: boolean;
} = {}) {
  const now = Date.now();
  return {
    id: 'session-1',
    revokedAt: null,
    idleExpiresAt: new Date(now + 30 * 60_000),
    absoluteExpiresAt: new Date(now + 8 * 3_600_000),
    adminUser: {
      id: overrides.userId ?? 'admin-1',
      email: 'admin@iznik.test',
      name: 'Test Admin',
      role: overrides.role ?? 'CONTENT_ADMIN',
      isActive: overrides.isActive ?? true,
      mfaEnabled: true,
      mfaEnforced: true,
    },
  };
}

export interface AdminRequestOptions {
  /** FormData gövdesi (multipart) — body ile birlikte VERİLMEZ. */
  form?: FormData;
  /** Ham gövde (JSON vb.). */
  body?: string;
  /** HTTP metodu (varsayılan: 'POST'). GET/PATCH/DELETE testleri için. */
  method?: string;
  /** Oturum cookie'si gönderilsin mi (varsayılan: evet). */
  session?: boolean;
  /** 'valid' (varsayılan) | 'missing' | 'wrong'. */
  csrf?: 'valid' | 'missing' | 'wrong';
  /** Ek header'lar (content-type, content-length vb.). */
  headers?: Record<string, string>;
}

/** Yetkilendirilmiş (veya özellikle yetkisizleştirilmiş) admin isteği üretir. */
export function makeAdminRequest(path: string, options: AdminRequestOptions = {}): NextRequest {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const cookieParts: string[] = [];
  if (options.session !== false) {
    cookieParts.push(`${ADMIN_SESSION_COOKIE}=${TEST_SESSION_TOKEN}`);
  }
  const csrfMode = options.csrf ?? 'valid';
  if (csrfMode !== 'missing') {
    const csrf = issueCsrfToken();
    cookieParts.push(`iznik_admin_csrf=${csrfMode === 'wrong' ? `${csrf}x` : csrf}`);
    headers['x-csrf-token'] = csrf;
  }
  if (cookieParts.length > 0) headers['cookie'] = cookieParts.join('; ');

  const init = {
    method: options.method ?? 'POST',
    headers,
    ...(options.form !== undefined ? { body: options.form } : {}),
    ...(options.body !== undefined ? { body: options.body } : {}),
  } as ConstructorParameters<typeof NextRequest>[1];
  return new NextRequest(`http://localhost${path}`, init);
}

/** Yetkilendirilmiş admin GET isteği (cookie header'lı NextRequest). */
export function makeAdminGetRequest(
  path: string,
  options: Omit<AdminRequestOptions, 'method' | 'body' | 'form'> = {},
): NextRequest {
  return makeAdminRequest(path, { ...options, method: 'GET' });
}

/** Route context: withApiHandler imzası (params promise). */
export function routeCtx<P extends Record<string, string>>(
  params: P,
): { params: Promise<P> } {
  return { params: Promise.resolve(params) };
}
