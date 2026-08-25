/**
 * /{city} segmenti yüklenme durumu (spec §9.1 — resilient public UX).
 * Sunucu bileşeni; istemciye veri/secret geçmez.
 */
export default function CityLoading() {
  return (
    <main className="status-page">
      <p role="status" aria-live="polite">
        İçerik yükleniyor…
      </p>
    </main>
  );
}
