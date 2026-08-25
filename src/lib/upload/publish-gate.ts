/**
 * Publish gate — TEK kanonik yayın kapısı (spec §10.4 "Scan negatif olmadan
 * dosya public publish edilmez", §7.5 "Malware scan negatif olmadan publish
 * edilmez", §5.4 "Ses dosyaları public yayından önce admin onayından geçer").
 *
 * Sahiplik: upload-media-security uygulaması (backend-api).
 *
 * KURAL: `published = true` yapan HER yol (media publish endpoint'i, Faz 8
 * içerik CRUD'su, gelecekteki toplu işlemler) bu kontrolü ÇAĞIRMAK ZORUNDADIR.
 * malwareScanStatus === 'CLEAN' VE moderationStatus === 'APPROVED' olmadan
 * yayın YOKTUR (kod seviyesinde zorunlu — testlerle sabitlenir).
 */

export interface PublishGateRecord {
  malwareScanStatus: string;
  moderationStatus: string;
}

export type PublishGateResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'SCAN_NOT_CLEAN' | 'NOT_APPROVED';
      /** Güvenli, kullanıcıya dönük açıklama (iç detay YOK). */
      message: string;
    };

/**
 * Kaydın yayınlanabilirliğini denetler. Saf fonksiyondur (DB'ye dokunmaz);
 * çağıran yol sonucu 409 PUBLISH_BLOCKED hatasına çevirir.
 */
export function assertPublishable(record: PublishGateRecord): PublishGateResult {
  if (record.malwareScanStatus !== 'CLEAN') {
    return {
      ok: false,
      reason: 'SCAN_NOT_CLEAN',
      message:
        'Dosya güvenlik taraması temiz değil; içerik karantinada kalır ve yayınlanamaz.',
    };
  }
  if (record.moderationStatus !== 'APPROVED') {
    return {
      ok: false,
      reason: 'NOT_APPROVED',
      message: 'İçerik henüz onaylanmamış; yayın için moderasyon onayı gereklidir.',
    };
  }
  return { ok: true };
}

/** Boolean kısayol — koşullu akışlar için. */
export function isPublishable(record: PublishGateRecord): boolean {
  return assertPublishable(record).ok;
}
