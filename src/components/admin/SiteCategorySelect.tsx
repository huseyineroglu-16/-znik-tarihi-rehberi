'use client';

import { useEffect, useState } from 'react';
import { ADMIN_API } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import { extractList, toAdminCategoryRow, type AdminCategoryRow } from '@/lib/admin-ui/types';
import { CATEGORY_ICON_LABELS } from '@/lib/providers/category-icons';
import type { MarkerIconId } from '@/lib/providers/types';

const CUSTOM_SENTINEL = '__other__';

export function SiteCategorySelect({
  cityId,
  value,
  onChange,
  disabled = false,
  required = false,
}: {
  cityId: string;
  value: string;
  onChange: (category: string) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  const [categories, setCategories] = useState<AdminCategoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [customMode, setCustomMode] = useState(false);

  useEffect(() => {
    if (!cityId) {
      setCategories([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(false);
    adminApiFetch<unknown>(`${ADMIN_API.categories}?cityId=${encodeURIComponent(cityId)}`)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setCategories(
            extractList(result.data)
              .map(toAdminCategoryRow)
              .filter((row): row is AdminCategoryRow => row !== null),
          );
        } else {
          setError(true);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cityId]);

  const matchesKnownCategory = categories.some((cat) => cat.slug === value);
  const showCustomInput =
    customMode || (value.length > 0 && !loading && categories.length > 0 && !matchesKnownCategory);
  const selectValue = showCustomInput ? CUSTOM_SENTINEL : value;

  return (
    <>
      <select
        value={selectValue}
        onChange={(e) => {
          const next = e.target.value;
          if (next === CUSTOM_SENTINEL) {
            setCustomMode(true);
            onChange('');
          } else {
            setCustomMode(false);
            onChange(next);
          }
        }}
        disabled={disabled || loading}
        required={required && !showCustomInput}
      >
        <option value="">{loading ? 'Yükleniyor…' : error ? 'Hata oluştu' : 'Seçin…'}</option>
        {categories.map((cat) => (
          <option key={cat.id} value={cat.slug}>
            {cat.customIconUrl
              ? `🖼️ ${cat.name}`
              : `${CATEGORY_ICON_LABELS[cat.icon as MarkerIconId]?.split(' ')[0] ?? ''} ${cat.name}`}
          </option>
        ))}
        <option value={CUSTOM_SENTINEL}>Diğer (serbest metin)</option>
      </select>
      {showCustomInput ? (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Kategori slug (ör. hamam)"
          disabled={disabled}
          required={required}
          maxLength={50}
        />
      ) : null}
    </>
  );
}
