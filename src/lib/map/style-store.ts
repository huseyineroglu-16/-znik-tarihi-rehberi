/**
 * MapStyleStore — Harita stili değiştirme işlemi için paylaşılan store.
 *
 * Amaç: MapView (harita handle'ına sahip) ile CityQuickActions (UI butonu)
 * arasında prop drilling olmadan iletişim sağlamak.
 *
 * Pattern:
 *  - MapView mount olduğunda `registerSetStyle(fn)` ile handle.setStyle
 *    fonksiyonunu store'a kaydeder; unmount'ta temizler.
 *  - CityQuickActions butonuna tıklandığında `cycleStyle()` çağırır:
 *    stili döndürür, kayıtlı action fonksiyonunu tetikler.
 *
 * Güvenlik (spec §11.1, §9.4):
 *  - Stil URL'si yalnızca adapter'daki SABİT STYLE_URLS kaydından lookup
 *    edilir (style-store dış girdi/styleId dışı parametre ALMAZ).
 *  - Action fonksiyonu null ise cycleStyle sessiz kalır (fail-safe).
 */
import type { MapStyleId } from '@/lib/providers/types';

type StyleSetter = (styleId: MapStyleId) => void;

const STYLE_CYCLE: readonly MapStyleId[] = ['standard', 'satellite', 'night'];

let currentStyle: MapStyleId = 'standard';
let setStyleAction: StyleSetter | null = null;
const styleListeners = new Set<() => void>();

function notifyStyleListeners(): void {
  for (const listener of styleListeners) {
    listener();
  }
}

/** React useSyncExternalStore aboneliği için stil değişikliği dinleyicisi. */
export function subscribeStyle(listener: () => void): () => void {
  styleListeners.add(listener);
  return () => {
    styleListeners.delete(listener);
  };
}

/**
 * MapView mount olduğunda handle.setStyle fonksiyonunu kaydeder.
 * Unmount'ta temizlemek için null gönderilir.
 */
export function registerSetStyle(fn: StyleSetter | null): void {
  setStyleAction = fn;
}

/** Mevcut stili döndürür (UI buton ikonu için). */
export function getCurrentStyle(): MapStyleId {
  return currentStyle;
}

/**
 * Stili cycle sırasında bir adım ilerletir:
 * standard → satellite → night → standard
 */
export function cycleStyle(): MapStyleId {
  const idx = STYLE_CYCLE.indexOf(currentStyle);
  currentStyle = STYLE_CYCLE[(idx + 1) % STYLE_CYCLE.length]!;
  setStyleAction?.(currentStyle);
  notifyStyleListeners();
  return currentStyle;
}

/**
 * Doğrudan belirli bir stile geçer (dropdown menüden seçim için).
 * Bilinmeyen styleId → no-op (fail-safe).
 */
export function setStyle(styleId: MapStyleId): void {
  if (!STYLE_CYCLE.includes(styleId)) return;
  currentStyle = styleId;
  setStyleAction?.(styleId);
  notifyStyleListeners();
}