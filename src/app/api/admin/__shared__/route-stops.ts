import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/api-security/safeError';
import { validateDbId } from '@/lib/api-security/validate';
import { optionalInt, optionalTranslations } from './json-fields';

/**
 * Rota durakları (RouteStop) ortak doğrulaması (spec §5.4 "Rota Yönetimi",
 * §7.10) — POST /api/admin/routes ve PATCH /api/admin/routes/{id} paylaşır.
 *
 * Kurallar:
 *  - Durak sayısı üst sınırı 50.
 *  - Her durak siteId/placeId/photoPointId'den TAM OLARAK BİRİNE bağlıdır.
 *  - order dizisi 0'dan başlayan ardışık tam sayılar olmalıdır
 *    (0,1,2,...; @@unique([routeId, order]) + "order sıralı" §5.4).
 *  - Tüm duraklar route ile AYNI cityId'de olmalıdır (§5.4 "Duraklar aynı
 *    şehirde olmalıdır") — toplu sorguyla doğrulanır.
 *  - note alanı kanonik translations sanitizasyonundan geçer.
 */

export const MAX_ROUTE_STOPS = 50;
export const MAX_STOP_VISIT_TIME_MIN = 600;

export interface ValidatedRouteStop {
  siteId?: string;
  placeId?: string;
  photoPointId?: string;
  order: number;
  visitTimeMin?: number;
  note?: object;
}

function stopError(reason: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Geçersiz durak verisi.', {
    details: { fields: [{ field: 'stops', reason }] },
  });
}

/**
 * Durak listesini doğrular + aynı-şehir kontrolünü toplu sorgularla yapar.
 * Dönen liste createMany için hazırdır (routeId hariç).
 */
export async function validateRouteStops(
  rawStops: unknown,
  cityId: string,
): Promise<ValidatedRouteStop[]> {
  if (!Array.isArray(rawStops) || rawStops.length === 0) {
    throw stopError('en az bir durak gereklidir');
  }
  if (rawStops.length > MAX_ROUTE_STOPS) {
    throw stopError(`en fazla ${MAX_ROUTE_STOPS} durak`);
  }

  const stops: ValidatedRouteStop[] = [];
  const siteIds = new Set<string>();
  const placeIds = new Set<string>();
  const photoPointIds = new Set<string>();

  rawStops.forEach((raw, index) => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw stopError(`${index}. durak nesne olmalı`);
    }
    const stop = raw as Record<string, unknown>;

    const refs = ['siteId', 'placeId', 'photoPointId'].filter((key) => stop[key] !== undefined);
    if (refs.length !== 1) {
      throw stopError(
        `${index}. durak tam olarak bir siteId/placeId/photoPointId içermeli`,
      );
    }
    const refField = refs[0] as 'siteId' | 'placeId' | 'photoPointId';
    const refId = validateDbId(stop[refField], `stops.${index}.${refField}`);

    const order = stop.order;
    if (typeof order !== 'number' || !Number.isInteger(order)) {
      throw stopError(`${index}. durak order tam sayı olmalı`);
    }

    const visitTimeMin = optionalInt(stop, 'visitTimeMin', {
      min: 1,
      max: MAX_STOP_VISIT_TIME_MIN,
    });

    let note: object | undefined;
    if (stop.note !== undefined) {
      const noteTranslations = optionalTranslations(stop, 'note');
      if (noteTranslations === null) {
        throw stopError(`${index}. durak note boş olamaz (temizlenemez)`);
      }
      if (noteTranslations !== undefined) note = noteTranslations;
    }

    // Bilinmeyen durak alanları RED (mass-assignment önleme).
    const allowed = new Set([
      'siteId', 'placeId', 'photoPointId', 'order', 'visitTimeMin', 'note',
    ]);
    for (const key of Object.keys(stop)) {
      if (!allowed.has(key)) {
        throw stopError(`${index}. durak bilinmeyen alan: ${key}`);
      }
    }

    if (refField === 'siteId') siteIds.add(refId);
    else if (refField === 'placeId') placeIds.add(refId);
    else photoPointIds.add(refId);

    stops.push({
      [refField]: refId,
      order,
      ...(visitTimeMin !== undefined ? { visitTimeMin } : {}),
      ...(note !== undefined ? { note } : {}),
    });
  });

  // order: 0'dan başlayan ardışık dizi (§5.4 "order sıralı").
  const orders = new Set(stops.map((s) => s.order));
  if (orders.size !== stops.length) throw stopError('order değerleri benzersiz olmalı');
  for (let i = 0; i < stops.length; i += 1) {
    if (!orders.has(i)) {
      throw stopError('order 0..N-1 ardışık tam sayılar olmalı');
    }
  }

  // ---- Aynı-şehir kontrolü (toplu; N+1 sorgu YOK) ----
  if (siteIds.size > 0) {
    const found = await prisma.site.findMany({
      where: { id: { in: [...siteIds] }, cityId, deletedAt: null },
      select: { id: true },
    });
    if (found.length !== siteIds.size) {
      throw stopError('tüm eser durakları bu şehirde ve silinmemiş olmalı');
    }
  }
  if (placeIds.size > 0) {
    const found = await prisma.place.findMany({
      where: { id: { in: [...placeIds] }, cityId, deletedAt: null },
      select: { id: true },
    });
    if (found.length !== placeIds.size) {
      throw stopError('tüm mekan durakları bu şehirde ve silinmemiş olmalı');
    }
  }
  if (photoPointIds.size > 0) {
    const found = await prisma.photoPoint.findMany({
      where: { id: { in: [...photoPointIds] }, cityId },
      select: { id: true },
    });
    if (found.length !== photoPointIds.size) {
      throw stopError('tüm fotoğraf noktası durakları bu şehirde olmalı');
    }
  }

  return stops;
}
