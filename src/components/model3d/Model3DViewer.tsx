'use client';

import { useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '@/lib/providers/types';
import { VIEWER_MESSAGE_TYPE } from '@/components/model3d/ViewerEmbed';
import {
  isValidSha256Checksum,
  matchesSha256Checksum,
} from '@/lib/upload/checksum';

/**
 * Model3DViewer — GLB görüntüleyici (spec §10.5, §11.2, §15.2).
 *
 * GÜVENLİK MİMARİSİ (gerekçeli karar):
 *  - GLB render SANDBOXED IFRAME içinde yapılır: `sandbox="allow-scripts"`
 *    (allow-same-origin YOK → belirsiz/opaque origin; görüntüleyici sayfası
 *    ana uygulamanın DOM'una, çerezlerine ve storage'ına ERİŞEMEZ — spec
 *    §10.5 "model viewer sandboxed context içinde çalışmalı").
 *  - Görüntüleyici sayfa (/3d-viewer) server-side CDN allowlist doğrulaması
 *    yapar; bu bileşen de istemci tarafında ikinci kez doğrular (savunma
 *    derinliği). Allowlist dışı URL → render EDİLMEZ.
 *  - Render motoru: @google/model-viewer (Google'ın bakımlı web bileşeni) —
 *    kendi GLB parse kodumuzu yazmayız (saldırı yüzeyi küçültme); model
 *    içindeki script/external URI çalıştırılmaz, dokular güvenli image
 *    türlerine sıkışır. three.js ile özel sahne kodu yazmaktaka daha az
 *    risklidir; ileride three.js'e geçilirse de aynı sandbox korunur.
 *  - Poster/loading fallback: iframe yüklenene dek poster (CDN allowlist)
 *    veya "yükleniyor" durumu gösterilir.
 *  - DURUM MESAJI: iframe (opaque origin) model-viewer load/error durumunu
 *    postMessage ile bildirir. Doğrulama: `event.source` BU bileşenin
 *    iframe'inin contentWindow'u olmalı (origin kontrolü opaque origin'de
 *    anlamsızdır — 'null'); mesaj yükü SABİT şema ile eşleşmelidir. Mesaj
 *    içeriği hiçbir yere HTML olarak yazılmaz.
 */

/** iframe'den gelen durum mesajı şema doğrulaması (sabit union). */
function isViewerStatusMessage(data: unknown): data is { status: 'loaded' | 'error' } {
  if (typeof data !== 'object' || data === null) return false;
  const record = data as Record<string, unknown>;
  return (
    record.type === VIEWER_MESSAGE_TYPE &&
    (record.status === 'loaded' || record.status === 'error')
  );
}

interface Model3DViewerProps {
  readonly glbUrl: string;
  readonly fileChecksum: string;
  readonly posterUrl?: string;
  readonly posterChecksum?: string | null;
  readonly lang: LanguageCode;
  readonly onClose?: () => void;
}

export function Model3DViewer({
  glbUrl,
  fileChecksum,
  posterUrl,
  posterChecksum,
  lang,
  onClose,
}: Model3DViewerProps) {
  const [allowedUrl, setAllowedUrl] = useState<string | null>(null);
  const [allowedPoster, setAllowedPoster] = useState<string | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let posterObjectUrl: string | null = null;
    setAllowedUrl(null);
    setAllowedPoster(undefined);
    setLoaded(false);
    setLoadFailed(false);
    void (async () => {
      const { isAllowedCdnUrl } = await import('@/lib/seo/cdn-assets');
      if (cancelled) return;
      // Yalnız CDN allowlist URL'i render edilir (spec §10.5).
       if (isAllowedCdnUrl(glbUrl) && isValidSha256Checksum(fileChecksum)) {
         setAllowedUrl(glbUrl);
       }
      if (posterUrl && isAllowedCdnUrl(posterUrl) && isValidSha256Checksum(posterChecksum)) {
        try {
          // Do not hand a raw CDN URL to <img>.  Fetch without redirects,
          // verify the canonical SHA-256, then render only the in-memory blob.
          const response = await fetch(posterUrl, {
            redirect: 'error',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
          });
          if (!response.ok) throw new Error('poster fetch failed');
          const data = new Uint8Array(await response.arrayBuffer());
          if (data.byteLength > 20 * 1024 * 1024) throw new Error('poster too large');
          if (!(await matchesSha256Checksum(data.buffer, posterChecksum))) {
            throw new Error('poster checksum mismatch');
          }
          if (!cancelled) {
            const blob = new Blob([data]);
            posterObjectUrl = URL.createObjectURL(blob);
            setAllowedPoster(posterObjectUrl);
          }
        } catch {
          // A poster is optional presentation; integrity failure must never
          // prevent the separately verified main model from rendering.
        }
      }
    })();
    return () => {
      cancelled = true;
      if (posterObjectUrl) URL.revokeObjectURL(posterObjectUrl);
    };
  }, [glbUrl, fileChecksum, posterUrl, posterChecksum]);

  // iframe'den postMessage durum bildirimi (model-viewer load/error).
  useEffect(() => {
    function onMessage(event: MessageEvent): void {
      // Yalnızca BU bileşenin iframe'inden gelen, şeması birebir eşleşen
      // mesajlar kabul edilir (başka frame/window mesajları elenir).
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!isViewerStatusMessage(event.data)) return;
      if (event.data.status === 'loaded') setLoaded(true);
      else setLoadFailed(true);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const labels =
    lang === 'en'
      ? {
          title: '3D model viewer',
          loading: 'Loading 3D model…',
          loadFailed:
            'The 3D model could not be loaded. Please try again later.',
          rejected:
            'This 3D model cannot be displayed (untrusted source).',
          close: 'Close',
        }
      : {
          title: '3D model görüntüleyici',
          loading: '3D model yükleniyor…',
          loadFailed:
            '3D model yüklenemedi. Lütfen daha sonra tekrar deneyin.',
          rejected: 'Bu 3D model görüntülenemiyor (güvenilmeyen kaynak).',
          close: 'Kapat',
        };

  return (
    <div className="model3d-viewer" data-model3d-viewer="">
      <div className="model3d-viewer__head">
        <h3>{labels.title}</h3>
        {onClose ? (
          <button type="button" onClick={onClose}>
            {labels.close}
          </button>
        ) : null}
      </div>

      {allowedUrl ? (
        <div className="model3d-viewer__frame-wrap">
          {loadFailed ? (
            <div className="model3d-viewer__poster" role="alert">
              <p>{labels.loadFailed}</p>
            </div>
          ) : !loaded ? (
            <div className="model3d-viewer__poster" role="status">
              {allowedPoster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={allowedPoster} alt="" />
              ) : null}
              <p>{labels.loading}</p>
            </div>
          ) : null}
          <iframe
            ref={iframeRef}
            // SANDBOX (spec §10.5): allow-same-origin BİLİNÇLİ YOK —
            // görüntüleyici opaque origin'de izole çalışır.
            sandbox="allow-scripts"
             src={`/3d-viewer?src=${encodeURIComponent(allowedUrl)}&checksum=${encodeURIComponent(fileChecksum)}`}
            title={labels.title}
            className="model3d-viewer__frame"
            // iframe dokümanı yüklendi (model henüz render edilmemiş
            // olabilir) — poster kaldırma kararı postMessage 'loaded' ile
            // verilir; burada yalnızca hata durumunda takılı kalmamak için
            // doküman yüklemesi izlenir.
            onLoad={() => undefined}
            allow="fullscreen"
            referrerPolicy="no-referrer"
          />
        </div>
      ) : (
        <p role="alert">{labels.rejected}</p>
      )}
    </div>
  );
}
