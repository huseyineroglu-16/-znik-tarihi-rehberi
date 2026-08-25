import type {
  AudioHandle,
  AudioPlaybackState,
  AudioProvider,
  AudioTrackRef,
  Unsubscribe,
} from '@/lib/providers/types';

/**
 * Web AudioProvider adapter'ı — HTML5 Audio streaming (spec §10.6, §15.2).
 *
 * Sahiplik: map-3d-pwa. `new Audio()` YALNIZCA bu dosyada kullanılır.
 *
 * Güvenlik (spec §10.6):
 *  - Streaming oynatma (tüm dosya indirilmez).
 *  - Metadata sanitize: provider medya metadata'sını ASLA DOM'a yazmaz;
 *    başlık/transcript görüntülemesi React escaping ile bileşen tarafında
 *    yapılır (transcript XSS yüzeyi yoktur).
 *  - URL yalnızca https kabul edilir (HttpUrl kontratının runtime zorlaması;
 *    http: reddedilir — fail-closed).
 *  - Ses URL'si public CDN'den gelir; bileşen katmanı CDN allowlist'i ek
 *    olarak uygular (savunma derinliği).
 */

/** Test edilebilirlik için enjeksiyon noktası (varsayılan: new Audio()). */
export type AudioElementFactory = () => HTMLAudioElement;

function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function createWebAudioProvider(
  createElement: AudioElementFactory = () => new Audio(),
): AudioProvider {
  return {
    async load(track: AudioTrackRef): Promise<AudioHandle> {
      if (!isHttpsUrl(track.url)) {
        throw new Error('audio: track url must be https');
      }

      const element = createElement();
      // preload='none' + streaming: metadata gelene kadar tam indirim YOK.
      element.preload = 'none';
      element.src = track.url;
      element.crossOrigin = 'anonymous';

      let state: AudioPlaybackState = 'idle';
      const stateHandlers = new Set<(s: AudioPlaybackState) => void>();
      let destroyed = false;

      function setState(next: AudioPlaybackState): void {
        if (destroyed || state === next) return;
        state = next;
        for (const handler of stateHandlers) handler(state);
      }

      const onPlaying = () => setState('playing');
      const onPause = () => {
        // stop() currentTime=0 ile pause tetikler; stopped korunur.
        if (state !== 'stopped') {
          setState(element.currentTime === 0 ? 'stopped' : 'paused');
        }
      };
      const onEnded = () => setState('stopped');
      const onError = () => setState('error');
      const onWaiting = () => {
        if (state === 'playing') setState('loading');
      };

      element.addEventListener('playing', onPlaying);
      element.addEventListener('pause', onPause);
      element.addEventListener('ended', onEnded);
      element.addEventListener('error', onError);
      element.addEventListener('waiting', onWaiting);

      const assertAlive = (): void => {
        if (destroyed) throw new Error('audio: handle destroyed');
      };

      return {
        async play(): Promise<void> {
          assertAlive();
          if (state !== 'playing' && state !== 'loading') setState('loading');
          try {
            await element.play();
          } catch {
            // Otomatik oynatma politikası / ağ hatası → error durumu;
            // çağıran UI güvenli fallback gösterir (crash YOK).
            setState('error');
            throw new Error('audio: playback rejected');
          }
        },

        pause(): void {
          if (destroyed) return;
          element.pause();
        },

        stop(): void {
          if (destroyed) return;
          element.pause();
          try {
            element.currentTime = 0;
          } catch {
            // seek edilemeyen akışlarda yok sayılır
          }
          setState('stopped');
        },

        seekTo(seconds: number): void {
          if (destroyed) return;
          if (!Number.isFinite(seconds) || seconds < 0) return;
          const duration = Number.isFinite(element.duration)
            ? element.duration
            : Number.POSITIVE_INFINITY;
          try {
            element.currentTime = Math.min(seconds, duration);
          } catch {
            // akış seek desteklemeyebilir
          }
        },

        setVolume(volume: number): void {
          if (destroyed) return;
          const clamped = Math.min(1, Math.max(0, volume));
          if (Number.isFinite(clamped)) element.volume = clamped;
        },

        getState(): AudioPlaybackState {
          return state;
        },

        onStateChange(handler: (s: AudioPlaybackState) => void): Unsubscribe {
          stateHandlers.add(handler);
          return () => stateHandlers.delete(handler);
        },

        destroy(): void {
          if (destroyed) return;
          destroyed = true;
          try {
            element.pause();
            element.removeEventListener('playing', onPlaying);
            element.removeEventListener('pause', onPause);
            element.removeEventListener('ended', onEnded);
            element.removeEventListener('error', onError);
            element.removeEventListener('waiting', onWaiting);
            element.removeAttribute('src');
            element.load(); // akış bağlantısını bırak
          } catch {
            // temizlik hataları yok sayılır
          }
          stateHandlers.clear();
          state = 'stopped';
        },
      };
    },
  };
}
