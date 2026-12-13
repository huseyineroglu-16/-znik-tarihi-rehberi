'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AdminRole } from '@prisma/client';
import { ADMIN_API, withPagination } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import {
  canEditRouteMetadata,
  canEditRouteTranslations,
  canPublishRoutes,
  canDeleteRoutes,
} from '@/lib/admin-ui/permissions';
import {
  extractList,
  extractPagination,
  toAdminRouteRow,
  toAdminSiteRow,
  toAdminPlaceRow,
  type AdminPagination,
  type AdminRouteRow,
  type AdminSiteRow,
  type AdminPlaceRow,
} from '@/lib/admin-ui/types';
import type { AdminCityOption } from '@/lib/admin-ui/server-data';
import { ConfirmButton } from './ConfirmButton';
import { PublishedBadge } from './StatusBadge';
import { EMPTY_TRANSLATIONS, TranslationsInput, type TranslationsValue } from './TranslationsInput';
import styles from './admin.module.css';

/**
 * Rotalar ekranı (spec §5.4 "Rota Yönetimi", §7.10, §8.4 routes API).
 *
 * ⚠ GÜVENLİK NOTU: Buradaki rol kaplaması YALNIZCA UX'tir — sunucu her
 * istekte requireRole ile bağlayıcı kontrol yapar (ROUTE_READ/WRITE/
 * DELETE_ROLES, PUBLISH_ROLES; TRANSLATOR yalnız name/description —
 * ROUTE_TRANSLATOR_FIELDS). Durak doğrulaması (aynı şehir, sıralı
 * order 0..N-1, visitTimeMin 1..600, en fazla 50 durak) sunucuda
 * route-stops.ts ile BAĞLAYICIDIR; istemci kontrolleri yalnızca
 * erken geri bildirimdir.
 */

const TRANSPORT_OPTIONS = [
  { value: 'walking', labelTr: 'Yürüyüş' },
  { value: 'car', labelTr: 'Araç' },
  { value: 'bike', labelTr: 'Bisiklet' },
] as const;

/** route-stops.ts sözleşmesi: en fazla 50 durak, visitTimeMin ≤ 600. */
const MAX_ROUTE_STOPS = 50;
const MAX_STOP_VISIT_TIME_MIN = 600;

export type StopKind = 'site' | 'place' | 'photo';

export interface StopEntry {
  kind: StopKind;
  /** siteId / placeId / photoPointId değeri. */
  refId: string;
  visitTimeMin: string;
  note: TranslationsValue;
}

interface RouteFormState {
  cityId: string;
  slug: string;
  name: TranslationsValue;
  description: TranslationsValue;
  theme: string;
  transport: string;
  durationMin: string;
  difficulty: string;
  accessible: boolean;
  featured: boolean;
  published: boolean;
  stops: StopEntry[];
}

const EMPTY_FORM: RouteFormState = {
  cityId: '',
  slug: '',
  name: EMPTY_TRANSLATIONS,
  description: EMPTY_TRANSLATIONS,
  theme: '',
  transport: 'walking',
  durationMin: '',
  difficulty: '',
  accessible: false,
  featured: false,
  published: false,
  stops: [],
};

/** Durak seçici için birleşik site/place seçeneği. */
interface StopOption {
  kind: 'site' | 'place';
  id: string;
  label: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[üÜ]/g, 'u').replace(/[ıİ]/g, 'i').replace(/[öÖ]/g, 'o')
    .replace(/[çÇ]/g, 'c').replace(/[şŞ]/g, 's').replace(/[ğĞ]/g, 'g')
    .replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
}

function stopKindLabel(kind: StopKind): string {
  if (kind === 'site') return 'Eser';
  if (kind === 'place') return 'Mekan';
  return 'Fotoğraf Noktası';
}

/** GET /api/admin/routes/{id} stops dizisini form girdisine çevirir (savunmacı). */
function toStopEntries(raw: unknown): StopEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: StopEntry[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue;
    const stop = item as Record<string, unknown>;
    const siteId = typeof stop.siteId === 'string' ? stop.siteId : '';
    const placeId = typeof stop.placeId === 'string' ? stop.placeId : '';
    const photoPointId = typeof stop.photoPointId === 'string' ? stop.photoPointId : '';
    const kind: StopKind | null = siteId
      ? 'site'
      : placeId
        ? 'place'
        : photoPointId
          ? 'photo'
          : null;
    if (kind === null) continue;
    const noteRecord = (stop.note !== null && typeof stop.note === 'object')
      ? (stop.note as Record<string, unknown>)
      : {};
    entries.push({
      kind,
      refId: siteId || placeId || photoPointId,
      visitTimeMin: stop.visitTimeMin != null ? String(stop.visitTimeMin) : '',
      note: {
        tr: typeof noteRecord.tr === 'string' ? noteRecord.tr : '',
        en: typeof noteRecord.en === 'string' ? noteRecord.en : '',
      },
    });
  }
  return entries;
}

/**
 * SitesManager ile AYNI normalizasyon deseni: her dil değeri trim
 * kontrolünden geçer, boş değerler payload'a HİÇ girmez (kanonik
 * isValidTranslations boş dizeyi REDDEDER — i18n-content-security
 * politikası; sunucu doğrulaması değişmez), tümü boşsa undefined.
 */
export function translationsPayload(value: TranslationsValue): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  if (value.tr.trim().length > 0) out.tr = value.tr;
  if (value.en.trim().length > 0) out.en = value.en;
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Durakları API sözleşmesine (route-stops.ts) göre sıralar: order
 * 0..N-1 ardışık; her durak tam olarak bir siteId/placeId/photoPointId;
 * boş olmayan note/visitTimeMin isteğe bağlı eklenir. Note aynı
 * translationsPayload normalizasyonunu kullanır (boş dil değeri
 * gönderilmez; tümü boşsa note alanı hiç eklenmez).
 */
export function buildStopsPayload(stops: StopEntry[]): Array<Record<string, unknown>> {
  return stops.map((stop, index) => {
    const entry: Record<string, unknown> = { order: index };
    if (stop.kind === 'site') entry.siteId = stop.refId;
    else if (stop.kind === 'place') entry.placeId = stop.refId;
    else entry.photoPointId = stop.refId;
    const visitTime = Number(stop.visitTimeMin);
    if (stop.visitTimeMin !== '' && Number.isFinite(visitTime)) {
      entry.visitTimeMin = visitTime;
    }
    const note = translationsPayload(stop.note);
    if (note) entry.note = note;
    return entry;
  });
}

function visitTimeWarning(stops: StopEntry[]): string | null {
  for (const stop of stops) {
    if (stop.visitTimeMin === '') continue;
    const value = Number(stop.visitTimeMin);
    if (!Number.isFinite(value) || value < 1 || value > MAX_STOP_VISIT_TIME_MIN) {
      return `Durak ziyaret süresi 1–${MAX_STOP_VISIT_TIME_MIN} dk arasında olmalı (sunucu denetler).`;
    }
  }
  return null;
}

export function RoutesManager({
  role,
  cities,
}: {
  role: AdminRole;
  cities: AdminCityOption[];
}) {
  const canWrite = canEditRouteMetadata(role);
  const canTranslate = canEditRouteTranslations(role);
  const canPublish = canPublishRoutes(role);
  const canDelete = canDeleteRoutes(role);
  const formDisabled = !canWrite && !canTranslate;
  // TRANSLATOR duraklara dokunamaz (§21.2 — stops ROUTE_TRANSLATOR_FIELDS
  // içinde DEĞİL; sunucu reddeder, UI yalnızca gizler).
  const stopsDisabled = !canWrite;

  const [routes, setRoutes] = useState<AdminRouteRow[]>([]);
  const [pagination, setPagination] = useState<AdminPagination | null>(null);
  const [page, setPage] = useState(1);
  const [listError, setListError] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [cityFilter, setCityFilter] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RouteFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Durak seçici: seçili şehirdeki eser + mekanlar (aynı-şehir kuralı §5.4).
  const [stopOptions, setStopOptions] = useState<StopOption[]>([]);
  const [stopOptionsState, setStopOptionsState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');

  const loadList = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    const params: Record<string, string | number | undefined> = {};
    if (cityFilter) params.cityId = cityFilter;
    const result = await adminApiFetch<{ routes: unknown[]; pagination: AdminPagination }>(
      `${ADMIN_API.routes}${withPagination(params, page, 20)}`,
    );
    if (!result.ok) {
      setListError(result.error.message);
      setRoutes([]);
    } else {
      setRoutes(extractList(result.data).map(toAdminRouteRow).filter(Boolean) as AdminRouteRow[]);
      setPagination(extractPagination(result.data));
    }
    setListLoading(false);
  }, [page, cityFilter]);

  useEffect(() => { loadList(); }, [loadList]);

  /**
   * Şehir seçildiğinde durak seçici seçeneklerini yükler. Yalnızca
   * metadata yazma yetkisi olan roller için (TRANSLATOR durak
   * düzenleyemez). Sayfa boyutu 100 (withPagination üst sınırı).
   */
  const loadStopOptions = useCallback(async (cityId: string) => {
    if (!cityId || stopsDisabled) {
      setStopOptions([]);
      setStopOptionsState('idle');
      return;
    }
    setStopOptionsState('loading');
    const [sitesResult, placesResult] = await Promise.all([
      adminApiFetch<unknown>(`${ADMIN_API.sites}${withPagination({ cityId }, 1, 100)}`),
      adminApiFetch<unknown>(`${ADMIN_API.places}${withPagination({ cityId }, 1, 100)}`),
    ]);
    const options: StopOption[] = [];
    if (sitesResult.ok) {
      for (const row of extractList(sitesResult.data).map(toAdminSiteRow)) {
        if (row) options.push({ kind: 'site', id: row.id, label: `Eser: ${row.name}` });
      }
    }
    if (placesResult.ok) {
      for (const row of extractList(placesResult.data).map(toAdminPlaceRow)) {
        if (row) options.push({ kind: 'place', id: row.id, label: `Mekan: ${row.name}` });
      }
    }
    if (options.length === 0 && !sitesResult.ok && !placesResult.ok) {
      setStopOptionsState('unavailable');
    } else {
      setStopOptions(options);
      setStopOptionsState('ready');
    }
  }, [stopsDisabled]);

  useEffect(() => {
    if (editingId !== null) void loadStopOptions(form.cityId);
    // form.cityId değişimiyle yeniden yüklenir; stops yalnızca OLUŞTURMADA
    // şehir değişiminde sıfırlanır (düzenlemede şehir KİLİTLİDİR — PATCH
    // cityId kabul etmez).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.cityId, editingId, loadStopOptions]);

  function resetForm() { setEditingId(null); setForm(EMPTY_FORM); setFormError(null); setFormSuccess(null); setStopOptions([]); setStopOptionsState('idle'); }

  async function editRoute(route: AdminRouteRow) {
    setFormError(null);
    setFormSuccess(null);
    const result = await adminApiFetch<{ route: Record<string, unknown> }>(ADMIN_API.route(route.id));
    if (!result.ok) { setFormError(result.error.message); return; }
    const data = result.data.route;
    setEditingId(route.id);
    setForm({
      cityId: String(data.cityId ?? ''),
      slug: String(data.slug ?? ''),
      name: { tr: String((data.name as Record<string, string>)?.tr ?? ''), en: String((data.name as Record<string, string>)?.en ?? '') },
      description: { tr: String((data.description as Record<string, string>)?.tr ?? ''), en: String((data.description as Record<string, string>)?.en ?? '') },
      theme: String(data.theme ?? ''),
      transport: String(data.transport ?? 'walking').toLowerCase(),
      durationMin: data.durationMin != null ? String(data.durationMin) : '',
      difficulty: String(data.difficulty ?? ''),
      accessible: data.accessible === true,
      featured: data.featured === true,
      published: data.published === true,
      stops: toStopEntries(data.stops),
    });
  }

  function handleNameChange(value: TranslationsValue) {
    setForm((prev) => {
      const next = { ...prev, name: value };
      if (!editingId && !prev.slug) {
        const text = value.tr || value.en;
        if (text) next.slug = slugify(text);
      }
      return next;
    });
  }

  function handleCityChange(cityId: string) {
    setForm((prev) => ({
      ...prev,
      cityId,
      // Şehir değişince duraklar aynı-şehir kuralı gereği sıfırlanır.
      stops: editingId ? prev.stops : [],
    }));
  }

  function addStop(kind: 'site' | 'place', refId: string) {
    if (!refId || stopsDisabled) return;
    setForm((prev) => {
      if (prev.stops.length >= MAX_ROUTE_STOPS) return prev;
      return { ...prev, stops: [...prev.stops, { kind, refId, visitTimeMin: '', note: EMPTY_TRANSLATIONS }] };
    });
  }

  function removeStop(index: number) {
    setForm((prev) => ({ ...prev, stops: prev.stops.filter((_, i) => i !== index) }));
  }

  function moveStop(index: number, direction: -1 | 1) {
    setForm((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.stops.length) return prev;
      const stops = [...prev.stops];
      const [moved] = stops.splice(index, 1);
      if (!moved) return prev;
      stops.splice(target, 0, moved);
      return { ...prev, stops };
    });
  }

  function updateStop(index: number, patch: Partial<StopEntry>) {
    setForm((prev) => ({
      ...prev,
      stops: prev.stops.map((stop, i) => (i === index ? { ...stop, ...patch } : stop)),
    }));
  }

  function buildPayload(): Record<string, unknown> {
    const name = translationsPayload(form.name);
    const description = translationsPayload(form.description);
    // TRANSLATOR yalnızca name/description gönderebilir (§21.2 — sunucu
    // diğer alanları FORBIDDEN_ROLE ile reddeder ve audit yazar).
    if (!canWrite) {
      const payload: Record<string, unknown> = {};
      // name zorunludur; handleSave tümü-boş adı istemcide engeller
      // (burada eklenmezse sunucu alan hatasıyla reddeder — fail closed).
      if (name) payload.name = name;
      if (description) payload.description = description;
      return payload;
    }
    const payload: Record<string, unknown> = {
      slug: form.slug,
      transport: form.transport,
      accessible: form.accessible,
      featured: form.featured,
    };
    if (name) payload.name = name;
    if (!editingId || editingId === 'new') payload.cityId = form.cityId;
    if (description) payload.description = description;
    if (form.theme) payload.theme = form.theme;
    if (form.durationMin) payload.durationMin = Number(form.durationMin);
    if (form.difficulty) payload.difficulty = form.difficulty;
    // published geçişi yalnız PUBLISH_ROLES gönderebilir (§5.2).
    if (canPublish) payload.published = form.published;
    // stops: order 0..N-1 ardışık (route-stops.ts sözleşmesi). BOŞ dizi
    // sunucuda REDDEDİLİR; boşken alan GÖNDERİLMEZ (PATCH'te mevcut
    // duraklar korunur, POST'ta duraksız rota oluşur).
    if (form.stops.length > 0) payload.stops = buildStopsPayload(form.stops);
    return payload;
  }

  async function handleSave() {
    setSaving(true);
    setFormError(null);
    setFormSuccess(null);
    // name sunucu için zorunludur (isValidTranslations boş dizeyi
    // reddeder); tümü boşsa istek HİÇ gönderilmez — net Türkçe mesaj.
    // Sunucu tarafında da reddedilir (istemci kontrolü yalnızca UX).
    if (!translationsPayload(form.name)) {
      setFormError('Rota adı en az bir dilde zorunludur.');
      setSaving(false);
      return;
    }
    const payload = buildPayload();
    const result = editingId && editingId !== 'new'
      ? await adminApiFetch(ADMIN_API.route(editingId), { method: 'PATCH', body: payload })
      : await adminApiFetch(ADMIN_API.routes, { method: 'POST', body: payload });
    if (!result.ok) {
      // CategoriesManager/MediaUploadForm deseni: api-client'ın
      // savunmacı biçimde ayrıştırdığı güvenli details.fields detayı
      // (alan + sebep) metin olarak mesaja eklenir — yalnızca düz metin,
      // HTML render YOK. "Geçersiz istek gövdesi." tek başına belirsizdi.
      const fieldInfo = result.error.fields?.map((f) => `${f.field}: ${f.reason}`).join('; ') ?? '';
      setFormError(fieldInfo ? `${result.error.message} (${fieldInfo})` : result.error.message);
      setSaving(false);
      return;
    }
    const wasEdit = editingId !== null && editingId !== 'new';
    setSaving(false);
    resetForm();
    setFormSuccess(wasEdit ? 'Rota güncellendi.' : 'Rota oluşturuldu.');
    loadList();
  }

  const stopTimeWarning = visitTimeWarning(form.stops);
  const stopsHint =
    form.stops.length < 2 && canWrite
      ? 'Genel kullanımda rotanın başlatılabilmesi için en az 2 durak önerilir.'
      : null;

  // Form view
  if (editingId) {
    return (
      <section aria-labelledby="route-form-title">
        <h1 className={styles.pageTitle} id="route-form-title">
          {editingId === 'new' ? 'Yeni Rota' : 'Rota Düzenle'}
        </h1>
        {formSuccess ? <p className={styles.successText}>{formSuccess}</p> : null}
        {formError ? <p className={styles.errorAlert}>{formError}</p> : null}
        <form className={styles.form} onSubmit={(e) => { e.preventDefault(); handleSave(); }}>
          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="route-city">Şehir *</label>
              <select
                id="route-city"
                value={form.cityId}
                onChange={(e) => handleCityChange(e.target.value)}
                disabled={formDisabled || editingId !== 'new'}
                required
              >
                <option value="">Seçin…</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {editingId !== 'new' ? (
                <p className={styles.hint}>Düzenlemede şehir değiştirilemez (duraklar aynı şehirde olmalı).</p>
              ) : null}
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-slug">Slug *</label>
              <input id="route-slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} disabled={formDisabled || !canWrite} required />
            </div>
          </div>
          <TranslationsInput idPrefix="route-name" label="Rota Adı" value={form.name} onChange={handleNameChange} required disabled={formDisabled} />
          <TranslationsInput idPrefix="route-desc" label="Açıklama" value={form.description} onChange={(v) => setForm({ ...form, description: v })} disabled={formDisabled} rows={3} hint="Yayınlanmış rota için zorunlu (sunucu denetler)." />
          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="route-theme">Tema</label>
              <input id="route-theme" value={form.theme} onChange={(e) => setForm({ ...form, theme: e.target.value })} disabled={formDisabled || !canWrite} maxLength={50} />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-transport">Ulaşım *</label>
              <select id="route-transport" value={form.transport} onChange={(e) => setForm({ ...form, transport: e.target.value })} disabled={formDisabled || !canWrite}>
                {TRANSPORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.labelTr}</option>)}
              </select>
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-duration">Süre (dk)</label>
              <input id="route-duration" type="number" min={1} max={1440} value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: e.target.value })} disabled={formDisabled || !canWrite} />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-difficulty">Zorluk</label>
              <input id="route-difficulty" value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })} disabled={formDisabled || !canWrite} maxLength={20} />
            </div>
          </div>
          <div className={styles.fieldRow}>
            <label><input type="checkbox" checked={form.accessible} onChange={(e) => setForm({ ...form, accessible: e.target.checked })} disabled={formDisabled || !canWrite} /> Engel Erişimi</label>
            <label><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} disabled={formDisabled || !canWrite} /> Öne Çıkan</label>
            {canPublish ? <label><input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} /> Yayınla</label> : null}
          </div>

          {/* ---- Duraklar (§5.4: aynı şehir, sıralı; sunucu bağlayıcı) ---- */}
          {canWrite ? (
            <div>
              <h2 className={styles.formTitle}>Duraklar ({form.stops.length}/{MAX_ROUTE_STOPS})</h2>
              <p className={styles.hint}>
                Duraklar yalnızca seçili şehirdeki eser/mekanlardan seçilebilir; sıra
                yukarı/aşağı ile düzenlenir. Kaydedildiğinde duraklar tamamen bu listeyle
                değiştirilir.
              </p>
              {stopOptionsState === 'loading' ? <p className={styles.muted}>Durak seçenekleri yükleniyor…</p> : null}
              {stopOptionsState === 'unavailable' ? (
                <p className={styles.warning}>Eser/mekan listesi şu anda alınamıyor; var olan duraklar korunur.</p>
              ) : null}
              {stopOptionsState === 'ready' ? (
                <div className={styles.fieldGrid}>
                  <div className={styles.fieldRow}>
                    <label htmlFor="route-stop-add">Durak Ekle</label>
                    <select
                      id="route-stop-add"
                      value=""
                      onChange={(e) => {
                        const selected = stopOptions.find((o) => `${o.kind}:${o.id}` === e.target.value);
                        if (selected) addStop(selected.kind, selected.id);
                      }}
                      disabled={form.stops.length >= MAX_ROUTE_STOPS}
                    >
                      <option value="">Seçin…</option>
                      {stopOptions.map((o) => (
                        <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : null}
              {stopTimeWarning ? <p className={styles.warning}>{stopTimeWarning}</p> : null}
              {stopsHint ? <p className={styles.hint}>{stopsHint}</p> : null}
              {form.stops.length === 0 ? (
                <p className={styles.muted}>
                  Henüz durak eklenmedi{editingId !== 'new' ? ' — kaydedildiğinde mevcut duraklar değişmeden korunur (sunucu boş durak listesini kabul etmez)' : ''} (en fazla {MAX_ROUTE_STOPS} durak).
                </p>
              ) : (
                <table className={styles.table}>
                  <thead>
                    <tr><th>#</th><th>Durak</th><th>Ziyaret (dk)</th><th>Not (TR)</th><th>Not (EN)</th><th>İşlem</th></tr>
                  </thead>
                  <tbody>
                    {form.stops.map((stop, index) => (
                      <tr key={`${stop.kind}:${stop.refId}:${index}`}>
                        <td>{index + 1}</td>
                        <td>
                          {stop.kind === 'photo' ? (
                            // Yeni fotoğraf noktası eklenemez (admin list ucu yok);
                            // var olan durak KORUNUR (PATCH stops tamamen değiştirir).
                            <span>{stopKindLabel(stop.kind)}</span>
                          ) : (
                            <span>
                              {stopKindLabel(stop.kind)}:{' '}
                              {stopOptions.find((o) => o.kind === stop.kind && o.id === stop.refId)?.label
                                ?? `${stopKindLabel(stop.kind)} (${stop.refId})`}
                            </span>
                          )}
                        </td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            max={MAX_STOP_VISIT_TIME_MIN}
                            aria-label={`Durak ${index + 1} ziyaret süresi (dk)`}
                            value={stop.visitTimeMin}
                            onChange={(e) => updateStop(index, { visitTimeMin: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Durak ${index + 1} not (TR)`}
                            maxLength={500}
                            value={stop.note.tr}
                            onChange={(e) => updateStop(index, { note: { ...stop.note, tr: e.target.value } })}
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Durak ${index + 1} not (EN)`}
                            maxLength={500}
                            value={stop.note.en}
                            onChange={(e) => updateStop(index, { note: { ...stop.note, en: e.target.value } })}
                          />
                        </td>
                        <td>
                          <span className={styles.actions}>
                            <button type="button" className={styles.btn} disabled={index === 0} onClick={() => moveStop(index, -1)}>↑</button>
                            <button type="button" className={styles.btn} disabled={index === form.stops.length - 1} onClick={() => moveStop(index, 1)}>↓</button>
                            <button type="button" className={styles.btn} onClick={() => removeStop(index)}>Kaldır</button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : null}

          <div className={styles.actions}>
            <button
              type="submit"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={saving || !form.cityId || !form.slug || (!form.name.tr.trim() && !form.name.en.trim())}
            >
              {saving ? 'Kaydediliyor…' : editingId === 'new' ? 'Oluştur' : 'Güncelle'}
            </button>
            <button type="button" className={styles.btn} onClick={resetForm}>İptal</button>
          </div>
        </form>
      </section>
    );
  }

  // List view
  return (
    <section aria-labelledby="routes-title">
      <h1 className={styles.pageTitle} id="routes-title">Rotalar</h1>
      <p className={styles.pageDesc}>Şehir içi kültürel rotaların yönetimi.</p>
      {formSuccess ? <p className={styles.successText}>{formSuccess}</p> : null}
      {listError ? <p className={styles.errorAlert}>{listError}</p> : null}
      <div className={styles.actions}>
        <label>
          Şehir:
          <select value={cityFilter} onChange={(e) => { setCityFilter(e.target.value); setPage(1); }}>
            <option value="">Tümü</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {canWrite ? (
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => { resetForm(); setEditingId('new'); }}>
            + Yeni Rota
          </button>
        ) : null}
      </div>
      {listLoading ? (
        <p className={styles.muted}>Yükleniyor…</p>
      ) : routes.length === 0 ? (
        <p className={styles.muted}>Henüz rota yok.</p>
      ) : (
        <>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Rota</th><th>Şehir</th><th>Tema</th><th>Ulaşım</th><th>Durak</th><th>Durum</th><th>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((route) => (
                <tr key={route.id}>
                  <td><strong>{route.name}</strong><br /><code>{route.slug}</code></td>
                  <td>{cities.find((c) => c.id === route.cityId)?.name ?? route.cityId}</td>
                  <td>{route.theme ?? '—'}</td>
                  <td>{TRANSPORT_OPTIONS.find((t) => t.value === route.transport.toLowerCase())?.labelTr ?? route.transport}</td>
                  <td>{route.stopCount}</td>
                  <td><PublishedBadge published={route.published} /></td>
                  <td>
                    <span className={styles.actions}>
                      {(canWrite || canTranslate) ? (
                        <button type="button" className={styles.btn} onClick={() => editRoute(route)}>Düzenle</button>
                      ) : null}
                      {canPublish ? (
                        <ConfirmButton
                          label={route.published ? 'Yayından Kaldır' : 'Yayınla'}
                          confirmMessage={`"${route.name}" rotası ${route.published ? 'yayından kaldırılsın' : 'yayınlansın'} mı? (Yayınlanmış rota için açıklama zorunludur.)`}
                          action={() => adminApiFetch(ADMIN_API.route(route.id), { method: 'PATCH', body: { published: !route.published } })}
                          onDone={loadList}
                        />
                      ) : null}
                      {canDelete ? (
                        <ConfirmButton
                          label="Sil"
                          confirmMessage={`"${route.name}" rotasını silmek istediğinize emin misiniz?`}
                          action={() => adminApiFetch(ADMIN_API.route(route.id), { method: 'DELETE' })}
                          onDone={loadList}
                        />
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pagination && pagination.totalPages > 1 ? (
            <div className={styles.pager}>
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Önceki</button>
              <span>Sayfa {pagination.page} / {pagination.totalPages}</span>
              <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>Sonraki →</button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
