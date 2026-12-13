'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AdminRole } from '@prisma/client';
import { ADMIN_API, withPagination } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import { canManagePlaces, canManageSponsorships } from '@/lib/admin-ui/permissions';
import {
  sponsorshipBoundsWarning,
  sponsorshipDateWarning,
  urlWarning,
} from '@/lib/admin-ui/form-validation';
import {
  extractList,
  toAdminPlaceRow,
  toAdminSponsorshipRow,
  type AdminPlaceRow,
  type AdminSponsorshipRow,
} from '@/lib/admin-ui/types';
import type { AdminCityOption } from '@/lib/admin-ui/server-data';
import { ConfirmButton, FormError, FormSuccess } from './ConfirmButton';
import { PublishedBadge } from './StatusBadge';
import { EMPTY_TRANSLATIONS, TranslationsInput, type TranslationsValue } from './TranslationsInput';
import styles from './admin.module.css';

/**
 * Mekanlar & Sponsorluklar ekranı (spec §5.4, §8.4 places/sponsorships).
 *
 * ⚠ GÜVENLİK NOTU: Sponsor Manager için tarihi eser bağlantıları menüde
 * GİZLENMİŞTİR (navigation.ts) ve bu ekran onun tek içerik yüzeyidir;
 * ancak UI gizleme yetkilendirme DEĞİLDİR — sunucu her istekte
 * requireRole ile rol + şehir erişimini BAĞLAYICI şekilde denetler.
 * Sponsorluk kuralları (§5.4): tarih aralığı, radius 1–5000 m, priority
 * 0–10, label boş olamaz — UX uyarıları bunların yansımasıdır; sunucu
 * kendi doğrulamasını yapar. Sponsorluk değişiklikleri audit log'a yazılır
 * (sunucu tarafı).
 */

interface PlaceFormState {
  cityId: string;
  slug: string;
  name: TranslationsValue;
  category: string;
  description: TranslationsValue;
  lat: string;
  lng: string;
  address: string;
  phone: string;
  website: string;
}

const EMPTY_PLACE: PlaceFormState = {
  cityId: '',
  slug: '',
  name: EMPTY_TRANSLATIONS,
  category: '',
  description: EMPTY_TRANSLATIONS,
  lat: '',
  lng: '',
  address: '',
  phone: '',
  website: '',
};

interface SponsorshipFormState {
  placeId: string;
  label: TranslationsValue;
  startDate: string;
  endDate: string;
  priority: string;
  radiusMeters: string;
  active: boolean;
}

const EMPTY_SPONSORSHIP: SponsorshipFormState = {
  placeId: '',
  label: EMPTY_TRANSLATIONS,
  startDate: '',
  endDate: '',
  priority: '0',
  radiusMeters: '800',
  active: true,
};

export function PlacesManager({ role, cities }: { role: AdminRole; cities: AdminCityOption[] }) {
  const mayManagePlaces = canManagePlaces(role);
  const mayManageSponsorships = canManageSponsorships(role);

  const [places, setPlaces] = useState<AdminPlaceRow[]>([]);
  const [placesState, setPlacesState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [sponsorships, setSponsorships] = useState<AdminSponsorshipRow[]>([]);
  const [sponsorshipsState, setSponsorshipsState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [sponsorshipPlace, setSponsorshipPlace] = useState<AdminPlaceRow | null>(null);

  const [placeFormOpen, setPlaceFormOpen] = useState(false);
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [placeForm, setPlaceForm] = useState<PlaceFormState>(EMPTY_PLACE);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [placeSuccess, setPlaceSuccess] = useState<string | null>(null);
  const [placeBusy, setPlaceBusy] = useState(false);

  const [sponsorFormOpen, setSponsorFormOpen] = useState(false);
  const [editingSponsorshipId, setEditingSponsorshipId] = useState<string | null>(null);
  const [sponsorForm, setSponsorForm] = useState<SponsorshipFormState>(EMPTY_SPONSORSHIP);
  const [sponsorError, setSponsorError] = useState<string | null>(null);
  const [sponsorSuccess, setSponsorSuccess] = useState<string | null>(null);
  const [sponsorBusy, setSponsorBusy] = useState(false);

  const loadPlaces = useCallback(async () => {
    setPlacesState('loading');
    const result = await adminApiFetch<unknown>(`${ADMIN_API.places}${withPagination({})}`);
    if (result.ok) {
      setPlaces(
        extractList(result.data)
          .map(toAdminPlaceRow)
          .filter((row): row is AdminPlaceRow => row !== null),
      );
      setPlacesState('ready');
    } else {
      setPlaces([]);
      setPlacesState('unavailable');
    }
  }, []);

  const loadSponsorships = useCallback(async (place: AdminPlaceRow) => {
    setSponsorshipsState('loading');
    const result = await adminApiFetch<unknown>(
      `${ADMIN_API.placeSponsorships(place.id)}${withPagination({})}`,
    );
    if (result.ok) {
      setSponsorships(
        extractList(result.data)
          .map(toAdminSponsorshipRow)
          .filter((row): row is AdminSponsorshipRow => row !== null),
      );
      setSponsorshipsState('ready');
    } else {
      setSponsorships([]);
      setSponsorshipsState('unavailable');
    }
  }, []);

  useEffect(() => {
    void loadPlaces();
  }, [loadPlaces]);

  function openPlaceCreate() {
    setEditingPlaceId(null);
    setPlaceForm({ ...EMPTY_PLACE, cityId: cities[0]?.id ?? '' });
    setPlaceError(null);
    setPlaceSuccess(null);
    setPlaceFormOpen(true);
  }

  async function openPlaceEdit(row: AdminPlaceRow) {
    setEditingPlaceId(row.id);
    setPlaceError(null);
    setPlaceSuccess(null);
    const baseForm: PlaceFormState = {
      ...EMPTY_PLACE,
      slug: row.slug,
      category: row.category,
      cityId: row.cityId ?? '',
    };
    setPlaceForm(baseForm);
    setPlaceFormOpen(true);

    const detail = await adminApiFetch<{ place?: Record<string, unknown> }>(
      ADMIN_API.place(row.id),
    );
    if (!detail.ok || !detail.data?.place) return;
    const p = detail.data.place;
    const trEn = (val: unknown) => {
      const obj = val && typeof val === 'object' ? (val as Record<string, unknown>) : {};
      return {
        tr: typeof obj.tr === 'string' ? obj.tr : '',
        en: typeof obj.en === 'string' ? obj.en : '',
      };
    };
    setPlaceForm({
      cityId: typeof p.cityId === 'string' ? p.cityId : row.cityId ?? '',
      slug: typeof p.slug === 'string' ? p.slug : row.slug,
      name: trEn(p.name),
      category: typeof p.category === 'string' ? p.category : row.category,
      description: trEn(p.description),
      lat: p.lat != null ? String(p.lat) : '',
      lng: p.lng != null ? String(p.lng) : '',
      address: typeof p.address === 'string' ? p.address : '',
      phone: typeof p.phone === 'string' ? p.phone : '',
      website: typeof p.website === 'string' ? p.website : '',
    });
  }

  async function handlePlaceSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPlaceError(null);
    setPlaceSuccess(null);
    setPlaceBusy(true);
    try {
      const namePayload: Record<string, string> = {};
      if (placeForm.name.tr.trim()) namePayload.tr = placeForm.name.tr;
      if (placeForm.name.en.trim()) namePayload.en = placeForm.name.en;

      const descPayload: Record<string, string> = {};
      if (placeForm.description.tr.trim()) descPayload.tr = placeForm.description.tr;
      if (placeForm.description.en.trim()) descPayload.en = placeForm.description.en;

      const payload: Record<string, unknown> = {
        ...(!editingPlaceId ? { cityId: placeForm.cityId } : {}),
        slug: placeForm.slug,
        name: namePayload,
        category: placeForm.category,
        description: Object.keys(descPayload).length > 0 ? descPayload : undefined,
        lat: Number(placeForm.lat),
        lng: Number(placeForm.lng),
        address: placeForm.address.trim() || undefined,
        phone: placeForm.phone.trim() || undefined,
        website: placeForm.website.trim() || undefined,
      };
      const result = editingPlaceId
        ? await adminApiFetch(ADMIN_API.place(editingPlaceId), {
            method: 'PATCH',
            body: payload,
          })
        : await adminApiFetch(ADMIN_API.places, { method: 'POST', body: payload });
      if (!result.ok) {
        setPlaceError(result.error.message);
        return;
      }
      setPlaceSuccess(editingPlaceId ? 'Mekan güncellendi.' : 'Mekan oluşturuldu.');
      setPlaceFormOpen(false);
      await loadPlaces();
    } finally {
      setPlaceBusy(false);
    }
  }

  function openSponsorshipCreate(place: AdminPlaceRow) {
    setSponsorshipPlace(place);
    setEditingSponsorshipId(null);
    setSponsorForm({ ...EMPTY_SPONSORSHIP, placeId: place.id });
    setSponsorError(null);
    setSponsorSuccess(null);
    setSponsorFormOpen(true);
  }

  function openSponsorshipEdit(place: AdminPlaceRow, row: AdminSponsorshipRow) {
    setSponsorshipPlace(place);
    setEditingSponsorshipId(row.id);
    setSponsorForm({
      placeId: place.id,
      label: EMPTY_TRANSLATIONS,
      startDate: row.startDate.slice(0, 10),
      endDate: row.endDate.slice(0, 10),
      priority: String(row.priority),
      radiusMeters: String(row.radiusMeters),
      active: row.active,
    });
    setSponsorError(null);
    setSponsorSuccess(null);
    setSponsorFormOpen(true);
  }

  async function handleSponsorSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSponsorError(null);
    setSponsorSuccess(null);
    setSponsorBusy(true);
    try {
      const payload = {
        label: { ...(sponsorForm.label.tr ? { tr: sponsorForm.label.tr } : {}), ...(sponsorForm.label.en ? { en: sponsorForm.label.en } : {}) },
        startDate: new Date(sponsorForm.startDate).toISOString(),
        endDate: new Date(sponsorForm.endDate).toISOString(),
        priority: Number(sponsorForm.priority),
        radiusMeters: Number(sponsorForm.radiusMeters),
        active: sponsorForm.active,
      };
      const result = editingSponsorshipId
        ? await adminApiFetch(ADMIN_API.sponsorship(editingSponsorshipId), {
            method: 'PATCH',
            body: payload,
          })
        : await adminApiFetch(ADMIN_API.placeSponsorships(sponsorForm.placeId), {
            method: 'POST',
            body: payload,
          });
      if (!result.ok) {
        setSponsorError(result.error.message);
        return;
      }
      setSponsorSuccess(editingSponsorshipId ? 'Sponsorluk güncellendi.' : 'Sponsorluk oluşturuldu.');
      setSponsorFormOpen(false);
      if (sponsorshipPlace) await loadSponsorships(sponsorshipPlace);
    } finally {
      setSponsorBusy(false);
    }
  }

  const websiteIssue = urlWarning(placeForm.website);
  const dateIssue = sponsorshipDateWarning(sponsorForm.startDate, sponsorForm.endDate);
  const boundsIssue = sponsorshipBoundsWarning(Number(sponsorForm.priority), Number(sponsorForm.radiusMeters));
  const placeBlocking =
    placeForm.cityId.length === 0 ||
    placeForm.slug.length === 0 ||
    placeForm.category.trim().length === 0 ||
    placeForm.name.tr.trim().length === 0 ||
    placeForm.lat.length === 0 ||
    placeForm.lng.length === 0;
  const sponsorBlocking =
    dateIssue !== null ||
    boundsIssue !== null ||
    sponsorForm.label.tr.trim().length === 0 ||
    sponsorForm.startDate.length === 0 ||
    sponsorForm.endDate.length === 0;

  return (
    <section aria-labelledby="places-title">
      <h1 className={styles.pageTitle} id="places-title">
        Mekanlar &amp; Sponsorluklar
      </h1>
      <p className={styles.pageDesc}>
        Mekan ve sponsorluk yönetimi (spec §5.4). Sponsorluk boost&apos;u sunucu tarafında
        sınırlı ve etiketlidir.
      </p>

      {role === 'SPONSOR_MANAGER' ? (
        <div className={`${styles.notice} ${styles.noticeInfo}`}>
          Sponsor Yöneticisi rolü: yalnızca mekan ve sponsorluk yönetebilirsiniz; tarihi eser
          içeriklerine erişiminiz yoktur.
        </div>
      ) : null}

      {placesState === 'unavailable' ? (
        <div className={`${styles.notice} ${styles.noticeInfo}`}>
          Mekan listesi API&apos;sine şu anda ulaşılamıyor (sözleşme hazırlanıyor).
        </div>
      ) : null}

      <div className={styles.actions}>
        {mayManagePlaces ? (
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={openPlaceCreate}>
            Yeni Mekan
          </button>
        ) : null}
        <button type="button" className={styles.btn} onClick={() => void loadPlaces()}>
          Yenile
        </button>
      </div>

      {placeFormOpen ? (
        <form className={styles.form} onSubmit={handlePlaceSubmit}>
          <h2 className={styles.formTitle}>{editingPlaceId ? 'Mekanı Düzenle' : 'Yeni Mekan'}</h2>
          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="place-city">Şehir *</label>
              <select
                id="place-city"
                value={placeForm.cityId}
                onChange={(e) => setPlaceForm({ ...placeForm, cityId: e.target.value })}
                disabled={editingPlaceId !== null}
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
              <label htmlFor="place-slug">Slug *</label>
              <input
                id="place-slug"
                value={placeForm.slug}
                onChange={(e) => setPlaceForm({ ...placeForm, slug: e.target.value })}
                required
              />
            </div>
          </div>
          <TranslationsInput
            idPrefix="place-name"
            label="Mekan Adı"
            value={placeForm.name}
            onChange={(name) => setPlaceForm({ ...placeForm, name })}
            required
          />
          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="place-category">Kategori *</label>
              <input
                id="place-category"
                value={placeForm.category}
                onChange={(e) => setPlaceForm({ ...placeForm, category: e.target.value })}
                required
              />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="place-phone">Telefon</label>
              <input
                id="place-phone"
                value={placeForm.phone}
                onChange={(e) => setPlaceForm({ ...placeForm, phone: e.target.value })}
              />
            </div>
          </div>
          <TranslationsInput
            idPrefix="place-desc"
            label="Açıklama"
            value={placeForm.description}
            onChange={(description) => setPlaceForm({ ...placeForm, description })}
          />
          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="place-lat">Enlem *</label>
              <input
                id="place-lat"
                value={placeForm.lat}
                onChange={(e) => setPlaceForm({ ...placeForm, lat: e.target.value })}
                inputMode="decimal"
                required
              />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="place-lng">Boylam *</label>
              <input
                id="place-lng"
                value={placeForm.lng}
                onChange={(e) => setPlaceForm({ ...placeForm, lng: e.target.value })}
                inputMode="decimal"
                required
              />
            </div>
          </div>
          <div className={styles.fieldRow}>
            <label htmlFor="place-address">Adres</label>
            <input
              id="place-address"
              value={placeForm.address}
              onChange={(e) => setPlaceForm({ ...placeForm, address: e.target.value })}
            />
          </div>
          <div className={styles.fieldRow}>
            <label htmlFor="place-website">Web Sitesi</label>
            <input
              id="place-website"
              value={placeForm.website}
              onChange={(e) => setPlaceForm({ ...placeForm, website: e.target.value })}
              inputMode="url"
            />
            {websiteIssue ? <p className={styles.warning}>{websiteIssue}</p> : null}
            <p className={styles.hint}>Yalnızca http/https adresleri kabul edilir (sunucu denetler).</p>
          </div>
          <FormError>{placeError}</FormError>
          <FormSuccess>{placeSuccess}</FormSuccess>
          <div className={styles.actions}>
            <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={placeBusy || placeBlocking}>
              {placeBusy ? 'Kaydediliyor…' : 'Kaydet'}
            </button>
            <button type="button" className={styles.btn} onClick={() => setPlaceFormOpen(false)}>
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
            <th>Kategori</th>
            <th>Yayın</th>
            <th>İşlemler</th>
          </tr>
        </thead>
        <tbody>
          {placesState === 'loading' ? (
            <tr>
              <td colSpan={5} className={styles.muted}>
                Yükleniyor…
              </td>
            </tr>
          ) : places.length === 0 ? (
            <tr>
              <td colSpan={5} className={styles.muted}>
                Kayıt yok.
              </td>
            </tr>
          ) : (
            places.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.slug}</td>
                <td>{row.category || '—'}</td>
                <td>
                  <PublishedBadge published={row.published} />
                </td>
                <td>
                  <span className={styles.actions}>
                    {mayManagePlaces ? (
                      <button type="button" className={styles.btn} onClick={() => openPlaceEdit(row)}>
                        Düzenle
                      </button>
                    ) : null}
                    {mayManageSponsorships ? (
                      <button
                        type="button"
                        className={styles.btn}
                        onClick={() => {
                          setSponsorshipPlace(row);
                          void loadSponsorships(row);
                        }}
                      >
                        Sponsorluklar
                      </button>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      {sponsorshipPlace ? (
        <div>
          <h2 className={styles.sectionTitle}>
            Sponsorluklar — {sponsorshipPlace.name}
          </h2>
          {sponsorshipsState === 'unavailable' ? (
            <div className={`${styles.notice} ${styles.noticeInfo}`}>
              Sponsorluk listesi API&apos;sine şu anda ulaşılamıyor.
            </div>
          ) : null}
          <div className={styles.actions}>
            {mayManageSponsorships ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={() => openSponsorshipCreate(sponsorshipPlace)}
              >
                Yeni Sponsorluk
              </button>
            ) : null}
          </div>

          {sponsorFormOpen ? (
            <form className={styles.form} onSubmit={handleSponsorSubmit}>
              <h2 className={styles.formTitle}>
                {editingSponsorshipId ? 'Sponsorluğu Düzenle' : 'Yeni Sponsorluk'}
              </h2>
              <TranslationsInput
                idPrefix="sponsor-label"
                label="Sponsor Etiketi"
                value={sponsorForm.label}
                onChange={(label) => setSponsorForm({ ...sponsorForm, label })}
                required
                hint="Etiket boş bırakılamaz (spec §5.4)."
              />
              <div className={styles.fieldGrid}>
                <div className={styles.fieldRow}>
                  <label htmlFor="sponsor-start">Başlangıç *</label>
                  <input
                    id="sponsor-start"
                    type="date"
                    value={sponsorForm.startDate}
                    onChange={(e) => setSponsorForm({ ...sponsorForm, startDate: e.target.value })}
                    required
                  />
                </div>
                <div className={styles.fieldRow}>
                  <label htmlFor="sponsor-end">Bitiş *</label>
                  <input
                    id="sponsor-end"
                    type="date"
                    value={sponsorForm.endDate}
                    onChange={(e) => setSponsorForm({ ...sponsorForm, endDate: e.target.value })}
                    required
                  />
                </div>
              </div>
              {dateIssue ? <p className={styles.warning}>{dateIssue}</p> : null}
              <div className={styles.fieldGrid}>
                <div className={styles.fieldRow}>
                  <label htmlFor="sponsor-priority">Öncelik (0–10)</label>
                  <input
                    id="sponsor-priority"
                    value={sponsorForm.priority}
                    onChange={(e) => setSponsorForm({ ...sponsorForm, priority: e.target.value })}
                    inputMode="numeric"
                  />
                </div>
                <div className={styles.fieldRow}>
                  <label htmlFor="sponsor-radius">Yarıçap (m, 1–5000)</label>
                  <input
                    id="sponsor-radius"
                    value={sponsorForm.radiusMeters}
                    onChange={(e) => setSponsorForm({ ...sponsorForm, radiusMeters: e.target.value })}
                    inputMode="numeric"
                  />
                </div>
              </div>
              {boundsIssue ? <p className={styles.warning}>{boundsIssue}</p> : null}
              <div className={styles.fieldRow}>
                <label>
                  <input
                    type="checkbox"
                    checked={sponsorForm.active}
                    onChange={(e) => setSponsorForm({ ...sponsorForm, active: e.target.checked })}
                  />{' '}
                  Aktif
                </label>
              </div>
              <FormError>{sponsorError}</FormError>
              <FormSuccess>{sponsorSuccess}</FormSuccess>
              <div className={styles.actions}>
                <button
                  type="submit"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={sponsorBusy || sponsorBlocking}
                >
                  {sponsorBusy ? 'Kaydediliyor…' : 'Kaydet'}
                </button>
                <button type="button" className={styles.btn} onClick={() => setSponsorFormOpen(false)}>
                  İptal
                </button>
              </div>
            </form>
          ) : null}

          <table className={styles.table}>
            <thead>
              <tr>
                <th>Etiket</th>
                <th>Başlangıç</th>
                <th>Bitiş</th>
                <th>Öncelik</th>
                <th>Yarıçap</th>
                <th>Durum</th>
                <th>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {sponsorshipsState === 'loading' ? (
                <tr>
                  <td colSpan={7} className={styles.muted}>
                    Yükleniyor…
                  </td>
                </tr>
              ) : sponsorships.length === 0 ? (
                <tr>
                  <td colSpan={7} className={styles.muted}>
                    Sponsorluk yok.
                  </td>
                </tr>
              ) : (
                sponsorships.map((row) => (
                  <tr key={row.id}>
                    <td>{row.label}</td>
                    <td>{row.startDate.slice(0, 10)}</td>
                    <td>{row.endDate.slice(0, 10)}</td>
                    <td>{row.priority}</td>
                    <td>{row.radiusMeters} m</td>
                    <td>{row.active ? 'Aktif' : 'Pasif'}</td>
                    <td>
                      {mayManageSponsorships ? (
                        <span className={styles.actions}>
                          <button
                            type="button"
                            className={styles.btn}
                            onClick={() => openSponsorshipEdit(sponsorshipPlace, row)}
                          >
                            Düzenle
                          </button>
                          <ConfirmButton
                            label={row.active ? 'Pasifleştir' : 'Aktifleştir'}
                            confirmMessage="Sponsorluk durumu değiştirilsin mi? (Değişiklik audit log'a yazılır.)"
                            action={() =>
                              adminApiFetch(ADMIN_API.sponsorship(row.id), {
                                method: 'PATCH',
                                body: { active: !row.active },
                              })
                            }
                            onDone={() => void loadSponsorships(sponsorshipPlace)}
                          />
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
