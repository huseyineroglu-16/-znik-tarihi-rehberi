/**
 * GET /api/admin/analytics/summary sözleşme eşlemesi — admin-frontend.
 *
 * Backend yanıtı (src/app/api/admin/analytics/summary/route.ts):
 *   {
 *     range: { days, since },
 *     cityScope: 'all' | 'accessible-cities' | <cityId>,
 *     totals: { events, uniqueVisitors },        // PII'sız toplamlar
 *     byEventName: [{ event, count }, ...],      // kanonik event adları
 *     sponsor: { events, byEvent: [...] }
 *   }
 *
 * Event adları KANONİK whitelist'ten gelir (src/lib/api/analytics-events.ts
 * — backend-api sahipliği); bu modül yalnızca görüntüleme ETİKETLERİ
 * tanımlar, ikinci bir event listesi YARATMAZ (AGENTS.md §4 yeniden
 * kullanım kuralı). Bilinmeyen event adı güvenli şekilde ham adıyla
 * gösterilir (fail-safe; sunucu zaten whitelist dışı event YAZMAZ).
 *
 * ⚠ PII KURALI (§16.4): özet yalnızca sayılardır; anonymousId DEĞERLERİ,
 * IP, kullanıcı adı vb. bu eşlemede ASLA aranmaz/render edilmez.
 */

import { SPONSOR_EVENT_NAMES } from '@/lib/api/analytics-events';

/** Dashboard metrik kartı (düz metin — React escape, HTML YOK). */
export interface AnalyticsCard {
  key: string;
  label: string;
  value: string;
}

/** Kanonik event adları → ekran etiketleri (analytics-events.ts birebir). */
const EVENT_LABELS: Record<string, string> = {
  page_view: 'Sayfa Görüntüleme',
  site_viewed: 'Eser Görüntüleme',
  audio_played: 'Ses Dinleme',
  route_viewed: 'Rota Görüntüleme',
  qr_scanned: 'QR Tarama',
  offline_package_downloaded: 'Offline İndirme',
  sponsor_viewed: 'Sponsor Gösterim',
  sponsor_clicked: 'Sponsor Tıklama',
  sponsor_call_clicked: 'Sponsor Arama',
  sponsor_route_added: 'Sponsor Rotaya Ekleme',
  sponsor_place_opened: 'Sponsor Mekan Açma',
};

const SPONSOR_EVENT_SET: ReadonlySet<string> = new Set<string>(SPONSOR_EVENT_NAMES);

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Analytics özet gövdesini güvenli metrik kartlarına çevirir.
 * Alan eksik/ters-tipliyse o kart OLUŞMAZ (savunmacı okuma); hiç kart
 * çıkmazsa ekran "kullanılamıyor" durumuna düşer.
 */
export function analyticsSummaryToCards(payload: unknown): AnalyticsCard[] {
  if (payload === null || typeof payload !== 'object') return [];
  const record = payload as Record<string, unknown>;

  const cards: AnalyticsCard[] = [];

  // ---- totals (PII'sız toplamlar) ----
  const totals =
    record.totals !== null && typeof record.totals === 'object'
      ? (record.totals as Record<string, unknown>)
      : null;
  if (totals !== null) {
    const events = finiteNumber(totals.events);
    if (events !== null) {
      cards.push({ key: 'totals.events', label: 'Toplam Olay', value: String(events) });
    }
    const uniqueVisitors = finiteNumber(totals.uniqueVisitors);
    if (uniqueVisitors !== null) {
      cards.push({
        key: 'totals.uniqueVisitors',
        label: 'Tekil Ziyaretçi',
        value: String(uniqueVisitors),
      });
    }
  }

  // ---- byEventName (kanonik event adları; sponsor etiketli) ----
  if (Array.isArray(record.byEventName)) {
    for (const entry of record.byEventName) {
      if (entry === null || typeof entry !== 'object') continue;
      const row = entry as Record<string, unknown>;
      const event = typeof row.event === 'string' ? row.event : '';
      const count = finiteNumber(row.count);
      if (event.length === 0 || count === null) continue;
      const label = EVENT_LABELS[event] ?? event;
      cards.push({
        key: `event.${event}`,
        label: SPONSOR_EVENT_SET.has(event) ? `${label} (sponsor)` : label,
        value: String(count),
      });
    }
  }

  return cards;
}
