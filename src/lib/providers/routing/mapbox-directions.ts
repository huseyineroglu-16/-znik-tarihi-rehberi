/**
 * Mapbox Directions v5 RoutingProvider adapter'ı — SERVER-ONLY
 * (spec §15.2 RoutingProvider kontratı; §16.2 log gizliliği).
 *
 * Sahiplik: map-3d-pwa (server-side routing adapter'ı).
 *
 * ⚠️ BU ADAPTER CLIENT REGISTRY'SİNE EKLENMEZ (YASAK):
 *  - `MAPBOX_SECRET_TOKEN` gizli anahtarını okur; client bundle'a/import
 *    grafiğine girmesi secret sızıntısıdır. `src/lib/providers/registry.ts`
 *    (client composition root) bu modülü ASLA import etmez; yalnızca
 *    server-side API route'ları (backend-api) doğrudan kullanır.
 *  - Kullanıcı koordinatları üçüncü tarafa (Mapbox) iletilir — bu, yerel
 *    `routing/local.ts` provider'ından bilinçli ve açık bir sapmadır;
 *    çağıran API katmanı bunu politika olarak onaylamış olmalıdır.
 *
 * Davranış (görev T3 kontratı):
 *  1. Durak SIRASI yerel NN+2-opt çekirdeği (`optimizeStopOrder`) ile
 *     belirlenir — tek kanonik optimizasyon implementasyonu yeniden
 *     kullanılır (AGENTS.md §4). Yalnızca sıra alınır; yerel yaklaşık
 *     mesafe/süre değerleri ATILIR.
 *  2. Waypoints = start + sıralı duraklar + end (yerel çekirdeğin
 *     varsayılan uç semantiğiyle birebir: start verilmediyse ilk durak,
 *     end verilmediyse son girdi durağı) → legs sayısı = durak + 1
 *     (kontrat yerel provider ile tutarlı).
 *  3. Directions'a tek istek (≤25 koordinat); 26–27 koordinat → 2 sıralı
 *     parça (paylaşılan ara noktayla), geometri/leg'ler birleştirilir.
 *  4. Yanıt: `routes[0].geometry` polyline6 → decode → WGS84 doğrulama;
 *     `legs[]` gerçek mesafe/süre. Leg başına geometri, overview
 *     geometrisinin waypoint sınırlarından monotonic nearest-match ile
 *     bölünmesiyle türetilir (`steps=false` nedeniyle API leg geometrisi
 *     dönmez); ardışık leg geometrileri uç noktaları paylaşarak tam rota
 *     geometrisini oluşturur (yerel provider semantiğiyle aynı).
 *
 * Gizlilik (spec §16.2 — ZORUNLU):
 *  - Bu modül HİÇBİR ŞEY loglamaz (console* çağrısı YOK).
 *  - Hata mesajları generic'tir: koordinat, URL, access token veya yanıt
 *    gövdesi İÇERMEZ. Yalnızca HTTP status (sayı) ve sanitize edilmiş
 *    Mapbox hata kodu (safeCode) taşınır.
 *
 * Fail-closed:
 *  - `MAPBOX_SECRET_TOKEN` yok → çağrı anında tipli hata (retry'sız).
 *  - Timeout (`MAPBOX_DIRECTIONS_TIMEOUT_MS`, default 8000ms) AbortController
 *    ile; timeout RETRY'sız (bütçe zaten tükenmiştir).
 *  - Yalnızca geçici ağ hatasında (fetch'in network-level reddi) tam 1 retry
 *    (backoff'suz — deterministik test edilebilirlik).
 *  - HTTP 4xx/5xx → retry YOK → tipli hata.
 *
 * NOT (T4): `approximate: false` meta bilgisi OptimizedRoute kontratına
 * BU adapter tarafından eklenmez; kontratı bozmadan gerekiyorsa route
 * katmanında sarılır (T4 bağlayacak).
 */

import { haversineMeters, optimizeStopOrder } from '@/lib/routing/optimize';
import { decodePolyline, PolylineDecodeError } from '@/lib/routing/polyline';
import type {
  LatLng,
  OptimizedRoute,
  RouteLeg,
  RoutingProvider,
  TransportMode,
} from '@/lib/providers/types';

// ───────────────────────── Sabitler ─────────────────────────

/** Sabit host — açık uçlu URL oluşturma YOK (SSRF yüzeyi kapalı). */
const DIRECTIONS_BASE_URL = 'https://api.mapbox.com/directions/v5/mapbox';

const PROFILE_BY_TRANSPORT_MODE: Readonly<Record<TransportMode, string>> = {
  walking: 'walking',
  car: 'driving',
  bike: 'cycling',
};

/** Mapbox Directions v5 istek başına koordinat üst sınırı. */
const MAX_COORDINATES_PER_REQUEST = 25;

const DEFAULT_TIMEOUT_MS = 8000;

/** safeCode whitelist: Mapbox yanıt `code` alanı için güvenli biçim. */
const SAFE_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

// ───────────────────────── Tipli hatalar ─────────────────────────

export type MapboxRoutingErrorCode =
  | 'missing-token'
  | 'timeout'
  | 'mapbox-error'
  | 'no-route'
  | 'invalid-response';

/**
 * Tipli adapter hatası. `message` generic'tir; koordinat/URL/token içermez
 * (spec §16.2). `status` HTTP durum kodu, `safeCode` sanitize edilmiş
 * Mapbox hata kodudur — ikisi de log'a/yanıta güvenle yazılabilir.
 */
export class MapboxDirectionsError extends Error {
  readonly code: MapboxRoutingErrorCode;
  readonly status?: number;
  readonly safeCode?: string;

  constructor(
    code: MapboxRoutingErrorCode,
    status?: number,
    safeCode?: string,
  ) {
    super(errorMessage(code, status, safeCode));
    this.name = 'MapboxDirectionsError';
    this.code = code;
    this.status = status;
    this.safeCode = safeCode;
  }
}

function errorMessage(
  code: MapboxRoutingErrorCode,
  status?: number,
  safeCode?: string,
): string {
  switch (code) {
    case 'missing-token':
      return 'mapbox directions: MAPBOX_SECRET_TOKEN is not configured';
    case 'timeout':
      return 'mapbox directions: request timed out';
    case 'mapbox-error':
      return `mapbox directions: upstream error (${status ?? 'unknown'}${safeCode ? `, ${safeCode}` : ''})`;
    case 'no-route':
      return 'mapbox directions: no route found';
    case 'invalid-response':
      return 'mapbox directions: invalid upstream response';
  }
}

/** Mapbox yanıt gövdesinden loglanabilir (safe) hata kodu çıkarır. */
function extractSafeCode(body: unknown): string | undefined {
  if (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { code?: unknown }).code === 'string'
  ) {
    const raw = (body as { code: string }).code;
    return SAFE_CODE_PATTERN.test(raw) ? raw : 'unknown';
  }
  return undefined;
}

// ───────────────────────── Yardımcılar ─────────────────────────

function resolveTimeoutMs(): number {
  const raw = process.env.MAPBOX_DIRECTIONS_TIMEOUT_MS;
  const parsed = raw !== undefined && raw !== '' ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : DEFAULT_TIMEOUT_MS;
}

function isValidLatLng(point: LatLng): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

/** Koordinatı Directions path biçimine yazar (`lng,lat`; düz ondalık). */
function formatCoordinate(point: LatLng): string {
  return `${point.lng.toFixed(6)},${point.lat.toFixed(6)}`;
}

// ───────────────────────── HTTP katmanı ─────────────────────────

async function fetchOnce(
  url: string,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
  } catch (error) {
    if (controller.signal.aborted) {
      // Abort timeout'tan geldi → tipli timeout hatası (retry'sız).
      throw new MapboxDirectionsError('timeout');
    }
    throw error; // geçici ağ hatası — üst katman retry kararı verir
  } finally {
    clearTimeout(timer);
  }
}

/** Tek segment isteği; yalnızca geçici ağ hatasında 1 retry. */
async function fetchWithRetry(
  url: string,
  timeoutMs: number,
): Promise<Response> {
  try {
    return await fetchOnce(url, timeoutMs);
  } catch (error) {
    if (error instanceof MapboxDirectionsError) {
      // timeout / tipli hata → retry YOK (fail-closed, bütçe korunur).
      throw error;
    }
    // Network-level reddi (fetch TypeError vb.) → tam 1 retry.
    return fetchOnce(url, timeoutMs);
  }
}

// ───────────────────────── Yanıt işleme ─────────────────────────

interface DirectionsLegSummary {
  readonly distanceMeters: number;
  readonly durationMin: number;
}

interface DirectionsSegment {
  readonly geometry: readonly LatLng[];
  readonly legs: readonly DirectionsLegSummary[];
}

/**
 * Tek Directions isteği gönderir ve yanıtı doğrular.
 * URL ve koordinatlar HİÇBİR hata yoluna/log'a sızdırılmaz (§16.2).
 */
async function requestSegment(
  waypoints: readonly LatLng[],
  profile: string,
  token: string,
  timeoutMs: number,
): Promise<DirectionsSegment> {
  const coordinatePath = waypoints.map(formatCoordinate).join(';');
  const query = new URLSearchParams({
    access_token: token,
    alternatives: 'false',
    geometries: 'polyline6',
    overview: 'full',
    steps: 'false',
    continue_straight: 'true',
  }).toString();
  const url = `${DIRECTIONS_BASE_URL}/${profile}/${coordinatePath}?${query}`;

  const response = await fetchWithRetry(url, timeoutMs);

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null; // gövde çözümlenemedi — status'a göre hata verilir
  }

  if (!response.ok) {
    throw new MapboxDirectionsError(
      'mapbox-error',
      response.status,
      extractSafeCode(body) ?? 'unknown',
    );
  }

  if (typeof body !== 'object' || body === null) {
    throw new MapboxDirectionsError('invalid-response');
  }
  const record = body as { routes?: unknown; code?: unknown };

  // Mapbox 200 + code:"NoRoute" (ya da boş routes) dönebilir → no-route.
  // `routes` alanının hiç olmaması biçim ihlalidir → invalid-response.
  if (
    (typeof record.code === 'string' && record.code === 'NoRoute') ||
    (Array.isArray(record.routes) && record.routes.length === 0)
  ) {
    throw new MapboxDirectionsError('no-route');
  }
  if (!Array.isArray(record.routes)) {
    throw new MapboxDirectionsError('invalid-response');
  }
  const route = record.routes[0];
  if (typeof route !== 'object' || route === null) {
    throw new MapboxDirectionsError('invalid-response');
  }
  const { geometry, legs: rawLegs } = route as {
    geometry?: unknown;
    legs?: unknown;
  };

  if (typeof geometry !== 'string' || geometry.length === 0) {
    throw new MapboxDirectionsError('invalid-response');
  }
  let decoded: LatLng[];
  try {
    decoded = decodePolyline(geometry, 6);
  } catch (error) {
    if (error instanceof PolylineDecodeError) {
      throw new MapboxDirectionsError('invalid-response');
    }
    throw error;
  }
  if (decoded.length < 2 || decoded.some((p) => !isValidLatLng(p))) {
    throw new MapboxDirectionsError('invalid-response');
  }

  if (
    !Array.isArray(rawLegs) ||
    rawLegs.length !== waypoints.length - 1 ||
    rawLegs.some((leg) => {
      if (typeof leg !== 'object' || leg === null) return true;
      const { distance, duration } = leg as {
        distance?: unknown;
        duration?: unknown;
      };
      return (
        typeof distance !== 'number' ||
        !Number.isFinite(distance) ||
        distance < 0 ||
        typeof duration !== 'number' ||
        !Number.isFinite(duration) ||
        duration < 0
      );
    })
  ) {
    throw new MapboxDirectionsError('invalid-response');
  }

  const legs: DirectionsLegSummary[] = (
    rawLegs as Array<{ distance: number; duration: number }>
  ).map((leg) => ({
    distanceMeters: Math.round(leg.distance),
    durationMin: Math.round(leg.duration / 60),
  }));

  return { geometry: decoded, legs };
}

/**
 * Overview geometrisini waypoint sınırlarından leg'lere böler.
 * `steps=false` nedeniyle API leg geometrisi dönmez; sınırlar monotonic
 * nearest-match ile bulunur (her arama bir önceki sınırdan başlar →
 * sıra korunur). Ardışık leg geometrileri ortak uç nokta paylaşır ve
 * birleşimi tam rota geometrisini verir (yerel provider semantiği).
 */
function splitGeometryIntoLegs(
  geometry: readonly LatLng[],
  waypoints: readonly LatLng[],
): LatLng[][] {
  const legCount = waypoints.length - 1;
  const boundaries: number[] = new Array<number>(legCount + 1);
  boundaries[0] = 0;
  boundaries[legCount] = geometry.length - 1;

  for (let k = 1; k < legCount; k++) {
    const from = boundaries[k - 1]!;
    let best = from;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = from; i < geometry.length; i++) {
      const d = haversineMeters(geometry[i]!, waypoints[k]!);
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    boundaries[k] = best;
  }

  const legGeometries: LatLng[][] = [];
  for (let j = 0; j < legCount; j++) {
    const slice = geometry.slice(boundaries[j]!, boundaries[j + 1]! + 1);
    // Sıfır uzunluklu leg (ör. tekrarlanan koordinat) → tek nokta kalır;
    // kontrat yerel provider gibi [uç, uç] verir → nokta çoğaltılır.
    legGeometries.push(
      slice.length >= 2 ? slice : [slice[0]!, slice[0]!],
    );
  }
  return legGeometries;
}

/**
 * Waypoint listesini ≤25 koordinatlı ardışık parçalara böler.
 * Parçalar ara noktayı paylaşır (birleşik geometri kesintisizdir):
 * 26–27 koordinat → 2 sıralı parça.
 */
function planSegments(waypoints: readonly LatLng[]): LatLng[][] {
  const segments: LatLng[][] = [];
  let offset = 0;
  while (offset < waypoints.length - 1) {
    const take = Math.min(MAX_COORDINATES_PER_REQUEST, waypoints.length - offset);
    segments.push(waypoints.slice(offset, offset + take));
    offset += take - 1; // son nokta sonraki parçanın ilk noktası
  }
  return segments;
}

// ───────────────────────── Provider ─────────────────────────

/**
 * Server-only Mapbox Directions RoutingProvider fabrikası.
 * Token çağrı anında env'den okunur (fail-closed) — kurucu parametresi
 * olarak alınmaz, böylece secret asla çağıran koda/log'a sızmaz.
 *
 * CLIENT REGISTRY'YE EKLENMEZ — bkz. dosya başlığı.
 */
export function createMapboxDirectionsRoutingProvider(): RoutingProvider {
  return {
    async optimizeStops(input): Promise<OptimizedRoute> {
      const { stops, transportMode } = input;
      const token = process.env.MAPBOX_SECRET_TOKEN?.trim();
      if (!token) {
        // Fail-closed: secret yok → istek denenmez, token loglanmaz.
        throw new MapboxDirectionsError('missing-token');
      }

      // Girdi koordinatları WGS84 doğrulaması (defense in depth; API
      // katmanı da doğrular). Geçersiz → RangeError (çekirdek ile aynı
      // girdi hatası semantiği).
      const allInputs: readonly LatLng[] = input.start || input.end
        ? [
            ...stops.map((s) => s.position),
            ...(input.start ? [input.start] : []),
            ...(input.end ? [input.end] : []),
          ]
        : stops.map((s) => s.position);
      if (allInputs.some((p) => !isValidLatLng(p))) {
        throw new RangeError('routing: invalid WGS84 coordinate in input');
      }

      // 1) Sıra: yerel NN+2-opt çekirdeği (kanonik implementasyon).
      //    Durak sayısı sınırı (2..25) burada zorlanır → RangeError.
      const local = optimizeStopOrder(input);

      const positionById = new Map(stops.map((s) => [s.id, s.position] as const));
      const orderedPositions = local.orderedStopIds.map((id) => {
        const position = positionById.get(id);
        if (!position) {
          throw new MapboxDirectionsError('invalid-response');
        }
        return position;
      });

      // 2) Waypoints: start + sıralı duraklar (+ end yalnızca belirtilmişse).
      //    Belirtilmemiş end = rota son optimize durağında biter (spurious leg YOK).
      const startPoint = input.start ?? stops[0]!.position;
      const hasEnd = input.end !== undefined;
      const endPoint = hasEnd ? input.end : null;
      const waypoints: LatLng[] = hasEnd
        ? [startPoint, ...orderedPositions, endPoint]
        : [startPoint, ...orderedPositions];

      const profile = PROFILE_BY_TRANSPORT_MODE[transportMode];
      const timeoutMs = resolveTimeoutMs();

      // 3) Segmentleri sırayla iste ve birleştir.
      const segments = planSegments(waypoints);
      const legs: RouteLeg[] = [];
      for (const segmentWaypoints of segments) {
        const segment = await requestSegment(
          segmentWaypoints,
          profile,
          token,
          timeoutMs,
        );
        const legGeometries = splitGeometryIntoLegs(
          segment.geometry,
          segmentWaypoints,
        );
        segment.legs.forEach((leg, j) => {
          legs.push({
            distanceMeters: leg.distanceMeters,
            durationMin: leg.durationMin,
            geometry: legGeometries[j]!,
          });
        });
      }

      // 4) Toplamlar gerçek leg değerlerinden.
      const totalDistanceMeters = legs.reduce(
        (acc, leg) => acc + leg.distanceMeters,
        0,
      );
      const totalDurationMin = legs.reduce(
        (acc, leg) => acc + leg.durationMin,
        0,
      );

      return {
        orderedStopIds: local.orderedStopIds,
        legs,
        totalDistanceMeters: Math.round(totalDistanceMeters),
        totalDurationMin: Math.round(totalDurationMin),
      };
    },
  };
}
