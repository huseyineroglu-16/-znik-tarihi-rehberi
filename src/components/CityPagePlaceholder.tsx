/**
 * Public sayfa iskelet placeholder'ı (public-web sahipliği).
 *
 * Gerçek içerik Faz 5'te gelir. Bu bileşen yalnızca route ağacının
 * derlenebilir ve slug validasyonunun bağlı olduğu iskeleti sağlar.
 * Server component'tir; client'a secret verilmez (spec §9.1).
 */
export function CityPagePlaceholder({
  citySlug,
  title,
  note,
}: {
  citySlug: string;
  title: string;
  note?: string;
}) {
  return (
    <main>
      <h1>
        {title} — {citySlug}
      </h1>
      <p>Bu sayfa Faz 5&apos;te doldurulacaktır (placeholder).</p>
      {note ? <p>{note}</p> : null}
    </main>
  );
}
