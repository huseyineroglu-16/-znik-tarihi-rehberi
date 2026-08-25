import type { LanguageCode } from '@/lib/providers/types';
import { AudioNarration, type NarrationTrack } from '@/components/audio/AudioNarration';

/**
 * Ses anlatım yuvası — BOUNDARY (spec §10.6, §15.2).
 *
 * Faz 6: `tracks` verilirse (published ses kayıtları — server'dan) yuva
 * AudioProvider arkasındaki AudioNarration'ı gösterir. tracks yoksa bilgilendirme
 * metni kalır (geriye dönük uyumluluk). Ses URL'leri yalnız CDN allowlist'ten
 * (bileşen içinde ikinci kez filtrelenir).
 */
export function AudioSlot({
  trackCount,
  lang,
  tracks,
}: {
  trackCount: number;
  lang: 'tr' | 'en';
  tracks?: readonly NarrationTrack[];
}) {
  if (tracks && tracks.length > 0) {
    return <AudioNarration tracks={tracks} lang={lang} />;
  }

  const label =
    lang === 'en'
      ? trackCount > 0
        ? `Audio guide available (${trackCount} tracks)`
        : 'Audio guide'
      : trackCount > 0
        ? `Sesli rehber mevcut (${trackCount} kayıt)`
        : 'Sesli rehber';
  return (
    <section aria-label={label} data-audio-slot="" className="audio-slot-placeholder">
      <p>{label}</p>
    </section>
  );
}
