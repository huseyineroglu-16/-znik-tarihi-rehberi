import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { ApiError } from '@/lib/api-security/safeError';
import { rejectUnknownFields, validateCitySlug, validateContentSlug } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { QR_GENERATE_ROLES } from '../../__shared__/roles';

/**
 * POST /api/admin/qr/generate (spec §8.4, §5.4 "QR Kod Yönetimi", §13.8).
 *
 * Çıktı YALNIZCA internal canonical QR path'idir:
 *   /{citySlug}/e/{siteSlug}?src=qr&lang=auto
 *
 * Güvenlik:
 *  - auth (QR_GENERATE_ROLES) + CSRF (cookie-backed POST) + cityAccess +
 *    adminMutation rate limit (§8.4 "auth + rate limit").
 *  - Slug'lar kanonik doğrulayıcılardan geçer (path traversal/encoded
 *    bypass reddi — seo/slugs); path SUNucu tarafında validate edilmiş
 *    slug'lardan inşa edilir → open redirect YÜZEYİ YOK (§13.8).
 *  - Dışarıdan gelen HİÇBİR parametre hedef path'i etkileyemez; mutlak
 *    URL üretilmez (admin UI isterse trusted origin'i kendisi ekler).
 */
export const POST = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['POST'] },
  async ({ request, body }) => {
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, ['citySlug', 'siteSlug']);

    // ---- Faz 1: rol + CSRF (varlık sorgusundan ÖNCE) ----
    const auth = await requireRole(request, QR_GENERATE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const citySlug = validateCitySlug(body.citySlug);
    const siteSlug = validateContentSlug(body.siteSlug, 'siteSlug');

    // ---- Varlık doğrulaması (admin yüzeyi: published şart DEĞİL —
    // yayın öncesi QR üretimi meşrudur; yönlendirme publish edilene dek 404 verir) ----
    const city = await prisma.city.findUnique({
      where: { slug: citySlug },
      select: { id: true },
    });
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');

    const site = await prisma.site.findFirst({
      where: { cityId: city.id, slug: siteSlug, deletedAt: null },
      select: { id: true },
    });
    if (!site) throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');

    // ---- Faz 2: cityAccess (kanonik) ----
    const cityAuth = await requireRole(request, QR_GENERATE_ROLES, {
      mutation: true,
      cityId: city.id,
    });
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- §5.4 canonical format (tek kaynak; dış girdi ile DEĞİŞTİRİLEMEZ) ----
    const url = `/${encodeURIComponent(citySlug)}/e/${encodeURIComponent(siteSlug)}?src=qr&lang=auto`;

    return NextResponse.json(
      { url, citySlug, siteSlug, siteId: site.id },
      { headers: { 'cache-control': 'no-store' } },
    );
  },
);
