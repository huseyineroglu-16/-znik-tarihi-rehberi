import type { AdminRole } from '@prisma/client';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import {
  ADMIN_SESSION_COOKIE,
  validateSession,
  type ValidSession,
} from '@/lib/auth/session';

/**
 * Admin server component veri yardımcıları — admin-frontend.
 *
 * ⚠ GÜVENLİK NOTU: Bu sorgular YALNIZCA görüntüleme verisi üretir ve
 * oturumdan gelen adminUserId ile filtrelenir; yetki KARARI vermez.
 * Bağlayıcı yetkilendirme API katmanında kanonik requireRole +
 * requireCityAccess ile yapılır (src/lib/auth/requireRole.ts). Bu modül
 * o primitifin KOPYASI DEĞİL, ekran verisi hazırlığıdir (AGENTS.md §4).
 *
 * Süper admin her şehre erişir (requireCityAccess sözleşmesiyle hizalı).
 */

/**
 * Korunan admin SAYFASI için oturum doğrulama (UX katmanı).
 *
 * Kanonik validateSession'i YENİDEN KULLANIR (kopya YOK). Next.js App
 * Router'da sayfa ve layout paralel render edildiğinden veri okuyan her
 * sayfa kendi doğrulamasını yapar; geçersiz oturum → /admin/login.
 * Bu, API seviyesindeki bağlayıcı requireRole kontrolünün YERİNE
 * GEÇMEZ (spec §9.2) — yalnızca sayfa UX'idir.
 */
export async function requireAdminPageSession(): Promise<ValidSession> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  const validated = await validateSession(token);
  if (!validated.ok) {
    redirect('/admin/login');
  }
  return validated.session;
}

export interface AdminCityOption {
  id: string;
  slug: string;
  name: string;
}

function toCityOption(city: { id: string; slug: string; name: unknown }): AdminCityOption {
  return {
    id: city.id,
    slug: city.slug,
    name: resolveTranslation(city.name) || city.slug,
  };
}

/** Kullanıcının yetkili şehirleri (SUPER_ADMIN: tümü — §5.2 city-scoped UX). */
export async function getAuthorizedCities(
  adminUserId: string,
  role: AdminRole,
): Promise<AdminCityOption[]> {
  if (role === 'SUPER_ADMIN') {
    const cities = await prisma.city.findMany({
      select: { id: true, slug: true, name: true },
      orderBy: { slug: 'asc' },
    });
    return cities.map(toCityOption);
  }
  const access = await prisma.adminUserCityAccess.findMany({
    where: { adminUserId },
    select: { city: { select: { id: true, slug: true, name: true } } },
    orderBy: { cityId: 'asc' },
  });
  return access.map((row) => toCityOption(row.city));
}

export interface AdminSiteOption {
  id: string;
  slug: string;
  name: string;
  cityId: string;
}

/** Yetkili şehirlerdeki eserler (upload formlarındaki site seçimi için). */
export async function getAuthorizedSites(
  adminUserId: string,
  role: AdminRole,
): Promise<AdminSiteOption[]> {
  const cities = await getAuthorizedCities(adminUserId, role);
  if (cities.length === 0) return [];
  const cityIds = cities.map((city) => city.id);
  const sites = await prisma.site.findMany({
    where: { cityId: { in: cityIds }, deletedAt: null },
    select: { id: true, slug: true, name: true, cityId: true },
    orderBy: { slug: 'asc' },
    take: 200,
  });
  return sites.map((site) => ({
    id: site.id,
    slug: site.slug,
    name: resolveTranslation(site.name) || site.slug,
    cityId: site.cityId,
  }));
}
