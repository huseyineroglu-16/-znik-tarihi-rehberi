import type { LanguageCode } from '@/lib/providers/types';
import { resolveTranslation } from '@/lib/i18n/translations';
import type { PublicPlaceListItem } from '@/lib/api/public-queries';
import { ExternalLink } from '@/components/ExternalLink';

/**
 * Mekan kartı — yemek/mola listeleri.
 * - website alanı ExternalLink üzerinden http/https whitelist + noopener
 *   noreferrer ile render edilir (spec §9.5); güvenilirse düz metin kalır.
 * - Sponsor etiketi Faz 8'de SponsorListSlot üzerinden gelir (spec §12.9);
 *   bu kartta sponsor verisi RENDER EDİLMEZ (client-controlled boost YASAK).
 */
export function PlaceCard({
  place,
  lang,
}: {
  place: PublicPlaceListItem;
  lang: LanguageCode;
}) {
  const name = resolveTranslation(place.name, lang);
  const description = resolveTranslation(place.description, lang);

  return (
    <article className="card place-card">
      <div className="card__body">
        <h3 className="card__title">{name || place.slug}</h3>
        {description ? <p className="card__text">{description}</p> : null}
        {place.address ? <p className="card__text">{place.address}</p> : null}
        {place.phone ? <p className="card__text">{place.phone}</p> : null}
        {place.website ? (
          <p>
            <ExternalLink href={place.website} ariaLabel={`${name} web sitesi`}>
              Web sitesi
            </ExternalLink>
          </p>
        ) : null}
        {place.tags.length > 0 ? (
          <p className="card__meta">
            {place.tags.map((tag) => (
              <span className="badge" key={tag}>
                {tag}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </article>
  );
}
