import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  publishedAudiosWhere,
  publishedCityWhere,
  publishedMapModelsWhere,
  publishedPlacesWhere,
  publishedRoutesWhere,
  publishedScope,
  publishedSiteModelsWhere,
  publishedSitesWhere,
} from '../published';

describe('published where-helper (spec §8.1, §21.3; Architect risk #3)', () => {
  it('publishedScope: site için published + soft-delete yok', () => {
    expect(publishedScope()).toEqual({ published: true, deletedAt: null });
  });

  it('publishedCityWhere: yalnız published şehir', () => {
    expect(publishedCityWhere()).toEqual({ published: true });
  });

  it('city-scoped where: üst şehir published zorunluluğu her varyantta var', () => {
    expect(publishedSitesWhere('city-1')).toEqual({
      published: true,
      deletedAt: null,
      cityId: 'city-1',
      city: { published: true },
    });
    expect(publishedMapModelsWhere('city-1')).toMatchObject({ city: { published: true } });
    expect(publishedRoutesWhere('city-1')).toMatchObject({ city: { published: true } });
    expect(publishedPlacesWhere('city-1')).toMatchObject({ city: { published: true } });
    expect(publishedAudiosWhere()).toMatchObject({ city: { published: true } });
  });

  it('extra koşullar AND olarak birleşir (bbox vb.)', () => {
    const where = publishedSitesWhere('city-1', {
      lat: { gte: 40.4, lte: 40.6 },
    });
    expect(where).toMatchObject({
      published: true,
      deletedAt: null,
      cityId: 'city-1',
      city: { published: true },
      lat: { gte: 40.4, lte: 40.6 },
    });
  });

  it('cityId opsiyonel: tüm şehirlerde arama yalnız published şehirlerde', () => {
    const where = publishedSitesWhere(undefined);
    expect(where).toMatchObject({
      published: true,
      deletedAt: null,
      city: { published: true },
    });
    expect('cityId' in where && where.cityId !== undefined).toBe(false);
  });

  // ───────────── F-3: APPROVED + malwareScanStatus CLEAN savunma derinliği ─────────────

  // §7.2 + §10.4: publish-gate APPROVED ve CLEAN olmadan publish'e izin
  // vermez; sorgu katmanı da iki eşitlik filtresini uygular — yani
  // PENDING/INFECTED/ERROR + published:true kalıntı kayıtlar where tarafından
  // ELENİR.
  it('F-3: yalnızca APPROVED + CLEAN MapModel3D kaydı public gate eşleşir', () => {
    const where = publishedMapModelsWhere('city-1');
    expect(where).toMatchObject({
      published: true,
      malwareScanStatus: 'CLEAN',
      moderationStatus: 'APPROVED',
      cityId: 'city-1',
      city: { published: true },
    });
    // Eşitlik filtreleri: PENDING moderation veya INFECTED scan kaydı eşleşmez.
    expect(where.moderationStatus).not.toBe('PENDING');
    expect(where.moderationStatus).toBe('APPROVED');
    expect(where.malwareScanStatus).not.toBe('INFECTED');
    expect(where.malwareScanStatus).toBe('CLEAN');
  });

  it('F-3: yalnızca APPROVED + CLEAN SiteModel kaydı public gate eşleşir', () => {
    const where = publishedSiteModelsWhere('site-1');
    expect(where).toMatchObject({
      published: true,
      malwareScanStatus: 'CLEAN',
      moderationStatus: 'APPROVED',
      siteId: 'site-1',
      site: { published: true, deletedAt: null },
    });
    expect(where.moderationStatus).not.toBe('PENDING');
    expect(where.moderationStatus).toBe('APPROVED');
    expect(where.malwareScanStatus).toBe('CLEAN');
  });

  it('F-3: yalnızca APPROVED + CLEAN Audio kaydı public gate eşleşir', () => {
    const where = publishedAudiosWhere();
    expect(where).toMatchObject({
      published: true,
      malwareScanStatus: 'CLEAN',
      moderationStatus: 'APPROVED',
      city: { published: true },
    });
    expect(where.moderationStatus).not.toBe('PENDING');
    expect(where.moderationStatus).toBe('APPROVED');
    expect(where.malwareScanStatus).not.toBe('INFECTED');
    expect(where.malwareScanStatus).toBe('CLEAN');
  });

  it('F-3: extra koşullar APPROVED + CLEAN filtrelerini KORUR (üzerine yazılmaz)', () => {
    const where = publishedMapModelsWhere('city-1', {
      category: 'city_wall',
      published: false,
      malwareScanStatus: 'INFECTED',
      moderationStatus: 'PENDING',
    });
    expect(where).toMatchObject({
      published: true,
      malwareScanStatus: 'CLEAN',
      moderationStatus: 'APPROVED',
      category: 'city_wall',
    });
  });
});

// ─────────────────── Statik regression guard (güvenlik incelemesi M-4) ───────────────────

/**
 * src/ altında `published: true` içeren YEREL where kopyası YASAK
 * (AGENTS.md §4; Architect risk #3). Kanonik dosya (lib/db/published.ts)
 * ve test dosyaları hariç hiçbir .ts/.tsx dosyası bu literal'i içeremez —
 * içerirse bu test başarısız olur ve kanonik helper'a yönlendirir.
 */
describe('published where — kanonik tek kaynak guard', () => {
  const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
  const PROJECT_ROOT = join(TEST_DIR, '..', '..', '..', '..');
  const SRC_DIR = join(PROJECT_ROOT, 'src');
  const CANONICAL_FILE = join('src', 'lib', 'db', 'published.ts');

  function collectTsFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry === '__tests__' || entry === 'node_modules') continue;
        files.push(...collectTsFiles(full));
      } else if (/\.(ts|tsx)$/.test(entry)) {
        files.push(full);
      }
    }
    return files;
  }

  it('src/ altında yerel "published: true" where kopyası yok (kanonik hariç)', () => {
    const offenders: string[] = [];
    for (const file of collectTsFiles(SRC_DIR)) {
      const rel = relative(PROJECT_ROOT, file);
      if (rel === CANONICAL_FILE) continue;
      const content = readFileSync(file, 'utf8');
      if (content.includes('published: true')) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });
});
