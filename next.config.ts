import type { NextConfig } from 'next';
import { getMultipartMaxBodyBytes } from './src/lib/upload/config';

/**
 * Next.js konfigürasyonu — spec §9, §18.
 *
 * Güvenlik header'ları (CSP, HSTS, vb.) src/middleware.ts içinde tek yerde
 * uygulanır (spec §9.3–9.4). Statik varlıklar için header'lar altyapı
 * katmanında (CDN/reverse proxy, infra-deployment sahipliği) uygulanacaktır.
 */
const nextConfig: NextConfig = {
  // X-Powered-By header'ını kaldır (bilgi sızıntısı — spec §9.3 ruhu)
  poweredByHeader: false,
  reactStrictMode: true,
  // Output file tracing kökü: proje dizini. /home/pc altında başka bir
  // package-lock.json bulunduğundan Next.js "multiple lockfiles" uyarısı
  // verip tracing kökünü yanlış seçebilir; config'in bulunduğu dizin
  // (= proje kökü) sabitlenir.
  outputFileTracingRoot: __dirname,
  // Middleware gövde aktarım üst sınırı (savunma derinliği): middleware
  // request-header dokunuşu gövdeyi yeniden kurduğunda bu sınırın üstü
  // SESSİZCE KISALIR (varsayılan 10MB) ve multipart parse bozulur. Asıl
  // düzeltme middleware'de (API isteklerinde request header'a dokunulmaz);
  // bu değer gelecekteki bir request-header dokunuşunun upload gövdelerini
  // kesmesini önler. Upload boyut POLİTİKASI burada tanımlanmaz — kanonik
  // kaynak src/lib/upload/config.ts (getMultipartMaxBodyBytes) okunur.
  experimental: {
    middlewareClientMaxBodySize: getMultipartMaxBodyBytes(),
  },
  // Image remote domain allowlist — spec §9.1.
  // CDN domain'i env'den (NEXT_PUBLIC_CDN_BASE_URL, https zorunlu) türetilir;
  // env tanımsız/geçersizse allowlist BOŞ kalır (fail-closed — dış görsel
  // optimize edilmez; CdnImage zaten yalnız CDN URL'lerini render eder).
  images: {
    remotePatterns: buildCdnRemotePatterns(),
  },
  // Production'da production HTTP varsayımı yasak (spec §18.5);
  // HTTPS zorlaması altyapı + HSTS (middleware) ile sağlanır.
};

function buildCdnRemotePatterns(): NonNullable<NextConfig['images']>['remotePatterns'] {
  const raw = process.env.NEXT_PUBLIC_CDN_BASE_URL;
  if (!raw) return [];
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return [];
    return [
      {
        protocol: 'https' as const,
        hostname: url.hostname,
        ...(url.port ? { port: url.port } : {}),
        pathname: '/**',
      },
    ];
  } catch {
    return [];
  }
}

export default nextConfig;
