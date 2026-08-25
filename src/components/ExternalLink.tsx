import type { ReactNode } from 'react';
import { safeExternalHttpUrl } from '@/lib/seo/safe-external-url';

/**
 * Dış bağlantı — spec §9.5: href scheme whitelist (http/https; javascript:,
 * data:, file:, vbscript: RED), target=_blank + rel="noopener noreferrer".
 * Güvenilmez URL'de <a> ÜRETİLMEZ; çocuk düğüm düz metin olarak kalır.
 */
export function ExternalLink({
  href,
  children,
  ariaLabel,
}: {
  href: unknown;
  children: ReactNode;
  ariaLabel?: string;
}) {
  const safeUrl = safeExternalHttpUrl(href);
  if (!safeUrl) {
    return <span>{children}</span>;
  }
  return (
    <a
      href={safeUrl}
      target="_blank"
      rel="noopener noreferrer"
      {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
    >
      {children}
    </a>
  );
}
