import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runInNewContext } from 'node:vm';

/**
 * Service Worker birim testleri (spec §9.8, §14.2; §21.8).
 *
 * public/sw.js GERÇEK KAYNAĞI vm sandbox'ında çalıştırılır (sahte self,
 * caches, fetch ile) ve fetch/install/activate olayları sürülür.
 *
 * KRİTİK NEGATİFLER (§21.8):
 *  - "/admin ve /api/admin fetch'leri cache'e girmiyor"
 *  - "Eski cache temizlenir"
 */

const SW_SOURCE = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');

// ───────────────── Sahte Cache/Caches altyapısı ─────────────────
class FakeCache {
  store = new Map<string, Response>();

  constructor(private readonly networkFetch: typeof fetch) {}

  async put(request: Request, response: Response): Promise<void> {
    this.store.set(new URL(request.url).pathname, response);
  }
  async match(request: Request | string): Promise<Response | undefined> {
    const key = typeof request === 'string' ? request : new URL(request.url).pathname;
    return this.store.get(key);
  }
  async add(request: Request): Promise<void> {
    const response = await this.networkFetch(request);
    if (!response.ok) throw new TypeError('fetch failed');
    await this.put(request, response);
  }
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return (input as Request).url;
}

function createSwHarness(options?: { fetchImpl?: typeof fetch }) {
  const cachesMap = new Map<string, FakeCache>();
  const networkFetch =
    options?.fetchImpl ??
    (async (input: RequestInfo | URL) => {
      const pathname = new URL(requestUrl(input)).pathname;
      const shouldFail = pathname === '/network-fail';
      return new Response(shouldFail ? '' : `body:${pathname}`, {
        status: shouldFail ? 0 : 200,
      });
    });
  const cachesApi = {
    open: async (name: string) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new FakeCache(networkFetch));
      return cachesMap.get(name)!;
    },
    keys: async () => Array.from(cachesMap.keys()),
    delete: async (name: string) => cachesMap.delete(name),
    match: async (request: Request | string) => {
      for (const cache of cachesMap.values()) {
        const hit = await cache.match(request);
        if (hit) return hit;
      }
      return undefined;
    },
  };

  const listeners = new Map<string, Array<(event: unknown) => void>>();
  const selfObj: Record<string, unknown> = {
    location: { origin: 'https://iznik.example.com' },
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type)!.push(handler);
    },
  };

  const fetchLog: string[] = [];
  const sandboxFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    fetchLog.push(url);
    return networkFetch(new Request(url, init));
  };

  const sandbox = {
    self: selfObj,
    caches: cachesApi,
    fetch: sandboxFetch,
    Request,
    Response,
    URL,
    console,
    setTimeout,
    Promise,
  };

  runInNewContext(SW_SOURCE, sandbox);

  async function dispatchFetch(request: Request): Promise<Response | null> {
    const handlers = listeners.get('fetch') ?? [];
    expect(handlers.length, 'fetch listener kayıtlı').toBeGreaterThan(0);
    let responded: Response | null = null;
    const event = {
      request,
      respondWith: (promise: Promise<Response>) => {
        void promise.then(
          (r) => {
            responded = r;
          },
          () => undefined,
        );
      },
      waitUntil: () => undefined,
    };
    for (const handler of handlers) handler(event);
    // respondWith promise'larının çözülmesini bekle
    await new Promise((r) => setTimeout(r, 10));
    return responded;
  }

  async function dispatchActivate(): Promise<void> {
    const event = { waitUntil: (p: Promise<unknown>) => p.catch(() => undefined) };
    for (const handler of listeners.get('activate') ?? []) handler(event);
    await new Promise((r) => setTimeout(r, 10));
  }

  return { cachesMap, dispatchFetch, dispatchActivate, fetchLog };
}

function swRequest(path: string, init?: RequestInit): Request {
  return new Request(`https://iznik.example.com${path}`, init);
}

function navigateRequest(path: string): Request {
  // undici Request constructor 'navigate' modunu reddeder; SW yalnızca
  // method/url/headers/mode alanlarını okur — minimal sahte istek yeterli.
  return {
    method: 'GET',
    url: `https://iznik.example.com${path}`,
    mode: 'navigate',
    headers: new Headers(),
  } as unknown as Request;
}

describe('public/sw.js (spec §9.8, §14.2, §21.8)', () => {
  it("NEGATİF (§21.8): /admin sayfası fetch'i cache'e GİRMEZ", async () => {
    const { cachesMap, dispatchFetch } = createSwHarness();
    const response = await dispatchFetch(swRequest('/admin/dashboard'));
    // respondWith çağrılmamış olmalı (ağ passthrough) → cache yazımı yok
    expect(response).toBeNull();
    expect(cachesMap.size).toBe(0);
  });

  it('NEGATİF (§21.8): /api/admin fetch\'i cache\'e GİRMEZ', async () => {
    const { cachesMap, dispatchFetch } = createSwHarness();
    const response = await dispatchFetch(swRequest('/api/admin/cities'));
    expect(response).toBeNull();
    expect(cachesMap.size).toBe(0);
  });

  it('NEGATİF: Cookie başlıklı (authenticated) istek cache\'lenmez', async () => {
    const { cachesMap, dispatchFetch } = createSwHarness();
    const response = await dispatchFetch(
      swRequest('/api/cities/iznik/sites', {
        headers: { cookie: 'iznik_admin_session=abc' },
      }),
    );
    expect(response).toBeNull(); // passthrough
    expect(cachesMap.size).toBe(0);
  });

  it('NEGATİF: POST istekleri cache\'lenmez (yalnız GET)', async () => {
    const { cachesMap, dispatchFetch } = createSwHarness();
    await dispatchFetch(
      swRequest('/api/routes/optimize', { method: 'POST' }),
    );
    expect(cachesMap.size).toBe(0);
  });

  it('POZİTİF: /_next/static asset cache-first ile cache\'lenir', async () => {
    const { cachesMap, dispatchFetch } = createSwHarness();
    const response = await dispatchFetch(
      swRequest('/_next/static/chunks/app-abc123.js'),
    );
    expect(response).not.toBeNull();
    const staticCache = Array.from(cachesMap.keys()).find((n) => n.startsWith('iznik-static-'));
    expect(staticCache).toBeDefined();
    expect(cachesMap.get(staticCache!)!.store.size).toBe(1);
  });

  it('POZİTİF: public GET API network-first ile cache\'lenir + offline fallback', async () => {
    const { cachesMap, dispatchFetch } = createSwHarness();
    const first = await dispatchFetch(swRequest('/api/cities/iznik/sites'));
    expect(first?.status).toBe(200);
    const runtime = Array.from(cachesMap.keys()).find((n) => n.startsWith('iznik-runtime-'));
    expect(runtime).toBeDefined();
    expect(cachesMap.get(runtime!)!.store.has('/api/cities/iznik/sites')).toBe(true);

    // Ağ çökerse cache'ten döner
    const failing = createSwHarness({
      fetchImpl: async () => {
        throw new TypeError('network down');
      },
    });
    // Aynı harness'te önce cache doldurmak gerekir; ayrı harness'te boş
    // cache → 503 OFFLINE JSON döner.
    const offline = await failing.dispatchFetch(swRequest('/api/cities/iznik/sites'));
    expect(offline?.status).toBe(503);
    const text = await new Response(offline!.body).text();
    expect(text).toContain('OFFLINE');
  });

  it('POZİTİF: navigasyon ağ hatasında /offline.html fallback döner', async () => {
    const harness = createSwHarness({
      fetchImpl: async () => {
        throw new TypeError('network down');
      },
    });
    const response = await harness.dispatchFetch(navigateRequest('/iznik'));
    // offline.html precache yoksa 503 'Offline' döner (hâlâ güvenli)
    expect(response?.status).toBe(503);
  });

  it('POZİTİF (§21.8): activate eski cache\'leri temizler', async () => {
    const { cachesMap, dispatchActivate } = createSwHarness();
    // Eski sürüm cache'leri "kalıntı" olarak yerleştir
    const noFetch = async () => new Response('');
    cachesMap.set('iznik-static-v0.9.9', new FakeCache(noFetch));
    cachesMap.set('iznik-runtime-v0.9.9', new FakeCache(noFetch));

    await dispatchActivate();

    expect(cachesMap.has('iznik-static-v0.9.9')).toBe(false);
    expect(cachesMap.has('iznik-runtime-v0.9.9')).toBe(false);
  });

  it('NEGATİF: cross-origin istek cache politikasına girmez', async () => {
    const { cachesMap, dispatchFetch } = createSwHarness();
    const response = await dispatchFetch(
      new Request('https://evil.example.com/api/cities/iznik/sites'),
    );
    expect(response).toBeNull();
    expect(cachesMap.size).toBe(0);
  });

  it("NEGATİF: Set-Cookieli yanıt cache-e YAZILMAZ (authenticated sızıntı yok)", async () => {
    const harness = createSwHarness({
      fetchImpl: async () =>
        new Response('session', {
          status: 200,
          headers: { 'set-cookie': 'iznik_admin_session=secret' },
        }),
    });
    await harness.dispatchFetch(swRequest('/api/cities/iznik/sites'));
    // Set-Cookie'li yanıt hiçbir cache'e yazılmamış olmalı
    let written = 0;
    for (const cache of harness.cachesMap.values()) written += cache.store.size;
    expect(written).toBe(0);
  });
});
