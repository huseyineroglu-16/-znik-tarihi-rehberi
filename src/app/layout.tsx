import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { canonicalOriginOrNull } from '@/lib/seo/site-url';
import { ServiceWorkerRegistrar } from '@/components/pwa/ServiceWorkerRegistrar';
import './globals.css';

/**
 * metadataBase YALNIZCA trusted env origin'inden (spec §13.3); tanımsızsa
 * atlanır — sayfa bazlı canonical/og:url zaten buildPageMetadata ile mutlak
 * ve trusted üretilir.
 */
const metadataBase = canonicalOriginOrNull();

export const metadata: Metadata = {
  title: {
    default: 'İznik 3D Tarihi Rehber',
    template: '%s | İznik 3D Rehber',
  },
  description:
    'İznik tarihi yapılarını 3D modeller, sesli rehber ve rotalarla keşfedin.',
  ...(metadataBase ? { metadataBase: new URL(metadataBase) } : {}),
};

/**
 * Viewport: mobil-öncelikli PWA; viewportFit=cover → tam ekran harita
 * çentik (notch) alanlarına kadar uzanır, güvenli alanlar CSS env() ile
 * korunur. themeColor manifest'teki tema ile aynı (spec §14.1).
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f5e4b',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>
        {children}
        {/* PWA: SW kaydı yalnız production + secure context (spec §14.2) */}
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
