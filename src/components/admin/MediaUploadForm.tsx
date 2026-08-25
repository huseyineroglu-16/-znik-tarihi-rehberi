'use client';

import { useState } from 'react';
import type { AdminRole } from '@prisma/client';
import { ADMIN_API } from '@/lib/admin-ui/endpoints';
import { adminApiUpload, type AdminApiResult } from '@/lib/admin-ui/api-client';
import { canUploadMedia } from '@/lib/admin-ui/permissions';
import { urlWarning } from '@/lib/admin-ui/form-validation';
import {
  AUDIO_TYPE_LABELS,
  AUDIO_TYPE_OPTIONS,
  buildAudioFormData,
  buildMapModelFormData,
  buildSiteModelFormData,
  type AudioTypeOption,
} from '@/lib/admin-ui/upload-forms';
import type { AdminCityOption, AdminSiteOption } from '@/lib/admin-ui/server-data';
import { FormError, FormSuccess } from './ConfirmButton';
import { EMPTY_TRANSLATIONS, TranslationsInput, type TranslationsValue } from './TranslationsInput';
import styles from './admin.module.css';

/**
 * Medya upload formları — multipart; alan adları backend sözleşmesiyle
 * birebir (src/lib/admin-ui/upload-forms.ts — kabul kriteri 5).
 *
 * ⚠ GÜVENLİK NOTU: Upload güvenliği TAMAMEN sunucudadır (kanonik upload
 * pipeline: uzantı + MIME + magic bytes + boyut + tür kontrolleri +
 * malware scan + karantina — spec §10). Bu form yalnızca dosya seçer ve
 * gönderir; client tarafında dosya içeriği DENETLENMEZ, "kabul edilebilir"
 * işaretlenmez. Yüklenen her kayıt PENDING/karantina durumunda oluşur;
 * public yayın yalnızca approve + publish akışıyla olur (§10.4).
 * Süre (durationSec) sunucuda ölçülür — istemci beyanı yoktur.
 */

type UploadVariant = 'map_model' | 'site_model' | 'audio';

interface UploadResult {
  id?: string;
  status?: string;
  malwareScanStatus?: string;
  moderationStatus?: string;
}

export function MediaUploadForm({
  variant,
  role,
  cities,
  sites,
}: {
  variant: UploadVariant;
  role: AdminRole;
  cities: AdminCityOption[];
  sites: AdminSiteOption[];
}) {
  const mayUpload = canUploadMedia(role);

  const [cityId, setCityId] = useState('');
  const [siteId, setSiteId] = useState('');
  const [name, setName] = useState<TranslationsValue>(EMPTY_TRANSLATIONS);
  const [description, setDescription] = useState<TranslationsValue>(EMPTY_TRANSLATIONS);
  const [category, setCategory] = useState('');
  const [period, setPeriod] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [lang, setLang] = useState<'tr' | 'en'>('tr');
  const [audioType, setAudioType] = useState<AudioTypeOption>('audio_guide');
  const [title, setTitle] = useState<TranslationsValue>(EMPTY_TRANSLATIONS);
  const [transcript, setTranscript] = useState<TranslationsValue>(EMPTY_TRANSLATIONS);
  const [isPrimary, setIsPrimary] = useState(false);
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [licenseType, setLicenseType] = useState('');
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [lowModelFile, setLowModelFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sourceUrlIssue = urlWarning(sourceUrl);

  const needsCity = variant === 'map_model' || variant === 'audio';
  const needsPosition = variant === 'map_model';
  const needsCategory = variant === 'map_model';
  const needsAudioMeta = variant === 'audio';

  /**
   * Eksik zorunlu alanların OKUNABİLİR listesi — düğme pasifken kullanıcı
   * neyin eksik olduğunu GÖRÜR (kapanan "Yükle" düğmesinin bilinmezliği
   * ana şikayet konusuydu; yalnızca UX katmanı, sunucu doğrulaması yine
   * bağlayıcıdır).
   */
  const missingFields: string[] = [];
  if (needsCity && cityId.length === 0) missingFields.push('şehir');
  if (variant === 'site_model' && siteId.length === 0) missingFields.push('eser');
  if (variant !== 'audio' && name.tr.trim().length === 0) {
    missingFields.push('model adı (Türkçe)');
  }
  if (needsCategory && category.trim().length === 0) missingFields.push('kategori');
  if (needsPosition && (lat.length === 0 || lng.length === 0)) {
    missingFields.push('konum (enlem/boylam)');
  }
  if (variant !== 'audio') {
    if (modelFile === null) missingFields.push('model dosyası (GLB/GLTF)');
    if (posterFile === null) missingFields.push('poster görseli');
  }
  if (needsAudioMeta) {
    if (audioFile === null) missingFields.push('ses dosyası');
    if (title.tr.trim().length === 0) missingFields.push('başlık (Türkçe)');
  }

  const blocking = !mayUpload || missingFields.length > 0;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    // Düğme pasifken gönderim engellenir; eksik alan listesi kullanıcıya
    // aşağıda ipucu olarak gösterilir (a11y: guard yine de burada durur).
    if (blocking) return;
    setBusy(true);
    try {
      let result: AdminApiResult<UploadResult>;
      if (variant === 'map_model' && modelFile && posterFile) {
        result = await adminApiUpload<UploadResult>(
          ADMIN_API.mapModels,
          buildMapModelFormData({
            cityId,
            ...(siteId ? { siteId } : {}),
            name,
            description,
            category,
            lat: Number(lat),
            lng: Number(lng),
            ...(sourceName ? { sourceName } : {}),
            ...(sourceUrl ? { sourceUrl } : {}),
            ...(licenseType ? { licenseType } : {}),
            model: modelFile,
            poster: posterFile,
            ...(lowModelFile ? { lowModel: lowModelFile } : {}),
          }),
        );
      } else if (variant === 'site_model' && siteId && modelFile && posterFile) {
        result = await adminApiUpload<UploadResult>(
          ADMIN_API.siteModels(siteId),
          buildSiteModelFormData({
            name,
            description,
            ...(period ? { period } : {}),
            ...(sourceName ? { sourceName } : {}),
            ...(sourceUrl ? { sourceUrl } : {}),
            ...(licenseType ? { licenseType } : {}),
            model: modelFile,
            poster: posterFile,
            // Düzeltme: alan adı sözleşmeyle birebir — SiteModelFormInput.lowModel
            // (önceki `{ lowModelFile }` serpimi olmayan anahtara yazıyordu ve
            // dosya sessizce HİÇ gönderilmiyordu).
            ...(lowModelFile ? { lowModel: lowModelFile } : {}),
          }),
        );
      } else if (variant === 'audio' && audioFile) {
        result = await adminApiUpload<UploadResult>(
          ADMIN_API.audios,
          buildAudioFormData({
            cityId,
            ...(siteId ? { siteId } : {}),
            lang,
            type: audioType,
            title,
            transcript,
            isPrimary,
            ...(sourceName ? { sourceName } : {}),
            ...(sourceUrl ? { sourceUrl } : {}),
            ...(licenseType ? { licenseType } : {}),
            audio: audioFile,
          }),
        );
      } else {
        return;
      }

      if (!result.ok) {
        // Sunucu doğrulama detayı (safeError'ın güvenli details.fields şekli)
        // kullanıcıya GÖSTERİLİR — "Geçersiz istek gövdesi" tek başına
        // belirsiz kalıyordu; alan adı + sebep burada eklenir.
        const err = result.error;
        const fieldSuffix =
          err?.fields && err.fields.length > 0
            ? ` — ${err.fields.map((f) => `${f.field}: ${f.reason}`).join('; ')}`
            : '';
        setError(`${err?.message ?? 'Yükleme tamamlanamadı.'}${fieldSuffix}`);
        return;
      }
      const data = result.data as UploadResult | undefined;
      setSuccess(
        `Yükleme alındı — karantina/pending durumunda (moderasyon: ${
          data?.moderationStatus ?? 'PENDING'
        }, tarama: ${data?.malwareScanStatus ?? 'PENDING'}). Yayın için onay akışı gerekir.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const titleText =
    variant === 'map_model'
      ? 'Bağımsız 3D Model Yükle (POST /api/admin/map-models)'
      : variant === 'site_model'
        ? 'Eser Modeli Yükle (POST /api/admin/sites/{id}/models)'
        : 'Ses Kaydı Yükle (POST /api/admin/audios)';

  return (
    <form className={styles.form} onSubmit={handleSubmit} aria-label={titleText}>
      <h2 className={styles.formTitle}>{titleText}</h2>

      {!mayUpload ? (
        <div className={`${styles.notice} ${styles.noticeWarn}`}>
          Bu işlem için upload yetkiniz yok (yalnızca İçerik Yöneticisi / Super Admin).
        </div>
      ) : null}

      <div className={styles.fieldGrid}>
        {needsCity ? (
          <div className={styles.fieldRow}>
            <label htmlFor={`upload-city-${variant}`}>Şehir *</label>
            <select
              id={`upload-city-${variant}`}
              value={cityId}
              onChange={(e) => setCityId(e.target.value)}
              disabled={!mayUpload}
              required
            >
              <option value="">Seçin…</option>
              {cities.map((city) => (
                <option key={city.id} value={city.id}>
                  {city.name} ({city.slug})
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {variant !== 'map_model' ? (
          <div className={styles.fieldRow}>
            <label htmlFor={`upload-site-${variant}`}>
              Eser {variant === 'site_model' ? '*' : '(opsiyonel)'}
            </label>
            <select
              id={`upload-site-${variant}`}
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              disabled={!mayUpload}
              {...(variant === 'site_model' ? { required: true } : {})}
            >
              <option value="">Seçin…</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name} ({site.slug})
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {needsAudioMeta ? (
        <>
          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor={`upload-lang-${variant}`}>Dil *</label>
              <select
                id={`upload-lang-${variant}`}
                value={lang}
                onChange={(e) => setLang(e.target.value === 'en' ? 'en' : 'tr')}
                disabled={!mayUpload}
              >
                <option value="tr">Türkçe (tr)</option>
                <option value="en">English (en)</option>
              </select>
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor={`upload-type-${variant}`}>Tür *</label>
              <select
                id={`upload-type-${variant}`}
                value={audioType}
                onChange={(e) => setAudioType(e.target.value as AudioTypeOption)}
                disabled={!mayUpload}
              >
                {AUDIO_TYPE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {AUDIO_TYPE_LABELS[option]} ({option})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <TranslationsInput
            idPrefix={`upload-title-${variant}`}
            label="Başlık"
            value={title}
            onChange={setTitle}
            required
            disabled={!mayUpload}
          />
          <TranslationsInput
            idPrefix={`upload-transcript-${variant}`}
            label="Transkript"
            value={transcript}
            onChange={setTranscript}
            rows={4}
            disabled={!mayUpload}
            hint="Transkript sunucuda sanitize edilir (düz metin)."
          />
          <div className={styles.fieldRow}>
            <label>
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(e) => setIsPrimary(e.target.checked)}
                disabled={!mayUpload}
              />{' '}
              Birincil kayıt
            </label>
          </div>
        </>
      ) : (
        <>
          <TranslationsInput
            idPrefix={`upload-name-${variant}`}
            label="Model Adı"
            value={name}
            onChange={setName}
            required
            disabled={!mayUpload}
          />
          <TranslationsInput
            idPrefix={`upload-desc-${variant}`}
            label="Açıklama"
            value={description}
            onChange={setDescription}
            disabled={!mayUpload}
          />
        </>
      )}

      {needsCategory ? (
        <div className={styles.fieldRow}>
          <label htmlFor={`upload-category-${variant}`}>Kategori *</label>
          <input
            id={`upload-category-${variant}`}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={!mayUpload}
            maxLength={100}
            required
          />
          <p className={styles.hint}>Serbest metin (en fazla 100 karakter).</p>
        </div>
      ) : null}

      {variant === 'site_model' ? (
        <div className={styles.fieldRow}>
          <label htmlFor={`upload-period-${variant}`}>Dönem</label>
          <input
            id={`upload-period-${variant}`}
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            disabled={!mayUpload}
            maxLength={64}
          />
        </div>
      ) : null}

      {needsPosition ? (
        <div className={styles.fieldGrid}>
          <div className={styles.fieldRow}>
            <label htmlFor={`upload-lat-${variant}`}>Enlem *</label>
            <input
              id={`upload-lat-${variant}`}
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              disabled={!mayUpload}
              inputMode="decimal"
              placeholder="örn. 40.4286"
              required
            />
          </div>
          <div className={styles.fieldRow}>
            <label htmlFor={`upload-lng-${variant}`}>Boylam *</label>
            <input
              id={`upload-lng-${variant}`}
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              disabled={!mayUpload}
              inputMode="decimal"
              placeholder="örn. 29.7211"
              required
            />
          </div>
        </div>
      ) : null}

      <div className={styles.fieldRow}>
        <label htmlFor={`upload-file-${variant}`}>
          {variant === 'audio' ? 'Ses Dosyası (MP3/AAC/WAV/M4A) *' : 'Model Dosyası (GLB/GLTF) *'}
        </label>
        <input
          id={`upload-file-${variant}`}
          type="file"
          accept={variant === 'audio' ? '.mp3,.aac,.wav,.m4a' : '.glb,.gltf'}
          onChange={(e) => {
            if (variant === 'audio') {
              setAudioFile(e.target.files?.[0] ?? null);
            } else {
              setModelFile(e.target.files?.[0] ?? null);
            }
          }}
          disabled={!mayUpload}
          required
        />
        <p className={styles.hint}>
          Tür/boyut/magic-bytes/malware kontrolleri sunucuda yapılır; dosya karantinaya alınır.
        </p>
      </div>

      {variant !== 'audio' ? (
        <div className={styles.fieldGrid}>
          <div className={styles.fieldRow}>
            <label htmlFor={`upload-poster-${variant}`}>Poster Görseli * </label>
            <input
              id={`upload-poster-${variant}`}
              type="file"
              accept="image/*"
              onChange={(e) => setPosterFile(e.target.files?.[0] ?? null)}
              disabled={!mayUpload}
              required
            />
          </div>
          <div className={styles.fieldRow}>
            <label htmlFor={`upload-low-${variant}`}>Düşük Detay Modeli (opsiyonel)</label>
            <input
              id={`upload-low-${variant}`}
              type="file"
              accept=".glb,.gltf"
              onChange={(e) => setLowModelFile(e.target.files?.[0] ?? null)}
              disabled={!mayUpload}
            />
          </div>
        </div>
      ) : null}

      <div className={styles.fieldGrid}>
        <div className={styles.fieldRow}>
          <label htmlFor={`upload-source-${variant}`}>Kaynak Adı</label>
          <input
            id={`upload-source-${variant}`}
            value={sourceName}
            onChange={(e) => setSourceName(e.target.value)}
            disabled={!mayUpload}
            maxLength={200}
          />
        </div>
        <div className={styles.fieldRow}>
          <label htmlFor={`upload-source-url-${variant}`}>Kaynak URL</label>
          <input
            id={`upload-source-url-${variant}`}
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            disabled={!mayUpload}
            inputMode="url"
          />
          {sourceUrlIssue ? <p className={styles.warning}>{sourceUrlIssue}</p> : null}
        </div>
      </div>
      <div className={styles.fieldRow}>
        <label htmlFor={`upload-license-${variant}`}>Lisans</label>
        <input
          id={`upload-license-${variant}`}
          value={licenseType}
          onChange={(e) => setLicenseType(e.target.value)}
          disabled={!mayUpload}
          maxLength={100}
        />
      </div>

      <FormError>{error}</FormError>
      <FormSuccess>{success}</FormSuccess>

      <div className={styles.actions}>
        {mayUpload && missingFields.length > 0 ? (
          <p className={styles.hint} role="status">
            Eksik zorunlu alan: {missingFields.join(', ')}
          </p>
        ) : null}
        <button
          type="submit"
          className={`${styles.btn} ${styles.btnPrimary}`}
          disabled={busy || blocking}
        >
          {busy ? 'Yükleniyor…' : 'Yükle'}
        </button>
      </div>
    </form>
  );
}
