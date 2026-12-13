/**
 * Service worker kaydı (spec §14.2) — map-3d-pwa sahipliği.
 *
 * Kurallar:
 *  - Kayıt YALNIZCA client-side (tarayıcı) ve PRODUCTION'da yapılır.
 *  - Yalnızca güvenli bağlam (HTTPS/localhost — SW zaten gerektirir;
 *    açık kontrol savunma derinliği).
 *  - Kayıt başarısızlığı uygulamayı etkilemez (PWA bir enhancement'dır).
 */

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (process.env.NODE_ENV !== 'production') return; // dev'de kayıt YOK
  if (!window.isSecureContext) return; // HTTPS zorunlu (spec §14.2)
  if (!('serviceWorker' in navigator)) return;

  const register = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch((err) => {
        // Kayıt hatası sessizce loglanır; sayfa işlevselliği etkilenmez.
        console.warn('[pwa] service worker registration failed', err);
      });
  };

  if (typeof document !== 'undefined' && document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
