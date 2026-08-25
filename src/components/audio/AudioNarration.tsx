'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AudioPlaybackState,
  AudioTrackRef,
  LanguageCode,
} from '@/lib/providers/types';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n/languages';

/**
 * AudioNarration — AudioProvider soyutlaması arkasında sesli rehber (spec
 * §10.6, §15.2). public-web eser detay kabuğuna gömülür.
 *
 * Güvenlik:
 *  - Dil seçimi YALNIZ whitelist (SUPPORTED_LANGUAGES — kanonik i18n).
 *  - Ses URL'leri yalnız CDN allowlist'ten (kanonik isAllowedCdnUrl);
 *    allowlist dışı kayıt oynatıcıya GİRMEZ (savunma derinliği; CSP
 *    media-src ikinci katmandır).
 *  - Transcript/başlık React escaping ile render edilir — XSS yüzeyi yok
 *    (spec §10.6 "transcript XSS'e karşı temizlenir").
 *  - Bileşen browser API'sine DOKUNMAZ; her şey AudioProvider arkasında.
 */

export interface NarrationTrack
  extends Pick<AudioTrackRef, 'id' | 'url' | 'lang' | 'durationSec'> {
  readonly title: string;
  readonly transcript?: string;
}

interface AudioNarrationProps {
  readonly tracks: readonly NarrationTrack[];
  readonly lang: LanguageCode;
}

function formatMinutes(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function AudioNarration({ tracks, lang }: AudioNarrationProps) {
  // CDN allowlist filtresi (kanonik yardımcı — kopya değil).
  const [allowed, setAllowed] = useState<readonly NarrationTrack[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { isAllowedCdnUrl } = await import('@/lib/seo/cdn-assets');
      if (!cancelled) setAllowed(tracks.filter((t) => isAllowedCdnUrl(t.url)));
    })();
    return () => {
      cancelled = true;
    };
  }, [tracks]);

  const availableLangs = useMemo(
    () =>
      SUPPORTED_LANGUAGES.filter((code) =>
        allowed.some((track) => track.lang === code),
      ),
    [allowed],
  );

  const [selectedLang, setSelectedLang] = useState<LanguageCode | null>(null);
  const effectiveLang = useMemo<LanguageCode | null>(() => {
    if (selectedLang && availableLangs.includes(selectedLang)) return selectedLang;
    if (availableLangs.includes(lang)) return lang;
    return availableLangs[0] ?? null;
  }, [selectedLang, availableLangs, lang]);

  const langTracks = useMemo(
    () => (effectiveLang ? allowed.filter((t) => t.lang === effectiveLang) : []),
    [allowed, effectiveLang],
  );

  const [trackId, setTrackId] = useState<string | null>(null);
  const track = langTracks.find((t) => t.id === trackId) ?? langTracks[0] ?? null;

  const [playbackState, setPlaybackState] = useState<AudioPlaybackState>('idle');
  const [volume, setVolume] = useState(0.9);
  const [duration, setDuration] = useState<number | null>(null);
  const handleRef = useRef<{
    play: () => Promise<void>;
    pause: () => void;
    stop: () => void;
    seekTo: (s: number) => void;
    setVolume: (v: number) => void;
    destroy: () => void;
    onStateChange: (h: (s: AudioPlaybackState) => void) => () => void;
  } | null>(null);

  // Parça değişiminde handle'ı yeniden kur.
  useEffect(() => {
    let disposed = false;
    handleRef.current?.destroy();
    handleRef.current = null;
    setPlaybackState('idle');
    setDuration(track?.durationSec ?? null);
    if (!track) return;

    void (async () => {
      try {
        const { getProviderRegistry } = await import('@/lib/providers/registry');
        if (disposed) return;
        const audio = getProviderRegistry().audio;
        const handle = await audio.load({
          id: track.id,
          url: track.url,
          lang: track.lang,
          ...(track.durationSec !== undefined ? { durationSec: track.durationSec } : {}),
        });
        if (disposed) {
          handle.destroy();
          return;
        }
        handleRef.current = handle;
        handle.setVolume(volume);
        handle.onStateChange(setPlaybackState);
      } catch {
        if (!disposed) setPlaybackState('error');
      }
    })();

    return () => {
      disposed = true;
      handleRef.current?.destroy();
      handleRef.current = null;
    };
    // volume bilinçli olarak bağımlılık dışı: handle kurulurken uygulanır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  // Ses seviyesi değişimini aktif handle'a uygula.
  useEffect(() => {
    handleRef.current?.setVolume(volume);
  }, [volume]);

  if (allowed.length === 0) {
    return (
      <section aria-label={lang === 'en' ? 'Audio guide' : 'Sesli rehber'} data-audio-panel="">
        <p>
          {lang === 'en'
            ? 'Audio guide is not available for this site yet.'
            : 'Bu eser için sesli rehber henüz mevcut değil.'}
        </p>
      </section>
    );
  }

  const labels =
    lang === 'en'
      ? {
          title: 'Audio guide',
          language: 'Language',
          track: 'Track',
          play: 'Play',
          pause: 'Pause',
          stop: 'Stop',
          volume: 'Volume',
          transcript: 'Transcript',
          error: 'Playback is unavailable right now.',
          loading: 'Loading audio…',
        }
      : {
          title: 'Sesli rehber',
          language: 'Dil',
          track: 'Kayıt',
          play: 'Oynat',
          pause: 'Duraklat',
          stop: 'Durdur',
          volume: 'Ses',
          transcript: 'Metin',
          error: 'Oynatma şu anda kullanılamıyor.',
          loading: 'Ses yükleniyor…',
        };

  return (
    <section aria-label={labels.title} data-audio-panel="" className="audio-narration">
      <h2>{labels.title}</h2>

      {availableLangs.length > 1 ? (
        <div role="group" aria-label={labels.language}>
          {availableLangs.map((code) => (
            <label key={code}>
              <input
                type="radio"
                name={`audio-lang-${track?.id ?? 'x'}`}
                value={code}
                checked={effectiveLang === code}
                onChange={() => {
                  setSelectedLang(code);
                  setTrackId(null);
                }}
              />
              {code.toUpperCase()}
            </label>
          ))}
        </div>
      ) : null}

      {langTracks.length > 1 ? (
        <label>
          {labels.track}
          <select
            value={track?.id ?? ''}
            onChange={(event) => setTrackId(event.target.value)}
          >
            {langTracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
                {t.durationSec ? ` (${formatMinutes(t.durationSec)})` : ''}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {track ? (
        <div className="audio-narration__controls">
          {playbackState === 'playing' ? (
            <button type="button" onClick={() => handleRef.current?.pause()}>
              ⏸ {labels.pause}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleRef.current?.play().catch(() => undefined)}
            >
              ▶ {labels.play}
            </button>
          )}
          <button type="button" onClick={() => handleRef.current?.stop()}>
            ⏹ {labels.stop}
          </button>
          <label>
            {labels.volume}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(event) => setVolume(Number(event.target.value))}
            />
          </label>
          <span aria-live="polite">
            {playbackState === 'error'
              ? labels.error
              : playbackState === 'loading'
                ? labels.loading
                : duration
                  ? `~${formatMinutes(duration)}`
                  : ''}
          </span>
        </div>
      ) : null}

      {track?.transcript ? (
        <details>
          <summary>{labels.transcript}</summary>
          {/* React escaping — transcript XSS yüzeyi yok (spec §10.6) */}
          <p>{track.transcript}</p>
        </details>
      ) : null}
    </section>
  );
}
