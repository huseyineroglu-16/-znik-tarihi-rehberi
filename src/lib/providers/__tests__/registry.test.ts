import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createWebProviderRegistry,
  detectProviderPlatform,
  getProviderRegistry,
  resetProviderRegistryCache,
} from '@/lib/providers/registry';
import type { ProviderRegistry } from '@/lib/providers/types';

/**
 * Composition root testleri (spec §15.2–15.3).
 * Web seti tam ProviderRegistry kontratını döndürür; platform detection
 * Capacitor globalini tanır (native set Faz sonrası — güvenli web fallback).
 */

afterEach(() => {
  resetProviderRegistryCache();
  vi.unstubAllGlobals();
});

describe('registry (spec §15.2–15.3)', () => {
  it('web seti kontratın TÜM üyelerini sağlar (map..platform)', () => {
    const registry: ProviderRegistry = createWebProviderRegistry();
    for (const key of [
      'map',
      'routing',
      'search',
      'geolocation',
      'storage',
      'audio',
      'share',
      'notification',
      'analytics',
      'platform',
    ] as const) {
      expect(registry[key], `registry.${key}`).toBeDefined();
    }
    expect(registry.map.providerId).toBe('mapbox');
    expect(registry.platform.platform).toBe('web');
  });

  it('platform detection: Capacitor yok → web', () => {
    vi.stubGlobal('window', {});
    expect(detectProviderPlatform()).toBe('web');
  });

  it('platform detection: Capacitor native → capacitor (v1: güvenli web fallback)', () => {
    vi.stubGlobal('window', {
      Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' },
    });
    expect(detectProviderPlatform()).toBe('capacitor');
    // v1: capacitor seti yok → web seti döner (spec §15.3 güvenli fallback)
    const registry = getProviderRegistry();
    expect(registry.platform.platform).toBe('web');
  });

  it('getProviderRegistry tekil örnektir (cache)', () => {
    vi.stubGlobal('window', {});
    expect(getProviderRegistry()).toBe(getProviderRegistry());
    resetProviderRegistryCache();
    expect(getProviderRegistry()).not.toBe(getProviderRegistry === undefined);
  });
});
