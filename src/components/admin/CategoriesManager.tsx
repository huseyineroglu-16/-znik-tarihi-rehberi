'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AdminRole } from '@prisma/client';
import { ADMIN_API } from '@/lib/admin-ui/endpoints';
import { adminApiFetch, adminApiUpload } from '@/lib/admin-ui/api-client';
import { CATEGORY_ICON_LABELS, CATEGORY_ICON_IDS } from '@/lib/providers/category-icons';
import type { MarkerIconId } from '@/lib/providers/types';
import { extractList, toAdminCategoryRow, type AdminCategoryRow } from '@/lib/admin-ui/types';
import type { AdminCityOption } from '@/lib/admin-ui/server-data';
import { slugWarning } from '@/lib/admin-ui/form-validation';
import { canEditCategories, canDeleteCategories } from '@/lib/admin-ui/permissions';
import { ConfirmButton, FormError, FormSuccess } from './ConfirmButton';
import { EMPTY_TRANSLATIONS, TranslationsInput, type TranslationsValue } from './TranslationsInput';
import styles from './admin.module.css';

interface CategoryFormState {
  cityId: string;
  slug: string;
  name: TranslationsValue;
  icon: string;
  customIconUrl?: string;
  customIconChecksum?: string;
  customIconFile?: File;
  customIconPreview?: string;
  customIconUploadBusy?: boolean;
}

const EMPTY_FORM: CategoryFormState = {
  cityId: '',
  slug: '',
  name: EMPTY_TRANSLATIONS,
  icon: 'site',
  customIconFile: undefined,
  customIconPreview: undefined,
  customIconUploadBusy: false,
};

function buildCategoryPayload(
  form: CategoryFormState,
  isEditing: boolean,
  customIconUrl: string | undefined,
  customIconChecksum: string | undefined,
): Record<string, unknown> {
  const namePayload: Record<string, string> = {};
  if (form.name.tr.trim().length > 0) namePayload.tr = form.name.tr;
  if (form.name.en.trim().length > 0) namePayload.en = form.name.en;
  const hasCustomIcon = !!(customIconUrl || form.customIconFile || form.customIconPreview);
  const icon = hasCustomIcon && (form.icon === '' || !CATEGORY_ICON_IDS.includes(form.icon as MarkerIconId))
    ? 'site'
    : form.icon || 'site';
  return {
    ...(!isEditing ? { cityId: form.cityId } : {}),
    slug: form.slug,
    name: Object.keys(namePayload).length > 0 ? namePayload : undefined,
    icon,
    customIconUrl: customIconUrl ?? null,
    ...(customIconChecksum !== undefined && hasCustomIcon
      ? { customIconChecksum }
      : {}),
  };
}

export function CategoriesManager({ role, cities }: { role: AdminRole; cities: AdminCityOption[] }) {
  const mayEdit = canEditCategories(role);
  const mayDelete = canDeleteCategories(role);

  const [rows, setRows] = useState<AdminCategoryRow[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CategoryFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCategories = useCallback(async () => {
    setListState('loading');
    const result = await adminApiFetch<unknown>(ADMIN_API.categories);
    if (result.ok) {
      setRows(
        extractList(result.data)
          .map(toAdminCategoryRow)
          .filter((row): row is AdminCategoryRow => row !== null),
      );
      setListState('ready');
    } else {
      setRows([]);
      setListState('unavailable');
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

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

  function openEditForm(row: AdminCategoryRow) {
    setEditingId(row.id);
    setForm({
      cityId: row.cityId,
      slug: row.slug,
      name: { tr: row.nameTr, en: row.nameEn },
      icon: row.customIconUrl ? '' : row.icon,
      customIconUrl: row.customIconUrl,
      customIconFile: undefined,
      customIconPreview: undefined,
      customIconUploadBusy: false,
    });
    setFormError(null);
    setFormSuccess(null);
    setFormOpen(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setBusy(true);
    try {
      let finalCustomIconUrl: string | undefined = form.customIconUrl;
      let finalCustomIconChecksum: string | undefined = form.customIconChecksum;
      if (form.customIconFile) {
        const formData = new FormData();
        formData.append('file', form.customIconFile);
        const uploadResult = await adminApiUpload<{ iconUrl: string; iconChecksum?: string }>(
          ADMIN_API.categoryIcons,
          formData,
        );
        if (!uploadResult.ok) {
          setFormError(`Simge yüklenemedi: ${uploadResult.error.message}`);
          return;
        }
        finalCustomIconUrl = uploadResult.data?.iconUrl;
        finalCustomIconChecksum = uploadResult.data?.iconChecksum;
      }

      const payload = buildCategoryPayload(
        form,
        editingId !== null,
        finalCustomIconUrl,
        finalCustomIconChecksum,
      );

      const result = editingId
        ? await adminApiFetch<unknown>(ADMIN_API.category(editingId), {
            method: 'PATCH',
            body: payload,
          })
        : await adminApiFetch<unknown>(ADMIN_API.categories, { method: 'POST', body: payload });
      if (!result.ok) {
        const fieldInfo = result.error.fields?.map(f => `${f.field}: ${f.reason}`).join('; ') ?? '';
        setFormError(fieldInfo ? `${result.error.message} (${fieldInfo})` : result.error.message);
        return;
      }
      setFormSuccess(editingId ? 'Kategori güncellendi.' : 'Kategori oluşturuldu.');
      setFormOpen(false);
      await loadCategories();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setFormOpen(false);
    setFormError(null);
    setFormSuccess(null);
    setBusy(true);
    try {
      const result = await adminApiFetch<unknown>(ADMIN_API.category(id), {
        method: 'DELETE',
      });
      if (!result.ok) {
        const fieldInfo = result.error.fields?.map(f => `${f.field}: ${f.reason}`).join('; ') ?? '';
        setFormError(`Kategori silinemedi: ${result.error.message}${fieldInfo ? ` (${fieldInfo})` : ''}`);
        return;
      }
      setFormSuccess('Kategori silindi.');
      await loadCategories();
    } finally {
      setBusy(false);
    }
  }

  function handleIconFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      if (form.customIconPreview) URL.revokeObjectURL(form.customIconPreview);
      setForm({
        ...form,
        icon: '',
        customIconUrl: undefined,
        customIconChecksum: undefined,
        customIconFile: file,
        customIconPreview: URL.createObjectURL(file),
      });
    }
  }

  function clearCustomIcon() {
    if (form.customIconPreview) {
      URL.revokeObjectURL(form.customIconPreview);
    }
    setForm({
      ...form,
      icon: form.icon || 'site',
      customIconUrl: undefined,
      customIconFile: undefined,
      customIconPreview: undefined,
      customIconChecksum: undefined,
    });
  }

  const slugIssue = slugWarning(form.slug);
  const hasCustomIcon = !!(form.customIconFile || form.customIconPreview || form.customIconUrl);
  const uxBlocking =
    slugIssue !== null ||
    form.cityId.length === 0 ||
    form.slug.length === 0 ||
    form.name.tr.trim().length === 0;

  const cityName = (cityId: string): string =>
    cities.find((c) => c.id === cityId)?.name ?? cityId.slice(0, 8);

  const iconDisplay = (icon: string, customIconUrl?: string): React.ReactNode => {
    if (customIconUrl) {
      return (
        <span className={styles.iconInline}>
          <img src={customIconUrl} alt="" width={24} height={24} className={styles.iconThumb} />
          Özel
        </span>
      );
    }
    const label = CATEGORY_ICON_LABELS[icon as MarkerIconId];
    return label ?? `🏷️ ${icon}`;
  };

  return (
    <section aria-labelledby="categories-title">
      <h1 className={styles.pageTitle} id="categories-title">
        Kategoriler
      </h1>
      <p className={styles.pageDesc}>
        SiteCategory yönetimi. Kategoriler eser formunda seçilebilir.
      </p>

      {listState === 'unavailable' ? (
        <div className={`${styles.notice} ${styles.noticeInfo}`}>
          Kategori listesi API&apos;sine şu anda ulaşılamıyor.
        </div>
      ) : null}

      <div className={styles.actions}>
        {mayEdit ? (
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={openCreateForm}>
            Yeni Kategori
          </button>
        ) : null}
        <button type="button" className={styles.btn} onClick={() => void loadCategories()}>
          Yenile
        </button>
      </div>

      {formOpen ? (
        <form className={styles.form} onSubmit={handleSubmit}>
          <h2 className={styles.formTitle}>
            {editingId ? 'Kategoriyi Düzenle' : 'Yeni Kategori'}
          </h2>

          <div className={styles.fieldRow}>
            <label htmlFor="cat-city">Şehir *</label>
            <select
              id="cat-city"
              value={form.cityId}
              onChange={(e) => setForm({ ...form, cityId: e.target.value })}
              disabled={!mayEdit || editingId !== null}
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
            <label htmlFor="cat-slug">Slug *</label>
            <input
              id="cat-slug"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              disabled={!mayEdit}
              required
            />
            {slugIssue ? <p className={styles.warning}>{slugIssue}</p> : null}
          </div>

          <TranslationsInput
            idPrefix="cat-name"
            label="Kategori Adı"
            value={form.name}
            onChange={(name) => setForm({ ...form, name })}
            required
            disabled={!mayEdit}
          />

          {/* ─── Predefined icon grid (disabled when custom icon is active) ─── */}
          <div className={styles.fieldRow}>
            <label>Simge {hasCustomIcon ? null : '*'}</label>
            <p className={styles.fieldHint}>
              {hasCustomIcon
                ? 'Özel simge yüklendi. Ön tanımlı simge seçmek için önce özel simgeyi kaldırın.'
                : 'Ön tanımlı bir simge seçin veya aşağıdan özel simge yükleyin.'}
            </p>
            <div className={styles.iconGrid} role="radiogroup" aria-label="Kategori simgesi">
              {CATEGORY_ICON_IDS.map((iconId) => (
                <button
                  key={iconId}
                  type="button"
                  role="radio"
                  aria-checked={!hasCustomIcon && form.icon === iconId}
                  className={`${styles.iconOption} ${!hasCustomIcon && form.icon === iconId ? styles.iconOptionSelected : ''}`}
                  onClick={() => {
                    if (form.customIconPreview) URL.revokeObjectURL(form.customIconPreview);
                    setForm({
                      ...form,
                      icon: iconId,
                      customIconUrl: undefined,
                      customIconFile: undefined,
                      customIconPreview: undefined,
                      customIconChecksum: undefined,
                    });
                  }}
                  disabled={!mayEdit || hasCustomIcon}
                >
                  <span className={styles.iconEmoji}>{CATEGORY_ICON_LABELS[iconId].split(' ')[0]}</span>
                  <span>{CATEGORY_ICON_LABELS[iconId]}</span>
                </button>
              ))}
            </div>
          </div>

          {/* ─── Custom icon upload (mutually exclusive with predefined icons) ─── */}
          <div className={styles.fieldRow}>
            <label>Özel Simge {hasCustomIcon ? '🖼️' : ''}</label>
            <p className={styles.fieldHint}>
              PNG, JPEG veya WebP. Maksimum 128×128 piksel, 512 KB. Önerilen boyut: 48×48 piksel.
              {hasCustomIcon
                ? ' Ön tanımlı simgeler devre dışı.'
                : ' Ön tanımlı simge seçiliyken özel yükleme yapılamaz.'}
            </p>

            {(form.customIconPreview || form.customIconUrl) && (
              <div className={styles.customIconPreview}>
                <img
                  src={form.customIconPreview ?? form.customIconUrl ?? ''}
                  alt=""
                  width={48}
                  height={48}
                  className={styles.iconPreviewImg}
                />
                {mayEdit ? (
                  <button type="button" className={styles.btn} onClick={clearCustomIcon}>
                    Simgeyi Kaldır
                  </button>
                ) : null}
              </div>
            )}

            {mayEdit ? (
              <input
                type="file"
                id="cat-custom-icon"
                accept=".png,.jpg,.jpeg,.webp"
                onChange={handleIconFileChange}
                disabled={!mayEdit}
              />
            ) : null}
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
            <th>Simge</th>
            <th>Şehir</th>
            <th>İşlemler</th>
          </tr>
        </thead>
        <tbody>
          {listState === 'loading' ? (
            <tr>
              <td colSpan={5} className={styles.muted}>
                Yükleniyor…
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={5} className={styles.muted}>
                Kayıt yok.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.slug}</td>
                <td>{iconDisplay(row.icon, row.customIconUrl)}</td>
                <td>{cityName(row.cityId)}</td>
                <td>
                  <span className={styles.actions}>
                    {mayEdit ? (
                      <button type="button" className={styles.btn} onClick={() => openEditForm(row)}>
                        Düzenle
                      </button>
                    ) : null}
                    {mayDelete ? (
                      <ConfirmButton
                        label="Sil"
                        danger
                        confirmMessage="Bu kategori silinsin mi? İlişkili eserler etkilenmez."
                        action={() => adminApiFetch(ADMIN_API.category(row.id), { method: 'DELETE' })}
                        onDone={() => void loadCategories()}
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