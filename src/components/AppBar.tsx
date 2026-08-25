import Link from 'next/link';
import type { LanguageCode } from '@/lib/providers/types';
import { languageUrl } from '@/lib/seo/page-metadata';

/**
 * AppBar — public içerik sayfalarının kompakt üst başlık barı (app-shell).
 * Geri bağlantısı YALNIZ server-side inşa edilen internal şehir ana
 * yoludur (open redirect yüzeyi YOK). Stiller globals.css `.app-bar*`.
 */
export function AppBar({
  citySlug,
  lang,
  defaultLang,
  title,
}: {
  citySlug: string;
  lang: LanguageCode;
  defaultLang: LanguageCode;
  title: string;
}) {
  const homeHref = languageUrl(`/${citySlug}`, lang, defaultLang);
  const backLabel = lang === 'en' ? 'Back to city home' : 'Şehir ana sayfasına dön';
  return (
    <header className="app-bar">
      <Link className="app-bar__back" href={homeHref} aria-label={backLabel}>
        <span aria-hidden="true">←</span>
      </Link>
      <p className="app-bar__title">{title}</p>
    </header>
  );
}
