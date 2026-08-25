import type { LanguageCode } from '@/lib/providers/types';
import { Model3DViewer } from '@/components/model3d/Model3DViewer';

/**
 * 3D model yuvası — BOUNDARY (spec §10.5, §11.2, §15.2).
 *
 * Faz 6: `models` verilirse (published + CLEAN modeller — server'dan) yuva
 * sandboxed Model3DViewer'ı gösterir. GLB URL'leri yalnız CDN allowlist'ten
 * (Model3DViewer içinde ikinci kez filtrelenir; adapter üçüncü katmandır).
 */
export interface Model3DSlotModel {
  readonly id: string;
  readonly name: string;
  readonly glbUrl: string;
  readonly posterUrl: string;
  readonly fileChecksum: string;
  readonly posterFileChecksum?: string | null;
  readonly lowGlbUrl?: string;
  readonly lowModelFileChecksum?: string | null;
}

export function Model3DSlot({
  modelCount,
  lang,
  models,
}: {
  modelCount: number;
  lang: 'tr' | 'en';
  models?: readonly Model3DSlotModel[];
}) {
  const first = models?.find((model) => model.glbUrl);

  if (first) {
    return (
      <Model3DViewer
        glbUrl={first.glbUrl}
        fileChecksum={first.fileChecksum}
        posterUrl={first.posterUrl}
        posterChecksum={first.posterFileChecksum}
        lang={lang}
      />
    );
  }

  const label =
    lang === 'en'
      ? modelCount > 0
        ? `3D model available (${modelCount})`
        : '3D model'
      : modelCount > 0
        ? `3D model mevcut (${modelCount})`
        : '3D model';
  return (
    <section aria-label={label} data-model3d-slot="" className="model3d-slot-placeholder">
      <p>{label}</p>
    </section>
  );
}
