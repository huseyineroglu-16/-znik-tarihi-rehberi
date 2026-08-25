import Image from 'next/image';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';

/**
 * CDN görseli — spec §9.1 (Image remote domains allowlist), §13.7.
 * Yalnız trusted CDN origin'inden gelen mutlak https URL'ler render edilir;
 * diğerleri (veya CDN env tanımsızsa HEPSİ) fail-closed olarak hiç render
 * edilmez. next/image remotePatterns next.config.ts'de aynı env'den beslenir.
 */
export function CdnImage({
  src,
  alt,
  width,
  height,
  sizes,
  priority = false,
}: {
  src: unknown;
  alt: string;
  width: number;
  height: number;
  sizes?: string;
  priority?: boolean;
}) {
  if (!isAllowedCdnUrl(src)) return null;
  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      {...(sizes ? { sizes } : {})}
      {...(priority ? { priority } : {})}
    />
  );
}
