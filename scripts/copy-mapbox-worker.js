/**
 * mapbox-gl CSP build worker'ını public/'a kopyalar.
 *
 * NEDEN: `src/lib/providers/map/mapbox/mapbox-adapter.ts` mapbox-gl'in CSP
 * build'ini kullanır ve worker'ı same-origin path'ten yükler
 * (`mapboxgl.workerUrl = '/mapbox-gl-csp-worker.js'`). Bu dosya
 * node_modules'dan public/'a kopyalanmalıdır; manuel kopya sürüm drift'ine
 * açık olduğundan `postinstall` ile otomatikleştirilir (mapbox-gl sürümü
 * değişse bile worker her zaman yüklü paketle eşleşir).
 *
 * Güvenlik notu: Kaynak sabit bir node_modules path'idir; dış girdi içermez.
 * Çıktı statik olarak sunulur (`worker-src 'self'` — spec §9.4).
 */
const { copyFileSync, existsSync } = require('node:fs');
const { resolve } = require('node:path');

const SOURCE = resolve(__dirname, '..', 'node_modules/mapbox-gl/dist/mapbox-gl-csp-worker.js');
const TARGET = resolve(__dirname, '..', 'public/mapbox-gl-csp-worker.js');

if (!existsSync(SOURCE)) {
  console.error(
    `[copy-mapbox-worker] HATA: Kaynak bulunamadı: ${SOURCE}\n` +
      '  mapbox-gl kurulu mu? `npm install` çalıştırıp tekrar deneyin.',
  );
  process.exit(1);
}

try {
  copyFileSync(SOURCE, TARGET);
  console.log(`[copy-mapbox-worker] OK: ${SOURCE} -> ${TARGET}`);
} catch (error) {
  console.error(`[copy-mapbox-worker] HATA: Kopyalama başarısız: ${error?.message ?? error}`);
  process.exit(1);
}
