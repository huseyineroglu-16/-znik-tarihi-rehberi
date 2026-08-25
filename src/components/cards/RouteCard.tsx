import Link from 'next/link';
import type { LanguageCode } from '@/lib/providers/types';
import { resolveTranslation } from '@/lib/i18n/translations';
import { languageUrl } from '@/lib/seo/page-metadata';
import type { PublicRouteListItem } from '@/lib/api/public-queries';

/**
 * Transport whitelist etiketi (spec §7.10 / §15.2 TransportMode):
 * DB enum değerinden YALNIZ sabit etiket tablosuna eşleme — serbest metin YOK.
 */
const TRANSPORT_LABELS: Readonly<
  Record<string, Record<LanguageCode, string>>
> = {
  WALKING: { tr: 'Yürüyüş', en: 'Walking' },
  CAR: { tr: 'Araç', en: 'Car' },
  BIKE: { tr: 'Bisiklet', en: 'Bike' },
};

export function transportLabel(
  transport: string,
  lang: LanguageCode,
): string {
  const entry = TRANSPORT_LABELS[transport];
  return entry ? entry[lang] : transport;
}

/** Rota kartı — liste yüzeyleri (şehir ana sayfası, rota listesi). */
export function RouteCard({
  route,
  citySlug,
  lang,
  defaultLang,
}: {
  route: PublicRouteListItem;
  citySlug: string;
  lang: LanguageCode;
  defaultLang: LanguageCode;
}) {
  const name = resolveTranslation(route.name, lang);
  const description = resolveTranslation(route.description, lang);
  const path = `/${citySlug}/rota/${route.slug}`;

  return (
    <article className="card route-card">
      <div className="card__body">
        <h3 className="card__title">
          <Link href={languageUrl(path, lang, defaultLang)}>{name || route.slug}</Link>
        </h3>
        {description ? <p className="card__text">{description}</p> : null}
        <p className="card__meta">
          <span className="badge">{transportLabel(route.transport, lang)}</span>
          {route.durationMin != null ? (
            <span className="badge">~{route.durationMin} dk</span>
          ) : null}
          {route.theme ? <span className="badge">{route.theme}</span> : null}
          {route.accessible ? <span className="badge">♿</span> : null}
        </p>
      </div>
    </article>
  );
}
