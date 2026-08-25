'use client';

import { useCallback, useEffect, useState } from 'react';
import type { LanguageCode } from '@/lib/providers/types';

/**
 * CollectionPanel — favoriler/rozetler, StorageProvider arkasında (spec
 * §7.11, §14.4, §16.3; /{city}/koleksiyon yuvası).
 *
 * Güvenlik/gizlilik:
 *  - Veri YALNIZ cihazda (localStorage — StorageProvider arkasında); secret/
 *    token ASLA yazılmaz (spec §14.4). Sunucuya yalnızca anonim progress
 *    gidebilir (/api/progress — ayrı yüzey).
 *  - anonymousId: crypto.randomUUID tabanlı pseudonymous UUID (kanonik
 *    yardımcı: lib/collection/anonymous-id.ts).
 *  - Depolanan JSON okunduğunda SHAPE doğrulanır (§14.4): string dizisi +
 *    slug biçimi + boyut sınırları; bozuksa yok sayılır.
 *  - clearUserData: kullanıcının tüm yerel verisini siler (§14.4).
 *  - Bileşen localStorage'a DOĞRUDAN dokunmaz (§15.4).
 */

const FAVORITES_KEY = 'favorites';
const VISITED_KEY = 'visited';
const MAX_ITEMS = 500;
const SLUG_PATTERN = /^[a-z0-9-]{1,120}$/;

/** Depolanan JSON shape doğrulaması (spec §14.4). */
function toSlugList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is string =>
        typeof item === 'string' && SLUG_PATTERN.test(item),
    )
    .slice(0, MAX_ITEMS);
}

interface CollectionPanelProps {
  readonly citySlug: string;
  readonly lang: LanguageCode;
}

export function CollectionPanel({ citySlug, lang }: CollectionPanelProps) {
  const [favorites, setFavorites] = useState<string[]>([]);
  const [visited, setVisited] = useState<string[]>([]);
  const [anonymousId, setAnonymousId] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);

  useEffect(() => {
    let disposed = false;
    void (async () => {
      const [{ getProviderRegistry }, { getOrCreateAnonymousId }] =
        await Promise.all([
          import('@/lib/providers/registry'),
          import('@/lib/collection/anonymous-id'),
        ]);
      if (disposed) return;
      const storage = getProviderRegistry().storage;
      const [fav, vis, anon] = await Promise.all([
        storage.getJson(FAVORITES_KEY),
        storage.getJson(VISITED_KEY),
        getOrCreateAnonymousId(storage),
      ]);
      if (disposed) return;
      setFavorites(toSlugList(fav));
      setVisited(toSlugList(vis));
      setAnonymousId(anon);
    })().catch(() => undefined);
    return () => {
      disposed = true;
    };
  }, []);

  const handleClear = useCallback(async () => {
    const { getProviderRegistry } = await import('@/lib/providers/registry');
    const storage = getProviderRegistry().storage;
    await storage.clearUserData(); // KV + offline paketler dahil (§14.4)
    setFavorites([]);
    setVisited([]);
    setAnonymousId(null);
    setCleared(true);
  }, []);

  const labels =
    lang === 'en'
      ? {
          favorites: 'Favorites',
          visited: 'Visited sites',
          empty: 'Nothing here yet — explore the city and mark your favorites.',
          anonymous: 'Anonymous ID (stored only on this device):',
          clear: 'Clear all my local data',
          cleared: 'All local data has been cleared.',
          count: (n: number) => `${n} item(s)`,
        }
      : {
          favorites: 'Favoriler',
          visited: 'Gezdiğin eserler',
          empty: 'Burada henüz bir şey yok — şehri keşfet ve favorilerini işaretle.',
          anonymous: 'Anonim kimlik (yalnızca bu cihazda saklanır):',
          clear: 'Yerel verilerimin tamamını sil',
          cleared: 'Tüm yerel veriler silindi.',
          count: (n: number) => `${n} kayıt`,
        };

  return (
    <div data-collection-panel={citySlug} className="collection-panel">
      {favorites.length === 0 && visited.length === 0 ? (
        <p>{labels.empty}</p>
      ) : (
        <>
          <section aria-label={labels.favorites}>
            <h3>
              {labels.favorites} <small>({labels.count(favorites.length)})</small>
            </h3>
            <ul>
              {favorites.map((slug) => (
                <li key={slug}>{slug}</li>
              ))}
            </ul>
          </section>
          <section aria-label={labels.visited}>
            <h3>
              {labels.visited} <small>({labels.count(visited.length)})</small>
            </h3>
            <ul>
              {visited.map((slug) => (
                <li key={slug}>{slug}</li>
              ))}
            </ul>
          </section>
        </>
      )}

      <p>
        {labels.anonymous}{' '}
        <code>{anonymousId ? `${anonymousId.slice(0, 8)}…` : '—'}</code>
      </p>

      <button type="button" onClick={() => void handleClear()}>
        {labels.clear}
      </button>
      {cleared ? (
        <p role="status">
          {labels.cleared}{' '}
          <a href={`/${citySlug}/koleksiyon`}>{lang === 'en' ? 'Reload' : 'Yenile'}</a>
        </p>
      ) : null}
    </div>
  );
}
