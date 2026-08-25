'use client';

/**
 * /{city} segmenti hata sınırı (spec §9.1 — safe error handling).
 * Hata detayı (stack, DB mesajı vb.) KULLANICIYA SIZMAZ; yalnız genel
 * mesaj + yeniden dene gösterilir. error nesnesi log'a/dışarıya yazılmaz.
 */
export default function CityError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="status-page">
      <h1>Bir sorun oluştu</h1>
      <p role="alert">
        İçerik görüntülenemedi. Lütfen kısa süre sonra tekrar deneyin.
      </p>
      <button type="button" className="cta" onClick={() => reset()}>
        Yeniden dene
      </button>
    </main>
  );
}
