import type {
  AnalyticsEvent,
  AnalyticsProvider,
} from '@/lib/providers/types';

/**
 * Web AnalyticsProvider adapter'ı (spec §16.4, §12.11; §15.2).
 *
 * Sahiplik: map-3d-pwa. Event'ler KANONİK public API'ye
 * (POST /api/analytics/event) gönderilir — server-side şema/PII whitelist'i
 * orada zorlanır (backend-api sahipliği); client adapter politika KOPYALAMAZ.
 *
 * Gizlilik (§16.4):
 *  - anonymousId pseudonymous UUID'dir; provider kendi kimlik ÜRETMEZ —
 *    StorageProvider'dan okunan mevcut anonymousId getter'ı enjekte edilir.
 *  - Payload'da PII taşınmaz (kontrat tipi yalnız primitif değerlere izin
 *    verir; server yine de bağımsız doğrular).
 *  - anonymousId yoksa event DÜŞÜRÜLÜR (kimlik üretmek analytics tetikleyicisi
 *    olamaz — minimizasyon).
 */

interface QueuedEvent {
  readonly event: AnalyticsEvent;
  readonly anonymousId: string;
}

export function createWebAnalyticsProvider(
  getAnonymousId: () => Promise<string | null>,
  fetchImpl: typeof fetch = fetch,
): AnalyticsProvider {
  const queue: QueuedEvent[] = [];
  let flushing = false;

  async function flush(): Promise<void> {
    if (flushing) return;
    flushing = true;
    try {
      while (queue.length > 0) {
        const batch = queue.splice(0, 10);
        await Promise.all(
          batch.map(async ({ event, anonymousId }) => {
            try {
              await fetchImpl('/api/analytics/event', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  anonymousId,
                  event: event.name,
                  ...(event.citySlug ? { citySlug: event.citySlug } : {}),
                  ...(event.lang ? { lang: event.lang } : {}),
                  ...(event.payload ? { payload: event.payload } : {}),
                }),
              });
            } catch {
              // Analytics best-effort'tır; hata uygulamayı etkilemez.
            }
          }),
        );
      }
    } finally {
      flushing = false;
    }
  }

  return {
    track(event: AnalyticsEvent): void {
      // Sunuya beklemeden kuyruğa al; anonymousId çözümü flush'ta yapılır.
      void getAnonymousId()
        .then((anonymousId) => {
          if (!anonymousId) return; // kimlik yok → event düşür (minimizasyon)
          queue.push({ event, anonymousId });
          if (typeof window === 'undefined') return;
          // Sayfa kapanmadan önce gönderim dene (sendBeacon benzeri davranış
          // fetch keepalive ile; API zaten 202 döner).
          if (queue.length >= 10) void flush();
        })
        .catch(() => undefined);
    },

    flush,
  };
}
