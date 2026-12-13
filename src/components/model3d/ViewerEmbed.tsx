'use client';

import { useEffect, useRef, useState } from 'react';
import { isValidSha256Checksum, matchesSha256Checksum } from '@/lib/upload/checksum';

/**
 * ViewerEmbed — /3d-viewer sayfasının istemci gömmesi (spec §10.5).
 *
 * @google/model-viewer DINAMİK import edilir (paket yalnız bu sayfanın
 * chunk'ına girer; ana bundle'a sızmaz). model-viewer:
 *  - GLB içindeki script'leri/external URI'leri ÇALIŞTIRMAZ,
 *  - dokular yalnız güvenli image türleri,
 *  - GLB'yi `redirect: 'error'` ile CDN allowlist origin'inden çeker; sonra
 *    yalnızca bellekteki blob URL'sini model-viewer'a verir (CSP connect-src
 *    ikinci katman). Böylece CDN yönlendirmesi model kaynağını değiştiremez.
 *
 * Bu bileşen ana uygulamadan iframe içinde çağrılır (sandbox="allow-scripts",
 * allow-same-origin YOK) — DOM/çerez/storage erişimi imkânsız.
 *
 * DURUM BİLDİRİMİ: model-viewer `load`/`error` event'leri parent'a
 * postMessage ile bildirilir (Model3DViewer "Model yüklenemedi" durumunu
 * gösterebilsin). Mesaj gizli veri İÇERMEZ (sabit durum dizesi); parent
 * tarafı event.source doğrulaması yapar. targetOrigin '*': iframe opaque
 * origin'dedir ve mesaj içeriği gizli olmadığından daraltma gerektirmez.
 */

/** Parent ↔ viewer durum mesajı protokolü (Model3DViewer ile eşleşmeli). */
export const VIEWER_MESSAGE_TYPE = 'iznik-3d-viewer-status';
export type ViewerStatus = 'loaded' | 'error';

// React JSX'in <model-viewer> özel elementini tanıması (React 19 typing).
declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'model-viewer': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          src?: string;
          poster?: string;
          'camera-controls'?: boolean;
          'touch-action'?: string;
          'auto-rotate'?: boolean;
          'environment-image'?: string;
          'shadow-intensity'?: string;
          ar?: boolean;
          loading?: string;
          reveal?: string;
        },
        HTMLElement
      >;
    }
  }
}

function postStatus(status: ViewerStatus): void {
  if (typeof window !== 'undefined' && window.parent !== window) {
    window.parent.postMessage({ type: VIEWER_MESSAGE_TYPE, status }, '*');
  }
}

const MAX_MODEL_BYTES = 100 * 1024 * 1024;

async function readResponseWithLimit(response: Response): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_MODEL_BYTES) {
    throw new Error('model too large');
  }

  if (!response.body) {
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.byteLength > MAX_MODEL_BYTES) throw new Error('model too large');
    return data;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MODEL_BYTES) throw new Error('model too large');
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

export function ViewerEmbed({
  glbUrl,
  fileChecksum,
}: {
  glbUrl: string;
  fileChecksum: string;
}) {
  const viewerRef = useRef<HTMLElement | null>(null);
  const [modelUrl, setModelUrl] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();
    const element = viewerRef.current;
    const handleLoad = () => {
      if (!disposed) postStatus('loaded');
    };
    const handleError = () => {
      if (!disposed) postStatus('error');
    };
    if (element) {
      element.addEventListener('load', handleLoad);
      element.addEventListener('error', handleError);
    }
    setModelUrl(null);

    void (async () => {
      // Redirect izlenmez; başlangıç URL'si server-side allowlist'ten geçmiş
      // olsa bile hedef URL'nin dış kaynağa değişmesi engellenir.
      if (!isValidSha256Checksum(fileChecksum)) throw new Error('invalid checksum');
      const response = await fetch(glbUrl, {
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('model fetch failed');
      const data = await readResponseWithLimit(response);
      // Copy into a concrete ArrayBuffer: DOM typings reject generic
      // ArrayBufferLike views and this also makes the digest input immutable.
      const stableBuffer = new ArrayBuffer(data.byteLength);
      new Uint8Array(stableBuffer).set(data);
      if (!(await matchesSha256Checksum(stableBuffer, fileChecksum))) {
        throw new Error('model checksum mismatch');
      }
      const blob = new Blob([stableBuffer], { type: 'model/gltf-binary' });
      if (disposed) return;

      // Dinamik import: model-viewer element'i src verilmeden önce tanımlanır;
      // load/error dinleyicileri yukarıda zaten bağlı olduğundan yarış (race) oluşmaz.
      await import('@google/model-viewer');
      if (disposed) return;
      objectUrl = URL.createObjectURL(blob);
      setModelUrl(objectUrl);
    })().catch(() => {
      if (!disposed) postStatus('error');
    });

    return () => {
      disposed = true;
      controller.abort();
      if (element) {
        element.removeEventListener('load', handleLoad);
        element.removeEventListener('error', handleError);
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [glbUrl, fileChecksum]);

  return (
    <model-viewer
      ref={viewerRef as React.Ref<HTMLElement>}
      src={modelUrl ?? undefined}
      camera-controls
      touch-action="pan-y"
      auto-rotate
      shadow-intensity="1"
      loading="eager"
      reveal="auto"
      // environment-image verilmez: dış HDRI kaynağı YOK (CSP/allowlist).
      // Görünüm globals.css'teki .viewer-embed class'ında (inline style
      // YASAK — CSP style-src 'self').
      className="viewer-embed"
      aria-label="3D model"
    />
  );
}
