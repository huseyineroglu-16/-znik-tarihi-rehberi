'use client';

import { useMemo, useState } from 'react';
import type { LanguageCode, TransportMode } from '@/lib/providers/types';

/**
 * Rota oluşturucu — CLIENT COMPONENT (spec §9.2 /{city}/rota/olustur, §7.10).
 *
 * Güvenlik modeli:
 *  - Seçim durumu (duraklar, ulaşım) YALNIZCA client-side useState'te tutulur;
 *    DB'ye/analytics'e/loga YAZILMAZ.
 *  - Optimizasyon POST /api/routes/optimize'a gider; otorite SERVER'dır
 *    (§8.5): durak sayısı 2..25, lat/lng range, transport whitelist ve
 *    bilinmeyen alan reddi orada doğrulanır. Client verisi güvenilmez.
 *  - Ulaşım modu sabit whitelist'tir (walking/car/bike — §7.10; değerler
 *    kanonik TransportMode kontratıyla `satisfies` ile kilitlenir);
 *    serbest metin YOK.
 *  - Başlangıç noktası TEST sabitidir: yalnız istek gövdesinde gönderilir,
 *    server'da saklanmaz (§16.2 konum gizliliği), UI'da açıkça etiketlenir.
 *  - Hata zarfı kanonik { error: { code, message } } biçimidir (§8.2);
 *    kullanıcıya YALNIZ server'ın güvenli generic message'ı gösterilir.
 *  - Client component'e secret GEÇMEZ (§9.1); prop'lar yalnız published
 *    server sorgusundan türetilmiş görünen verilerdir (koordinatlar public
 *    içerik parçasıdır, secret değildir).
 *
 * Rota önizlemesi: erişilebilir SVG polyline (start → optimize sıralı
 * duraklar). MapProvider kontratı (project-architecture sahipliği) henüz
 * çizgi/polyline DESTEKLEMEDİĞİ için provider'a dokunulmadan SVG kullanılır;
 * MapHandle'e polyline yeteneği eklendiğinde bu önizleme map-3d-pwa
 * sahipliğinde harita katmanına taşınabilir (belgeleme notu, §15.2).
 * SVG'de inline style YERİNE presentation attribute kullanılır (CSP
 * style-src 'self' ile uyumlu); ham dış URL/innerHTML/dangerouslySetInnerHTML YOK.
 */

const TRANSPORT_OPTIONS = [
  { value: 'walking', labelTr: 'Yürüyerek', labelEn: 'Walking' },
  { value: 'car', labelTr: 'Araçla', labelEn: 'Car' },
  { value: 'bike', labelTr: 'Bisikletle', labelEn: 'Bike' },
] as const satisfies readonly {
  value: TransportMode;
  labelTr: string;
  labelEn: string;
}[];

type TransportOption = (typeof TRANSPORT_OPTIONS)[number]['value'];

/** §8.3 sunucu sınırları (otorite server; client yalnız erken UX geri bildirimi verir). */
const MIN_STOPS = 2;
const MAX_STOPS = 25;

/**
 * Test başlangıç konumu — YALNIZ optimize isteğinin `start` alanında
 * gönderilir; server'da saklanmaz/loglanmaz (§16.2), client'ta kalıcı
 * depoya yazılmaz. UI'da "Test başlangıç konumu" olarak etiketlenir.
 */
const TEST_START_POINT = {
  lat: 40.42010892435537,
  lng: 29.71776188690767,
} as const;

export interface RouteBuilderSite {
  slug: string;
  name: string;
  /**
   * Koordinatlar YALNIZ published server sorgusundan gelir (public içerik).
   * Sayfa henüz lat/lng aktarmıyorsa alanlar yoktur ve o eser optimize
   * durağı OLAMAZ (fail-closed); server validasyonu yine de otoritedir.
   */
  lat?: number;
  lng?: number;
}

interface OptimizedRouteResult {
  readonly orderedStopIds: readonly string[];
  readonly totalDistanceMeters: number;
  readonly totalDurationMin: number;
}

interface ResolvedStop {
  readonly slug: string;
  readonly name: string;
  readonly lat: number;
  readonly lng: number;
}

type BuilderState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'success'; readonly result: OptimizedRouteResult };

// ═══════════════ Saf yardımcılar (client savunma katmanı) ═══════════════

/** Yayınlanmış eser koordinatını doğrular; geçersizse null (fail-closed). */
function sitePosition(site: RouteBuilderSite): { lat: number; lng: number } | null {
  if (
    typeof site.lat === 'number' &&
    typeof site.lng === 'number' &&
    Number.isFinite(site.lat) &&
    Number.isFinite(site.lng) &&
    site.lat >= -90 &&
    site.lat <= 90 &&
    site.lng >= -180 &&
    site.lng <= 180
  ) {
    return { lat: site.lat, lng: site.lng };
  }
  return null;
}

/**
 * Başarı yanıtı şekil doğrulaması — client yanıtı DAHİ güvenilmez kabul
 * edilir; bozuk/beklenmeyen şema → güvenli generic hata (§8.2).
 */
function parseOptimizeResponse(raw: unknown): OptimizedRouteResult | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  const ids = record.orderedStopIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_STOPS) return null;
  const allValidIds = ids.every(
    (id) => typeof id === 'string' && id.length >= 1 && id.length <= 64,
  );
  if (!allValidIds) return null;

  const distance = record.totalDistanceMeters;
  const duration = record.totalDurationMin;
  if (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0) return null;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) return null;

  return {
    orderedStopIds: ids as readonly string[],
    totalDistanceMeters: distance,
    totalDurationMin: duration,
  };
}

/**
 * Kanonik hata zarfından { error: { message } } güvenli mesajı alır.
 * Zarf bozuksa/eksikse fallback generic mesaj döner — server mesajları
 * zaten generic/güvenlidir (§8.2); React metin olarak render edilir
 * (HTML enjeksiyon yüzeyi yok).
 */
function parseSafeErrorMessage(raw: unknown, fallback: string): string {
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const error = (raw as Record<string, unknown>).error;
    if (error !== null && typeof error === 'object' && !Array.isArray(error)) {
      const message = (error as Record<string, unknown>).message;
      if (typeof message === 'string' && message.trim().length > 0 && message.length <= 500) {
        return message;
      }
    }
  }
  return fallback;
}

/** Optimize sırayı bilinen published eserlere çözer; bilinmeyen id ATLANIR. */
function resolveOrderedStops(
  result: OptimizedRouteResult,
  sites: readonly RouteBuilderSite[],
): ResolvedStop[] {
  const bySlug = new Map<string, RouteBuilderSite>();
  for (const site of sites) bySlug.set(site.slug, site);
  const stops: ResolvedStop[] = [];
  for (const id of result.orderedStopIds) {
    const site = bySlug.get(id);
    if (!site) continue;
    const position = sitePosition(site);
    if (!position) continue;
    stops.push({ slug: site.slug, name: site.name, ...position });
  }
  return stops;
}

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function formatDuration(minutes: number, lang: LanguageCode): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return lang === 'en' ? `${rest} min` : `${rest} dk`;
  if (rest === 0) return lang === 'en' ? `${hours} h` : `${hours} sa`;
  return lang === 'en' ? `${hours} h ${rest} min` : `${hours} sa ${rest} dk`;
}

// ═══════════════ SVG rota önizlemesi ═══════════════

const PREVIEW_W = 320;
const PREVIEW_H = 200;
const PREVIEW_PAD = 28;

interface PreviewPoint {
  readonly key: string;
  readonly lat: number;
  readonly lng: number;
  readonly kind: 'start' | 'stop';
  /** Durak sıra numarası (start için 0). */
  readonly order: number;
}

interface ProjectedPoint extends PreviewPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Basit düzlemsel projeksiyon: lat/lng sınır kutusu → viewBox. Küçük şehir
 * alanı için yeterlidir; bozulmuş (tek nokta) kutularda merkezleme yapılır.
 */
function projectPoints(points: readonly PreviewPoint[]): ProjectedPoint[] {
  if (points.length === 0) return [];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const point of points) {
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
  }
  const spanLat = maxLat - minLat;
  const spanLng = maxLng - minLng;
  const innerW = PREVIEW_W - PREVIEW_PAD * 2;
  const innerH = PREVIEW_H - PREVIEW_PAD * 2;
  return points.map((point) => ({
    ...point,
    x:
      spanLng > 1e-9
        ? PREVIEW_PAD + ((point.lng - minLng) / spanLng) * innerW
        : PREVIEW_W / 2,
    y:
      spanLat > 1e-9
        ? PREVIEW_PAD + ((maxLat - point.lat) / spanLat) * innerH
        : PREVIEW_H / 2,
  }));
}

/**
 * Erişilebilir SVG önizleme: start (altın) + optimize sıralı duraklar
 * (petrol, sıra numaralı) ve polyline. Renkler globals.css paletinin sabit
 * karşılıklarıdır; inline style KULLANILMAZ (CSP style-src 'self').
 */
function RoutePreviewSvg({
  points,
  ariaLabel,
}: {
  points: readonly PreviewPoint[];
  ariaLabel: string;
}) {
  const projected = projectPoints(points);
  if (projected.length === 0) return null;
  const polylinePoints = projected
    .map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`}
      role="img"
      aria-label={ariaLabel}
      className="route-builder__preview"
    >
      <rect
        x="1"
        y="1"
        width={PREVIEW_W - 2}
        height={PREVIEW_H - 2}
        rx="10"
        fill="#f6f1e7"
        stroke="#e3dac7"
        strokeWidth="2"
      />
      {projected.length > 1 ? (
        <polyline
          points={polylinePoints}
          fill="none"
          stroke="#0e8f96"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : null}
      {projected.map((point) =>
        point.kind === 'start' ? (
          <circle
            key={point.key}
            cx={point.x}
            cy={point.y}
            r="7"
            fill="#b98a1f"
            stroke="#fffdf8"
            strokeWidth="2"
          />
        ) : (
          <g key={point.key}>
            <circle
              cx={point.x}
              cy={point.y}
              r="8"
              fill="#11404f"
              stroke="#fffdf8"
              strokeWidth="2"
            />
            <text
              x={point.x}
              y={point.y}
              textAnchor="middle"
              dy="0.35em"
              fill="#fffdf8"
              fontSize="9"
              fontWeight="700"
            >
              {point.order}
            </text>
          </g>
        ),
      )}
    </svg>
  );
}

// ═══════════════ Bileşen ═══════════════

export function RouteBuilderClient({
  sites,
  lang,
}: {
  sites: readonly RouteBuilderSite[];
  lang: LanguageCode;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [transport, setTransport] = useState<TransportOption>('walking');
  const [state, setState] = useState<BuilderState>({ status: 'idle' });

  const labels =
    lang === 'en'
      ? {
          title: 'Create your route',
          empty: 'No published sites to select in this city yet.',
          sitesLegend: 'Select stops',
          selected: (n: number) => `${n} stops selected`,
          minSelection: 'Select at least 2 stops to create a route.',
          transport: 'Transport',
          startPoint: 'Test start location',
          startPointNote: 'Used only to calculate this route; never stored.',
          optimize: 'Create route',
          optimizing: 'Calculating route…',
          errorGeneric: 'Route could not be created. Please try again later.',
          resultTitle: 'Optimized route',
          resultSummary: (n: number, distance: string, duration: string) =>
            `Route ready: ${n} stops, ${distance}, about ${duration}.`,
          distance: 'Total distance',
          duration: 'Estimated time',
          retry: 'Try again',
          clear: 'Clear',
          previewAria: (n: number) =>
            `Route preview: test start point and ${n} stops in optimized order`,
        }
      : {
          title: 'Kendi rotanı oluştur',
          empty: 'Bu şehirde henüz seçilebilir yayınlanmış eser yok.',
          sitesLegend: 'Durakları seç',
          selected: (n: number) => `${n} durak seçildi`,
          minSelection: 'Rota oluşturmak için en az 2 durak seçin.',
          transport: 'Ulaşım',
          startPoint: 'Test başlangıç konumu',
          startPointNote: 'Yalnız rota hesabı için kullanılır; saklanmaz.',
          optimize: 'Rotayı oluştur',
          optimizing: 'Rota hesaplanıyor…',
          errorGeneric: 'Rota oluşturulamadı. Lütfen daha sonra tekrar deneyin.',
          resultTitle: 'Optimize edilmiş rota',
          resultSummary: (n: number, distance: string, duration: string) =>
            `Rota hazır: ${n} durak, ${distance}, yaklaşık ${duration}.`,
          distance: 'Toplam mesafe',
          duration: 'Tahmini süre',
          retry: 'Yeniden dene',
          clear: 'Temizle',
          previewAria: (n: number) =>
            `Rota önizlemesi: test başlangıç noktası ve optimize sıradaki ${n} durak`,
        };

  /** Gönderilebilir duraklar: seçili + geçerli koordinatlı (fail-closed). */
  const validStops = useMemo(
    () =>
      sites.filter(
        (site) => selected.has(site.slug) && sitePosition(site) !== null,
      ),
    [sites, selected],
  );

  const loading = state.status === 'loading';
  const canSubmit = validStops.length >= MIN_STOPS && !loading;

  function toggle(slug: string): void {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) {
        next.delete(slug);
      } else if (next.size < MAX_STOPS) {
        // §8.3 üst sınırı: 25'ten fazlası seçilemez (server yine de otorite).
        next.add(slug);
      }
      return next;
    });
  }

  async function handleOptimize(): Promise<void> {
    if (validStops.length < MIN_STOPS || loading) return;
    setState({ status: 'loading' });
    try {
      const response = await fetch('/api/routes/optimize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          stops: validStops.map((site) => {
            const position = sitePosition(site);
            return { id: site.slug, lat: position?.lat, lng: position?.lng };
          }),
          start: { lat: TEST_START_POINT.lat, lng: TEST_START_POINT.lng },
          transportMode: transport,
        }),
      });
      const raw: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setState({
          status: 'error',
          message: parseSafeErrorMessage(raw, labels.errorGeneric),
        });
        return;
      }
      const result = parseOptimizeResponse(raw);
      if (!result) {
        // Geçersiz/bozuk yanıt gövdesi → güvenli generic hata (§8.2).
        setState({ status: 'error', message: labels.errorGeneric });
        return;
      }
      setState({ status: 'success', result });
    } catch {
      setState({ status: 'error', message: labels.errorGeneric });
    }
  }

  function handleClear(): void {
    setSelected(new Set());
    setState({ status: 'idle' });
  }

  const resolvedStops =
    state.status === 'success'
      ? resolveOrderedStops(state.result, sites)
      : [];
  const previewPoints: PreviewPoint[] =
    state.status === 'success'
      ? [
          {
            key: 'start',
            lat: TEST_START_POINT.lat,
            lng: TEST_START_POINT.lng,
            kind: 'start',
            order: 0,
          },
          ...resolvedStops.map((stop, index) => ({
            key: stop.slug,
            lat: stop.lat,
            lng: stop.lng,
            kind: 'stop' as const,
            order: index + 1,
          })),
        ]
      : [];

  return (
    <section aria-label={labels.title} className="route-builder">
      <h2>{labels.title}</h2>
      {sites.length === 0 ? (
        <p>{labels.empty}</p>
      ) : (
        <>
          <fieldset disabled={loading}>
            <legend>{labels.transport}</legend>
            {TRANSPORT_OPTIONS.map((option) => (
              <label key={option.value}>
                <input
                  type="radio"
                  name="transport"
                  value={option.value}
                  checked={transport === option.value}
                  onChange={() => setTransport(option.value)}
                />
                {lang === 'en' ? option.labelEn : option.labelTr}
              </label>
            ))}
          </fieldset>

          <p className="route-builder__start">
            <strong>{labels.startPoint}</strong>{' '}
            ({TEST_START_POINT.lat.toFixed(5)}, {TEST_START_POINT.lng.toFixed(5)})
            {' — '}
            {labels.startPointNote}
          </p>

          <fieldset disabled={loading}>
            <legend>{labels.sitesLegend}</legend>
            <ul>
              {sites.map((site) => (
                <li key={site.slug}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.has(site.slug)}
                      disabled={
                        !selected.has(site.slug) && selected.size >= MAX_STOPS
                      }
                      onChange={() => toggle(site.slug)}
                    />
                    {site.name}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          <p aria-live="polite">{labels.selected(selected.size)}</p>
          {validStops.length < MIN_STOPS ? (
            <p className="route-builder__hint">{labels.minSelection}</p>
          ) : null}

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              void handleOptimize();
            }}
          >
            {labels.optimize}
          </button>

          {loading ? <p role="status">{labels.optimizing}</p> : null}

          {state.status === 'error' ? (
            <div className="route-builder__error">
              <p role="alert">{state.message}</p>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => {
                  void handleOptimize();
                }}
              >
                {labels.retry}
              </button>
            </div>
          ) : null}

          {state.status === 'success' ? (
            <div className="route-builder__result">
              <h3>{labels.resultTitle}</h3>
              <p role="status">
                {labels.resultSummary(
                  resolvedStops.length,
                  formatDistance(state.result.totalDistanceMeters),
                  formatDuration(state.result.totalDurationMin, lang),
                )}
              </p>
              <ol>
                {resolvedStops.map((stop) => (
                  <li key={stop.slug}>{stop.name}</li>
                ))}
              </ol>
              <dl>
                <dt>{labels.distance}</dt>
                <dd>{formatDistance(state.result.totalDistanceMeters)}</dd>
                <dt>{labels.duration}</dt>
                <dd>{formatDuration(state.result.totalDurationMin, lang)}</dd>
              </dl>
              {previewPoints.length > 0 ? (
                <RoutePreviewSvg
                  points={previewPoints}
                  ariaLabel={labels.previewAria(resolvedStops.length)}
                />
              ) : null}
              <div className="route-builder__actions">
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => {
                    void handleOptimize();
                  }}
                >
                  {labels.retry}
                </button>
                <button type="button" onClick={handleClear}>
                  {labels.clear}
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
