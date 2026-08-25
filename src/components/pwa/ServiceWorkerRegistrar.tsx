'use client';

import { useEffect } from 'react';

/**
 * Service worker kayıt bileşeni — root layout'a gömülür (spec §14.2).
 * Kayıt mantığı kanonik lib/pwa/register-sw.ts içindedir; bu bileşen
 * yalnızca client-side tetikleme noktasıdır (SSR'da no-op).
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    void import('@/lib/pwa/register-sw').then(({ registerServiceWorker }) => {
      registerServiceWorker();
    });
  }, []);
  return null;
}
