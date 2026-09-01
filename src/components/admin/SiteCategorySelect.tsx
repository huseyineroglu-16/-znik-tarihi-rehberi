'use client';

import { useEffect, useState } from 'react';
import { ADMIN_API } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import { extractList, toAdminCategoryRow, type AdminCategoryRow } from '@/lib/admin-ui/types';
import { CATEGORY_ICON_LABELS } from '@/lib/providers/category-icons';
import type { MarkerIconId } from '@/lib/providers/types';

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
    return () => { cancelled = true; };
  }, [cityId]);

  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled || loading}
      required={required}
    >
      <option value="">{loading ? 'Yükleniyor…' : error ? 'Hata oluştu' : 'Seçin…'}</option>
      {categories.map((cat) => (
        <option key={cat.id} value={cat.slug}>
          {cat.customIconUrl
            ? `🖼️ ${cat.name}`
            : `${CATEGORY_ICON_LABELS[cat.icon as MarkerIconId]?.split(' ')[0] ?? ''} ${cat.name}`}
        </option>
      ))}
      <option value="__other__">Diğer (serbest metin)</option>
    </select>
  );
}