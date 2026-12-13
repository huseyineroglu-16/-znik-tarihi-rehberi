'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AdminRole } from '@prisma/client';
import { ADMIN_API, withPagination } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import {
  canEditSiteMetadata,
  canEditSiteTranslations,
  canPublishSites,
  canDeleteSites,
} from '@/lib/admin-ui/permissions';
import { extractList, toAdminSiteRow, type AdminSiteRow } from '@/lib/admin-ui/types';
import type { AdminCityOption } from '@/lib/admin-ui/server-data';
import { coordinateWarning, slugWarning } from '@/lib/admin-ui/form-validation';
import { ConfirmButton, FormError, FormSuccess } from './ConfirmButton';
import { PublishedBadge, StatusBadge } from './StatusBadge';
import { SiteCategorySelect } from './SiteCategorySelect';
import { EMPTY_TRANSLATIONS, TranslationsInput, type TranslationsValue } from './TranslationsInput';
import styles from './admin.module.css';

/**
 * Eser yönetimi ekranı (spec §5.4 "Eser Yönetimi", §8.4 sites CRUD).
 *
 * ⚠ GÜVENLİK NOTU: Rol bazlı buton görünürlüğü YALNIZCA UX'tir — her
 * mutasyon isteği sunucuda kanonik requireRole + cityAccess + CSRF ile
 * AYRICA doğrulanır (spec §5.2/§6.3). Editor publish butonu görmez
 * (§5.2 separation of duties); Translator yalnızca çeviri alanlarını
 * düzenler (§21.2). Çeviri alanları client'ta sanitize EDİLMEZ — form
 * yalnızca gönderir; sunucu kanonik doğrulama/sanitizasyon uygular.
 *
 * Gönderi biçimi varsayımı: sites CRUD JSON gövde (multipart yalnızca
 * upload endpoint'lerinde); translation alanları { tr, en } objesi.
 * Sözleşme oturunca yalnızca bu bileşendeki payload inşası güncellenir.
 */

interface SiteFormState {
  cityId: string;
  slug: string;
  name: TranslationsValue;
  category: string;
  periods: string;
  shortDescription: TranslationsValue;
  longDescription: TranslationsValue;
  lat: string;
  lng: string;
  address: string;
  visitDurationMin: string;
  metaTitle: string;
  metaDescription: string;
  featured: boolean;
}

const EMPTY_FORM: SiteFormState = {
  cityId: '',
  slug: '',
  name: EMPTY_TRANSLATIONS,
  category: '',
  periods: '',
  shortDescription: EMPTY_TRANSLATIONS,
  longDescription: EMPTY_TRANSLATIONS,
  lat: '',
  lng: '',
  address: '',
  visitDurationMin: '',
  metaTitle: '',
  metaDescription: '',
  featured: false,
};

function translationsPayload(value: TranslationsValue): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  if (value.tr.trim().length > 0) out.tr = value.tr;
  if (value.en.trim().length > 0) out.en = value.en;
  return Object.keys(out).length > 0 ? out : undefined;
}

function buildSitePayload(
  form: SiteFormState,
  isEditing: boolean,
  mayEditMetadata: boolean,
): Record<string, unknown> {
  // TRANSLATOR yalnızca çeviri/SEO metin alanlarını gönderebilir (spec §21.2);
  // aksi halde backend rejectTranslatorFieldEscalation 403 döner.
  if (isEditing && !mayEditMetadata) {
    return {
      name: translationsPayload(form.name),
      shortDescription: translationsPayload(form.shortDescription),
      longDescription: translationsPayload(form.longDescription),
      metaTitle: form.metaTitle.trim().length > 0 ? form.metaTitle.trim() : undefined,
      metaDescription:
        form.metaDescription.trim().length > 0 ? form.metaDescription.trim() : undefined,
    };
  }

  const duration = Number(form.visitDurationMin);
  const payload: Record<string, unknown> = {
    slug: form.slug,
    name: translationsPayload(form.name),
    category: form.category,
    periods: form.periods
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0),
    shortDescription: translationsPayload(form.shortDescription),
    longDescription: translationsPayload(form.longDescription),
    lat: Number(form.lat),
    lng: Number(form.lng),
    address: form.address.trim().length > 0 ? form.address.trim() : undefined,
    visitDurationMin: form.visitDurationMin.trim().length > 0 && Number.isFinite(duration)
      ? duration
      : undefined,
    // Admin-managed SEO alanları (meta başlık/açıklama) — public render
    // public-web sahipliğindedir; burada yalnızca içerik girişi vardır.
    metaTitle: form.metaTitle.trim().length > 0 ? form.metaTitle.trim() : undefined,
    metaDescription:
      form.metaDescription.trim().length > 0 ? form.metaDescription.trim() : undefined,
    featured: form.featured,
  };
  // cityId yalnızca YENİ eser oluştururken gönderilir (POST);
  // PATCH'te rejectUnknownFields cityId'yi reddeder.
  if (!isEditing) {
    payload.cityId = form.cityId;
  }
  return payload;
}

export function SitesManager({ role, cities }: { role: AdminRole; cities: AdminCityOption[] }) {
  const mayEditMetadata = canEditSiteMetadata(role);
  const mayEditTranslations = canEditSiteTranslations(role);
  const mayPublish = canPublishSites(role);
  const mayDelete = canDeleteSites(role);

  const [rows, setRows] = useState<AdminSiteRow[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SiteFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSites = useCallback(async () => {
    setListState('loading');
    const result = await adminApiFetch<unknown>(
      `${ADMIN_API.sites}${withPagination({})}`,
    );
    if (result.ok) {
      setRows(
        extractList(result.data)
          .map(toAdminSiteRow)
          .filter((row): row is AdminSiteRow => row !== null),
      );
      setListState('ready');
    } else {
      // Sözleşme henüz hazır değil (paralel backend görevi) → degrade.
      setRows([]);
      setListState('unavailable');
    }
  }, []);

  useEffect(() => {
    void loadSites();
  }, [loadSites]);

  function openCreateForm() {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      cityId: cities[0]?.id ?? '',
    });
    setFormError(null);
    setFormSuccess(null);
    setFormOpen(true);
  }

  async function openEditForm(row: AdminSiteRow) {
    setFormError(null);
    setFormSuccess(null);
    const result = await adminApiFetch<{ site: Record<string, unknown> }>(ADMIN_API.site(row.id));
    if (!result.ok) {
      setFormError(result.error.message);
      return;
    }
    const site = result.data.site;
    setEditingId(row.id);
    setForm({
      cityId: String(site.cityId ?? ''),
      slug: String(site.slug ?? ''),
      name: {
        tr: String((site.name as Record<string, string>)?.tr ?? ''),
        en: String((site.name as Record<string, string>)?.en ?? ''),
      },
      category: String(site.category ?? ''),
      periods: Array.isArray(site.periods) ? site.periods.join(', ') : '',
      shortDescription: {
        tr: String((site.shortDescription as Record<string, string>)?.tr ?? ''),
        en: String((site.shortDescription as Record<string, string>)?.en ?? ''),
      },
      longDescription: {
        tr: String((site.longDescription as Record<string, string>)?.tr ?? ''),
        en: String((site.longDescription as Record<string, string>)?.en ?? ''),
      },
      lat: site.lat != null ? String(site.lat) : '',
      lng: site.lng != null ? String(site.lng) : '',
      address: String(site.address ?? ''),
      visitDurationMin: site.visitDurationMin != null ? String(site.visitDurationMin) : '',
      metaTitle: String(site.metaTitle ?? ''),
      metaDescription: String(site.metaDescription ?? ''),
      featured: site.featured === true,
    });
    setFormOpen(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setBusy(true);
    try {
      const payload = buildSitePayload(form, editingId !== null, mayEditMetadata);
      const result = editingId
        ? await adminApiFetch<unknown>(ADMIN_API.site(editingId), {
            method: 'PATCH',
            body: payload,
          })
        : await adminApiFetch<unknown>(ADMIN_API.sites, { method: 'POST', body: payload });
      if (!result.ok) {
        setFormError(result.error.message);
        return;
      }
      setFormSuccess(editingId ? 'Eser güncellendi.' : 'Eser oluşturuldu (yayın dışı).');
      setFormOpen(false);
      await loadSites();
    } finally {
      setBusy(false);
    }
  }

  const slugIssue = slugWarning(form.slug);
  const coordIssue = coordinateWarning(form.lat, form.lng);
  const uxBlocking =
    slugIssue !== null ||
    coordIssue !== null ||
    form.cityId.length === 0 ||
    form.slug.length === 0 ||
    form.category.trim().length === 0 ||
    form.name.tr.trim().length === 0;

  const cityLabel = (cityId: string | null): string =>
    cities.find((city) => city.id === cityId)?.slug ?? (cityId ? cityId.slice(0, 8) : '—');

  return (
    <section aria-labelledby="sites-title">
      <h1 className={styles.pageTitle} id="sites-title">
        Eserler
      </h1>
      <p className={styles.pageDesc}>
        Şehir bazlı eser yönetimi (spec §5.4). Yayın dışı eserler public API&apos;de görünmez.
      </p>

      {listState === 'unavailable' ? (
        <div className={`${styles.notice} ${styles.noticeInfo}`}>
          Eser listesi API&apos;sine şu anda ulaşılamıyor (sözleşme hazırlanıyor). Yeni kayıt
          oluşturma yine denenebilir.
        </div>
      ) : null}

      <div className={styles.actions}>
        {mayEditMetadata ? (
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={openCreateForm}>
            Yeni Eser
          </button>
        ) : null}
        <button type="button" className={styles.btn} onClick={() => void loadSites()}>
          Yenile
        </button>
      </div>

      {formOpen ? (
        <form className={styles.form} onSubmit={handleSubmit}>
          <h2 className={styles.formTitle}>
            {editingId ? 'Eseri Düzenle' : 'Yeni Eser'}
          </h2>

          {!mayEditMetadata ? (
            <div className={`${styles.notice} ${styles.noticeWarn}`}>
              Çevirmen rolü: yalnızca çeviri alanlarını (TR/EN) düzenleyebilirsiniz.
            </div>
          ) : null}

          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="site-city">Şehir *</label>
              <select
                id="site-city"
                value={form.cityId}
                onChange={(e) => setForm({ ...form, cityId: e.target.value })}
                disabled={!mayEditMetadata || editingId !== null}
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
            <div className={styles.fieldRow}>
              <label htmlFor="site-slug">Slug *</label>
              <input
                id="site-slug"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                disabled={!mayEditMetadata}
                required
              />
              {slugIssue ? <p className={styles.warning}>{slugIssue}</p> : null}
            </div>
          </div>

          <TranslationsInput
            idPrefix="site-name"
            label="Eser Adı"
            value={form.name}
            onChange={(name) => setForm({ ...form, name })}
            required
            disabled={!mayEditTranslations}
          />

          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="site-category">Kategori *</label>
              <SiteCategorySelect
                cityId={form.cityId}
                value={form.category}
                onChange={(category) => setForm({ ...form, category })}
                disabled={!mayEditMetadata}
                required
              />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="site-periods">Dönemler (virgülle)</label>
              <input
                id="site-periods"
                value={form.periods}
                onChange={(e) => setForm({ ...form, periods: e.target.value })}
                disabled={!mayEditMetadata}
              />
            </div>
          </div>

          <TranslationsInput
            idPrefix="site-short"
            label="Kısa Açıklama"
            value={form.shortDescription}
            onChange={(shortDescription) => setForm({ ...form, shortDescription })}
            disabled={!mayEditTranslations}
          />
          <TranslationsInput
            idPrefix="site-long"
            label="Uzun Açıklama"
            value={form.longDescription}
            onChange={(longDescription) => setForm({ ...form, longDescription })}
            rows={5}
            disabled={!mayEditTranslations}
          />

          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="site-lat">Enlem (lat) *</label>
              <input
                id="site-lat"
                value={form.lat}
                onChange={(e) => setForm({ ...form, lat: e.target.value })}
                disabled={!mayEditMetadata}
                inputMode="decimal"
                required
              />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="site-lng">Boylam (lng) *</label>
              <input
                id="site-lng"
                value={form.lng}
                onChange={(e) => setForm({ ...form, lng: e.target.value })}
                disabled={!mayEditMetadata}
                inputMode="decimal"
                required
              />
            </div>
          </div>
          {coordIssue ? <p className={styles.warning}>{coordIssue}</p> : null}

          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="site-address">Adres</label>
              <input
                id="site-address"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                disabled={!mayEditMetadata}
              />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="site-duration">Gezinti Süresi (dk)</label>
              <input
                id="site-duration"
                value={form.visitDurationMin}
                onChange={(e) => setForm({ ...form, visitDurationMin: e.target.value })}
                disabled={!mayEditMetadata}
                inputMode="numeric"
              />
            </div>
          </div>

          <div className={styles.fieldRow}>
            <label htmlFor="site-meta-title">SEO Başlığı (metaTitle)</label>
            <input
              id="site-meta-title"
              value={form.metaTitle}
              onChange={(e) => setForm({ ...form, metaTitle: e.target.value })}
              disabled={!mayEditMetadata}
              maxLength={200}
            />
            <p className={styles.hint}>Public meta render public-web sahipliğindedir.</p>
          </div>
          <div className={styles.fieldRow}>
            <label htmlFor="site-meta-desc">SEO Açıklaması (metaDescription)</label>
            <textarea
              id="site-meta-desc"
              rows={2}
              value={form.metaDescription}
              onChange={(e) => setForm({ ...form, metaDescription: e.target.value })}
              disabled={!mayEditMetadata}
              maxLength={320}
            />
          </div>

          <div className={styles.fieldRow}>
            <label>
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                disabled={!mayEditMetadata}
              />{' '}
              Öne çıkan eser
            </label>
          </div>

          <FormError>{formError}</FormError>
          <FormSuccess>{formSuccess}</FormSuccess>

          <div className={styles.actions}>
            <button
              type="submit"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={busy || uxBlocking}
            >
              {busy ? 'Kaydediliyor…' : 'Kaydet'}
            </button>
            <button type="button" className={styles.btn} onClick={() => setFormOpen(false)}>
              İptal
            </button>
          </div>
        </form>
      ) : null}

      <table className={styles.table}>
        <thead>
          <tr>
            <th>Ad</th>
            <th>Slug</th>
            <th>Şehir</th>
            <th>Kategori</th>
            <th>Yayın</th>
            <th>Moderasyon</th>
            <th>İşlemler</th>
          </tr>
        </thead>
        <tbody>
          {listState === 'loading' ? (
            <tr>
              <td colSpan={7} className={styles.muted}>
                Yükleniyor…
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={7} className={styles.muted}>
                Kayıt yok.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.slug}</td>
                <td>{cityLabel(row.cityId)}</td>
                <td>{row.category || '—'}</td>
                <td>
                  <PublishedBadge published={row.published} />
                </td>
                <td>
                  <StatusBadge value={row.moderationStatus} />
                </td>
                <td>
                  <span className={styles.actions}>
                    {mayEditMetadata || mayEditTranslations ? (
                      <button type="button" className={styles.btn} onClick={() => void openEditForm(row)}>
                        Düzenle
                      </button>
                    ) : null}
                    {mayPublish ? (
                      <ConfirmButton
                        label={row.published ? 'Yayından Kaldır' : 'Yayınla'}
                        danger={row.published}
                        confirmMessage={
                          row.published
                            ? 'Bu eser yayından kaldırılsın mı?'
                            : 'Bu eser yayınlanacak. Devam edilsin mi?'
                        }
                        action={() =>
                          adminApiFetch(ADMIN_API.site(row.id), {
                            method: 'PATCH',
                            body: { published: !row.published },
                          })
                        }
                        onDone={() => void loadSites()}
                      />
                    ) : null}
                    {mayDelete ? (
                      <ConfirmButton
                        label="Sil"
                        danger
                        confirmMessage="Bu eser silinsin mi? (soft-delete, geri alınabilir)"
                        action={() => adminApiFetch(ADMIN_API.site(row.id), { method: 'DELETE' })}
                        onDone={() => void loadSites()}
                      />
                    ) : null}
                  </span>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}
