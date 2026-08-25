import { describe, expect, it, vi } from 'vitest';
import { createWebAudioProvider } from '@/lib/providers/audio/web';
import type { AudioPlaybackState } from '@/lib/providers/types';

/**
 * AudioProvider web adapter testleri (spec §10.6; §21.8).
 * State machine: idle→loading→playing→paused/stopped; error yolları.
 */

type Listener = (event: { type: string }) => void;

function fakeAudioElement() {
  const listeners = new Map<string, Set<Listener>>();
  const element = {
    src: '',
    crossOrigin: null,
    preload: '',
    currentTime: 0,
    duration: Number.NaN,
    volume: 1,
    paused: true,
    play: vi.fn(async () => {
      element.paused = false;
    }),
    pause: vi.fn(() => {
      element.paused = true;
    }),
    load: vi.fn(),
    addEventListener: vi.fn((_type: string, listener: Listener) => {
      if (!listeners.has(_type)) listeners.set(_type, new Set());
      listeners.get(_type)!.add(listener);
    }),
    removeEventListener: vi.fn(),
    removeAttribute: vi.fn(),
    emit(type: string) {
      for (const listener of listeners.get(type) ?? []) listener({ type });
    },
  };
  return element;
}

const TRACK = {
  id: 'a1',
  url: 'https://cdn.example.com/audio/track.mp3' as `https://${string}`,
  lang: 'tr' as const,
};

describe('createWebAudioProvider', () => {
  it('happy path: load → play → playing state akışı', async () => {
    const element = fakeAudioElement();
    const provider = createWebAudioProvider(() => element as unknown as HTMLAudioElement);
    const handle = await provider.load(TRACK);

    const states: AudioPlaybackState[] = [];
    handle.onStateChange((s) => states.push(s));

    expect(handle.getState()).toBe('idle');
    await handle.play();
    expect(handle.getState()).toBe('loading');
    element.emit('playing');
    expect(handle.getState()).toBe('playing');
    expect(states).toEqual(['loading', 'playing']);
  });

  it('pause → paused; stop → currentTime 0 + stopped', async () => {
    const element = fakeAudioElement();
    const provider = createWebAudioProvider(() => element as unknown as HTMLAudioElement);
    const handle = await provider.load(TRACK);
    await handle.play();
    element.emit('playing');

    element.currentTime = 30;
    handle.pause();
    element.emit('pause');
    expect(handle.getState()).toBe('paused');

    handle.stop();
    element.emit('pause'); // stop() pause tetikler
    expect(handle.getState()).toBe('stopped');
    expect(element.currentTime).toBe(0);
  });

  it('error event → error state (crash YOK)', async () => {
    const element = fakeAudioElement();
    const provider = createWebAudioProvider(() => element as unknown as HTMLAudioElement);
    const handle = await provider.load(TRACK);
    element.emit('error');
    expect(handle.getState()).toBe('error');
  });

  it('play reddi (autoplay policy) → error + throw', async () => {
    const element = fakeAudioElement();
    element.play.mockRejectedValue(new DOMException('blocked', 'NotAllowedError'));
    const provider = createWebAudioProvider(() => element as unknown as HTMLAudioElement);
    const handle = await provider.load(TRACK);
    await expect(handle.play()).rejects.toThrow('audio: playback rejected');
    expect(handle.getState()).toBe('error');
  });

  it('http URL reddedilir (https zorunlu — fail-closed)', async () => {
    const provider = createWebAudioProvider(() => fakeAudioElement() as unknown as HTMLAudioElement);
    await expect(
      provider.load({ ...TRACK, url: 'http://cdn.example.com/audio.mp3' }),
    ).rejects.toThrow('https');
  });

  it('setVolume 0..1 clamp; seekTo süre ile sınırlı', async () => {
    const element = fakeAudioElement();
    element.duration = 120;
    const provider = createWebAudioProvider(() => element as unknown as HTMLAudioElement);
    const handle = await provider.load(TRACK);

    handle.setVolume(5);
    expect(element.volume).toBe(1);
    handle.setVolume(-2);
    expect(element.volume).toBe(0);

    handle.seekTo(999);
    expect(element.currentTime).toBe(120);
    handle.seekTo(-5); // negatif istek yok sayılır (defensive)
    expect(element.currentTime).toBe(120);
  });

  it('destroy: kaynak serbest + sonraki kullanım hata verir', async () => {
    const element = fakeAudioElement();
    const provider = createWebAudioProvider(() => element as unknown as HTMLAudioElement);
    const handle = await provider.load(TRACK);
    handle.destroy();
    expect(element.removeAttribute).toHaveBeenCalledWith('src');
    expect(element.load).toHaveBeenCalled();
    await expect(handle.play()).rejects.toThrow('destroyed');
  });
});
