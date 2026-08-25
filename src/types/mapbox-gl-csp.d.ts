/**
 * Tip shim: `mapbox-gl/dist/mapbox-gl-csp` (mapbox-gl 3.28.1).
 *
 * mapbox-gl paketi CSP build'i için ayrı .d.ts sunmaz; `exports` alanındaki
 * `"./dist/*": "./dist/*"` girdisi sayesinde JS çözümü çalışır ancak tip
 * çözümü yoktur. Bu shim CSP build'i ana paketin tip tanımına
 * (`dist/mapbox-gl.d.ts`, default export) yönlendirir — `mapboxgl.workerUrl`
 * dahil tüm API tipleri korunur (bkz. mapbox-gl.d.ts satır 27119).
 *
 * tsconfig include deseni (tüm .ts dosyaları) bu dosyayı otomatik dahil eder.
 */
declare module 'mapbox-gl/dist/mapbox-gl-csp' {
  import mapboxgl from 'mapbox-gl';
  export = mapboxgl;
}
