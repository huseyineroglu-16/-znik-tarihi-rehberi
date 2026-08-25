import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWebShareProvider } from '@/lib/providers/share/web';

/**
 * ShareProvider web adapter testleri (spec §9.6 — yalnız internal canonical).
 */

const INTERNAL_ORIGIN = 'https://iznik-rehber.example.com';

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', INTERNAL_ORIGIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('createWebShareProvider (spec §9.6)', () => {
  it('NEGATİF: internal canonical OLMAYAN URL paylaşILMAZ (cancelled)', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share });
    const provider = createWebShareProvider();

    const result = await provider.share({
      title: 'X',
      text: 'Y',
      url: 'https://evil.example.com/iznik' as `https://${string}`,
    });
    expect(result).toBe('cancelled');
    expect(share).not.toHaveBeenCalled();
  });

  it('NEGATİF: javascript:/data: şemalı URL zaten kontrat dışı — runtime da reddeder', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share });
    const provider = createWebShareProvider();
    const result = await provider.share({
      title: 'X',
      text: 'Y',
      url: 'http://iznik-rehber.example.com/x' as `http://${string}`,
    });
    expect(result).toBe('cancelled'); // http (https değil) → reddedilir
    expect(share).not.toHaveBeenCalled();
  });

  it('POZİTİF: internal canonical URL → navigator.share çağrılır', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share });
    const provider = createWebShareProvider();

    const result = await provider.share({
      title: 'İznik Ayasofya',
      text: 'Keşfet',
      url: `${INTERNAL_ORIGIN}/iznik/eser/ayasofya` as `https://${string}`,
    });
    expect(result).toBe('shared');
    expect(share).toHaveBeenCalledWith({
      title: 'İznik Ayasofya',
      text: 'Keşfet',
      url: `${INTERNAL_ORIGIN}/iznik/eser/ayasofya`,
    });
  });

  it('kullanıcı iptali → cancelled; share hatası → clipboard fallback → copied', async () => {
    const url = `${INTERNAL_ORIGIN}/iznik` as `https://${string}`;

    // 1) AbortError = kullanıcı share sheet'i kapattı → cancelled (clipboard YOK)
    const abortShare = vi.fn(() => Promise.reject(new DOMException('x', 'AbortError')));
    vi.stubGlobal('navigator', { share: abortShare, clipboard: { writeText: vi.fn() } });
    const provider = createWebShareProvider();
    expect(await provider.share({ title: 't', text: 't', url })).toBe('cancelled');

    // 2) AbortError DIŞI hata → clipboard fallback
    const failingShare = vi.fn(() => Promise.reject(new DOMException('x', 'InvalidStateError')));
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share: failingShare, clipboard: { writeText } });
    const provider2 = createWebShareProvider();
    expect(await provider2.share({ title: 't', text: 't', url })).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('share yok + clipboard yok → unsupported', async () => {
    vi.stubGlobal('navigator', {});
    const provider = createWebShareProvider();
    expect(provider.isSupported()).toBe(false);
    const result = await provider.share({
      title: 't',
      text: 't',
      url: `${INTERNAL_ORIGIN}/iznik` as `https://${string}`,
    });
    expect(result).toBe('unsupported');
  });
});
