import type { AdminRole } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

/**
 * Admin listeleme endpoint'leri için ortak city-scope çözümleyici
 * (spec §5.2/§5.4 "Dashboard metrikleri yalnız yetkili şehirler").
 *
 * Sahiplik: backend-api (admin API uygulaması). Yetki KARARI kanonik
 * requireRole/requireCityAccess'a aittir; bu yardımcı yalnızca LİSTE
 * sorgularının where koşuluna erişilebilir şehir kümesini taşır.
 */

export interface CityScope {
  /** true → tüm şehirler (SUPER_ADMIN). */
  all: boolean;
  /** all=false iken erişilebilir cityId kümesi (boş olabilir). */
  cityIds: string[];
}

/** Rol için erişilebilir şehir kapsamını çözer (tek DB okuması). */
export async function resolveCityScope(
  adminUserId: string,
  role: AdminRole,
): Promise<CityScope> {
  if (role === 'SUPER_ADMIN') return { all: true, cityIds: [] };
  const access = await prisma.adminUserCityAccess.findMany({
    where: { adminUserId },
    select: { cityId: true },
  });
  return { all: false, cityIds: access.map((a) => a.cityId) };
}

/**
 * Liste where'i için cityId koşulu: tümü → undefined; kapsamlı → { in }.
 * Explicit cityId parametresi kapsamın DIŞINDAYSAYDI null döner (403 için).
 */
export function cityScopeWhere(
  scope: CityScope,
  explicitCityId?: string,
): { where: { cityId: string | { in: string[] } | undefined }; forbidden: boolean } {
  if (scope.all) {
    return { where: { cityId: explicitCityId }, forbidden: false };
  }
  if (explicitCityId !== undefined) {
    if (!scope.cityIds.includes(explicitCityId)) {
      return { where: { cityId: { in: [] } }, forbidden: true };
    }
    return { where: { cityId: explicitCityId }, forbidden: false };
  }
  return { where: { cityId: { in: scope.cityIds } }, forbidden: false };
}
