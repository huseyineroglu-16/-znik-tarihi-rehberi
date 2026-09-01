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
  type AdminPagination,
  type AdminRouteRow,
} from '@/lib/admin-ui/types';
import type { AdminCityOption } from '@/lib/admin-ui/server-data';
import { ConfirmButton } from './ConfirmButton';
import { PublishedBadge } from './StatusBadge';
import { EMPTY_TRANSLATIONS, TranslationsInput, type TranslationsValue } from './TranslationsInput';
import styles from './admin.module.css';

const TRANSPORT_OPTIONS = [
  { value: 'walking', labelTr: 'Yürüyüş' },
  { value: 'car', labelTr: 'Araç' },
  { value: 'bike', labelTr: 'Bisiklet' },
] as const;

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
};

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[üÜ]/g, 'u').replace(/[ıİ]/g, 'i').replace(/[öÖ]/g, 'o')
    .replace(/[çÇ]/g, 'c').replace(/[şŞ]/g, 's').replace(/[ğĞ]/g, 'g')
    .replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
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

  function resetForm() { setEditingId(null); setForm(EMPTY_FORM); setFormError(null); setFormSuccess(null); }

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

  function buildPayload(): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      cityId: form.cityId,
      slug: form.slug,
      name: { tr: form.name.tr, en: form.name.en },
      transport: form.transport,
      accessible: form.accessible,
      featured: form.featured,
      published: form.published,
    };
    if (form.description.tr || form.description.en) payload.description = { tr: form.description.tr, en: form.description.en };
    if (form.theme) payload.theme = form.theme;
    if (form.durationMin) payload.durationMin = Number(form.durationMin);
    if (form.difficulty) payload.difficulty = form.difficulty;
    return payload;
  }

  async function handleSave() {
    setSaving(true);
    setFormError(null);
    setFormSuccess(null);
    const payload = buildPayload();
    const result = editingId
      ? await adminApiFetch(ADMIN_API.route(editingId), { method: 'PATCH', body: payload })
      : await adminApiFetch(ADMIN_API.routes, { method: 'POST', body: payload });
    if (!result.ok) { setFormError(result.error.message); setSaving(false); return; }
    setFormSuccess(editingId ? 'Rota güncellendi.' : 'Rota oluşturuldu.');
    setSaving(false);
    resetForm();
    loadList();
  }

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
              <select id="route-city" value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })} disabled={formDisabled} required>
                <option value="">Seçin…</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-slug">Slug *</label>
              <input id="route-slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} disabled={formDisabled} required />
            </div>
          </div>
          <TranslationsInput idPrefix="route-name" label="Rota Adı" value={form.name} onChange={handleNameChange} required disabled={formDisabled} />
          <TranslationsInput idPrefix="route-desc" label="Açıklama" value={form.description} onChange={(v) => setForm({ ...form, description: v })} disabled={formDisabled} rows={3} />
          <div className={styles.fieldGrid}>
            <div className={styles.fieldRow}>
              <label htmlFor="route-theme">Tema</label>
              <input id="route-theme" value={form.theme} onChange={(e) => setForm({ ...form, theme: e.target.value })} disabled={formDisabled} maxLength={50} />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-transport">Ulaşım *</label>
              <select id="route-transport" value={form.transport} onChange={(e) => setForm({ ...form, transport: e.target.value })} disabled={formDisabled}>
                {TRANSPORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.labelTr}</option>)}
              </select>
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-duration">Süre (dk)</label>
              <input id="route-duration" type="number" min={1} max={1440} value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: e.target.value })} disabled={formDisabled} />
            </div>
            <div className={styles.fieldRow}>
              <label htmlFor="route-difficulty">Zorluk</label>
              <input id="route-difficulty" value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })} disabled={formDisabled} maxLength={20} />
            </div>
          </div>
          <div className={styles.fieldRow}>
            <label><input type="checkbox" checked={form.accessible} onChange={(e) => setForm({ ...form, accessible: e.target.checked })} disabled={formDisabled} /> Engel Erişimi</label>
            <label><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} disabled={formDisabled} /> Öne Çıkan</label>
            {canPublish ? <label><input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} /> Yayınla</label> : null}
          </div>
          <div className={styles.actions}>
            <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving || !form.cityId || !form.slug}>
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
                <th>Rota</th><th>Şehir</th><th>Tema</th><th>Ulaşım</th><th>Durum</th><th>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((route) => (
                <tr key={route.id}>
                  <td><strong>{route.name}</strong><br /><code>{route.slug}</code></td>
                  <td>{cities.find((c) => c.id === route.cityId)?.name ?? route.cityId}</td>
                  <td>{route.theme ?? '—'}</td>
                  <td>{TRANSPORT_OPTIONS.find((t) => t.value === route.transport.toLowerCase())?.labelTr ?? route.transport}</td>
                  <td><PublishedBadge published={route.published} /></td>
                  <td>
                    <span className={styles.actions}>
                      {(canWrite || canTranslate) ? (
                        <button type="button" className={styles.btn} onClick={() => editRoute(route)}>Düzenle</button>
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