import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { applyPublicAssetCorsHeaders } from '@/lib/api-security/cors';
import { ApiError } from '@/lib/api-security/safeError';
import { contentTypeForStorageKey } from '@/lib/upload/media';
import {
  getUploadStorage,
  isValidStorageKey,
  safeContentDisposition,
} from '@/lib/upload/storage';
import { hasPublishedPublicMediaKey } from '@/lib/upload/public-media';

/**
 * GET /media/public/[...key] — yerel PUBLIC storage alanından medya sunumu
 * (spec §10.1/§10.4; CDN env'siz yerel geliştirme için same-origin fallback).
 *
 * Güvenlik sözleşmesi:
 *  - YALNIZCA public alan servis edilir; karantina alanı bu yoldan ASLA
 *    erişilemez (storage.readPublic yalnız publicDir'e erişir).
 *  - Anahtar kanonik isValidStorageKey ile ZORUNLU doğrulanır — path
 *    traversal (`..`, kaçış) biçimsel olarak imkânsızdır; geçersiz anahtar
 *    404 döner (varlık numarasyonu sızdırılmaz).
 *  - Content-Type uzantı whitelist'inden (contentTypeForStorageKey) türetilir;
 *    beyan edilen/kullanıcı kontrollü değer KULLANILMAZ. Bilinmeyen uzantı
 *    zaten anahtar doğrulamasından geçemez (savunma derinliği: 404).
 *  - X-Content-Type-Options: nosniff (MIME sniffing ile çalıştırma önlenir);
 *    Content-Disposition tür-bazlı SABİT değer (safeContentDisposition —
 *    kullanıcı dosya adından türetilmez).
 *  - Cache: public, immutable — anahtarlar UUID'lidir, içerik değişmez.
 *  - CORS: credential-free public asset wildcard (applyPublicAssetCorsHeaders,
 *    spec §8.5/§10.5/§18.4) — sandboxed 3D viewer (opaque Origin: null)
 *    GLB'yi fetch edebilir; Access-Control-Allow-Credentials ASLA yazılmaz.
 *    OPTIONS preflight'i withApiHandler'ın kanonik yolundan gelir.
 *  - Yayınlanmamış içerik public alana HİÇ kopyalanmadığından (publish-gate
 *    promote'u) buradan yalnızca yayınlanmış içerik servis edilir.
 */

const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

export const GET = withApiHandler<{ key: string[] }>(
  {
    rateLimit: 'publicRead',
    methods: ['GET'],
  },
  async ({ params }) => {
    const key = (params.key ?? []).join('/');
    // Zorunlu anahtar doğrulaması — path traversal reddi (404: varlık
    // numarasyonu ve dizin yapısı sızdırılmaz).
    if (!isValidStorageKey(key)) {
      throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
    }

    const contentType = contentTypeForStorageKey(key);
    if (!contentType) {
      // isValidStorageKey uzantıyı whitelist'ler; buraya ulaşmak savunma
      // derinliği dışıdır — yine de fail-closed.
      throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
    }

    // Storage existence alone is insufficient: stale CDN/local objects must
    // not remain readable after unpublish or moderation/scan changes.
    if (!(await hasPublishedPublicMediaKey(key))) {
      throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
    }

    const data = await getUploadStorage().readPublic(key);
    if (!data) {
      throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
    }

    // Buffer.from kopyası BodyInit uyumluluğu için (Uint8Array view güvenli).
    // CORS (§8.5/§10.5): credential-free wildcard — sandboxed viewer'ın
    // opaque Origin: null isteği okunabilir; ACAC yazılmaz.
    return applyPublicAssetCorsHeaders(
      new NextResponse(new Uint8Array(data), {
        status: 200,
        headers: {
          'content-type': contentType,
          'content-length': String(data.length),
          'x-content-type-options': 'nosniff',
          'content-disposition': safeContentDisposition(contentType),
          'cache-control': IMMUTABLE_CACHE,
        },
      }),
    );
  },
);
