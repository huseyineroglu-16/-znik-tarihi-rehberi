/**
 * Admin ekranları için savunmacı DTO ayrıştırma (admin-frontend).
 *
 * Backend liste sözleşmeleri (§8.4) paralel görevle yazıldığından ekranlar
 * API yanıtını GÜVENİLMEZ kabul eder: alan varsa ve tipi uygunsa okunur,
 * yoksa güvenli boş değer kullanılır. Zengin metin/HTML YOK — tüm metinler
 * düz string olarak React escape'ine tabidir (XSS yüzeyi yok, §9.5).
 */

import { resolveTranslation } from '@/lib/i18n/translations';
import type { LanguageCode } from '@/lib/providers/types';

/** Translation Json alanını güvenli görüntüleme metnine çevirir. */
export function displayTranslation(value: unknown, lang: LanguageCode = 'tr'): string {
  const text = resolveTranslation(value, lang);
  return text.length > 0 ? text : '—';
}

/**
 * Backend liste zarflarının bilinen koleksiyon anahtarları (§8.4).
 * Yazılan uçların GERÇEK yanıt şekilleri: audit-logs → `{ logs }`,
 * sites → `{ sites }`, places → `{ places }`, routes → `{ routes }`,
 * media/{type} → `{ media }`; genel zarflar `{ items }` / `{ data }` de
 * desteklenir (savunmacı).
 */
const LIST_ENVELOPE_KEYS = ['items', 'data', 'logs', 'sites', 'places', 'routes', 'media', 'categories'] as const;

/**
 * Liste yanıtını zarf varyasyonlarına karşı ayıklar: `[...]`,
 * `{ items: [...] }`, `{ data: [...] }`, `{ logs: [...] }`,
 * `{ sites: [...] }`, `{ places: [...] }`, `{ routes: [...] }`,
 * `{ media: [...] }`. Beklenmeyen şekilde → boş dizi (fail-safe
 * görüntüleme).
 */
export function extractList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload !== null && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    for (const key of LIST_ENVELOPE_KEYS) {
      const value = record[key];
      if (Array.isArray(value)) return value;
    }
  }
  return [];
}

/** Backend liste uçlarının ortak sayfalama zarfı (§8.1). */
export interface AdminPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * `{ pagination: { page, pageSize, total, totalPages } }` zarfını güvenli
 * okur; alan eksik/ters-tipliyse null (ekran kendi fallback'ine düşer).
 */
export function extractPagination(payload: unknown): AdminPagination | null {
  if (payload === null || typeof payload !== 'object') return null;
  const record = (payload as Record<string, unknown>).pagination;
  if (record === null || typeof record !== 'object') return null;
  const pagination = record as Record<string, unknown>;
  const page = typeof pagination.page === 'number' ? pagination.page : NaN;
  const pageSize = typeof pagination.pageSize === 'number' ? pagination.pageSize : NaN;
  const total = typeof pagination.total === 'number' ? pagination.total : NaN;
  const totalPages = typeof pagination.totalPages === 'number' ? pagination.totalPages : NaN;
  if (!Number.isFinite(page) || !Number.isFinite(pageSize)) return null;
  return {
    page,
    pageSize,
    total: Number.isFinite(total) ? total : 0,
    totalPages: Number.isFinite(totalPages) ? totalPages : 0,
  };
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asOptionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Eser liste satırı (GET /api/admin/sites — sözleşme beklemede, savunmacı). */
export interface AdminSiteRow {
  id: string;
  slug: string;
  name: string;
  cityId: string | null;
  category: string;
  published: boolean;
  moderationStatus: string;
  updatedAt: string;
}

export function toAdminSiteRow(item: unknown): AdminSiteRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  const slug = asString(record.slug);
  if (id.length === 0 || slug.length === 0) return null;
  return {
    id,
    slug,
    name: displayTranslation(record.name),
    cityId: asOptionalString(record.cityId),
    category: asString(record.category),
    published: asBoolean(record.published),
    moderationStatus: asString(record.moderationStatus) || 'UNKNOWN',
    updatedAt: asString(record.updatedAt),
  };
}

/**
 * Rota liste satırı (GET /api/admin/routes → `{ routes, pagination }`;
 * alanlar ROUTE_LIST_SELECT ile birebir — §7.10 RouteTemplate).
 */
export interface AdminRouteRow {
  id: string;
  slug: string;
  name: string;
  cityId: string | null;
  theme: string | null;
  transport: string;
  durationMin: number | null;
  difficulty: string | null;
  accessible: boolean;
  featured: boolean;
  published: boolean;
  stopCount: number;
  createdAt: string;
  updatedAt: string;
}

export function toAdminRouteRow(item: unknown): AdminRouteRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  const slug = asString(record.slug);
  if (id.length === 0 || slug.length === 0) return null;
  const countRecord = (record._count !== null && typeof record._count === 'object')
    ? (record._count as Record<string, unknown>)
    : {};
  return {
    id,
    slug,
    name: displayTranslation(record.name),
    cityId: asOptionalString(record.cityId),
    theme: asOptionalString(record.theme),
    transport: asString(record.transport) || 'walking',
    durationMin: asOptionalNumber(record.durationMin),
    difficulty: asOptionalString(record.difficulty),
    accessible: asBoolean(record.accessible),
    featured: asBoolean(record.featured),
    published: asBoolean(record.published),
    stopCount: asOptionalNumber(countRecord.stops) ?? 0,
    createdAt: asString(record.createdAt),
    updatedAt: asString(record.updatedAt),
  };
}

/** Medya durum satırı (map_model | site_model | audio listeleri). */
export interface AdminMediaRow {
  id: string;
  title: string;
  cityId: string | null;
  siteId: string | null;
  published: boolean;
  moderationStatus: string;
  malwareScanStatus: string;
  updatedAt: string;
}

export function toAdminMediaRow(item: unknown): AdminMediaRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  if (id.length === 0) return null;
  return {
    id,
    title:
      displayTranslation(record.name) !== '—'
        ? displayTranslation(record.name)
        : displayTranslation(record.title),
    cityId: asOptionalString(record.cityId),
    siteId: asOptionalString(record.siteId),
    published: asBoolean(record.published),
    moderationStatus: asString(record.moderationStatus) || 'UNKNOWN',
    malwareScanStatus: asString(record.malwareScanStatus) || 'UNKNOWN',
    updatedAt: asString(record.updatedAt),
  };
}

/** Mekan liste satırı (GET /api/admin/places — sözleşme beklemede). */
export interface AdminPlaceRow {
  id: string;
  slug: string;
  name: string;
  cityId: string | null;
  category: string;
  published: boolean;
}

export function toAdminPlaceRow(item: unknown): AdminPlaceRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  const slug = asString(record.slug);
  if (id.length === 0 || slug.length === 0) return null;
  return {
    id,
    slug,
    name: displayTranslation(record.name),
    cityId: asOptionalString(record.cityId),
    category: asString(record.category),
    published: asBoolean(record.published),
  };
}

/** Sponsorluk satırı (place sponsorships — sözleşme beklemede). */
export interface AdminSponsorshipRow {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  priority: number;
  radiusMeters: number;
  active: boolean;
}

export function toAdminSponsorshipRow(item: unknown): AdminSponsorshipRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  if (id.length === 0) return null;
  return {
    id,
    label: displayTranslation(record.label),
    startDate: asString(record.startDate),
    endDate: asString(record.endDate),
    priority: typeof record.priority === 'number' ? record.priority : 0,
    radiusMeters: typeof record.radiusMeters === 'number' ? record.radiusMeters : 0,
    active: asBoolean(record.active),
  };
}

/** Kategori liste satırı (GET /api/admin/categories). */
export interface AdminCategoryRow {
  id: string;
  cityId: string;
  slug: string;
  name: string;
  nameTr: string;
  nameEn: string;
  icon: string;
  customIconUrl?: string;
}

export function toAdminCategoryRow(item: unknown): AdminCategoryRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  const slug = asString(record.slug);
  if (id.length === 0 || slug.length === 0) return null;
  const nameRecord = (record.name !== null && typeof record.name === 'object')
    ? (record.name as Record<string, unknown>) : {};
  return {
    id, cityId: asString(record.cityId) || '', slug,
    name: displayTranslation(record.name),
    nameTr: typeof nameRecord.tr === 'string' ? nameRecord.tr : '',
    nameEn: typeof nameRecord.en === 'string' ? nameRecord.en : '',
    icon: asString(record.icon) || 'site',
    customIconUrl: asOptionalString(record.customIconUrl) ?? undefined,
  };
}

/** Audit log satırı (GET /api/admin/audit-logs → `{ logs, pagination }`). */
export interface AdminAuditLogRow {
  id: string;
  createdAt: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  cityId: string | null;
  result: string;
}

export function toAdminAuditLogRow(item: unknown): AdminAuditLogRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  const action = asString(record.action);
  if (id.length === 0 || action.length === 0) return null;
  return {
    id,
    createdAt: asString(record.createdAt),
    actorId: asOptionalString(record.actorId),
    action,
    entityType: asString(record.entityType),
    entityId: asOptionalString(record.entityId),
    cityId: asOptionalString(record.cityId),
    result: asString(record.result) || 'unknown',
  };
}

/** Kullanıcı satırı (GET /api/admin/users — BACKLOG, iskelet kullanım için). */
export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  mfaEnabled: boolean;
}

export function toAdminUserRow(item: unknown): AdminUserRow | null {
  if (item === null || typeof item !== 'object') return null;
  const record = item as Record<string, unknown>;
  const id = asString(record.id);
  const email = asString(record.email);
  if (id.length === 0 || email.length === 0) return null;
  return {
    id,
    email,
    name: asString(record.name),
    role: asString(record.role) || 'VIEWER',
    isActive: asBoolean(record.isActive),
    mfaEnabled: asBoolean(record.mfaEnabled),
  };
}
