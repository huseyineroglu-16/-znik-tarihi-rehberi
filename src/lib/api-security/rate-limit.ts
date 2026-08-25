import { getRateLimitRule, type RateLimitKeyName, type RateLimitRule } from './rate-limit.config';

/**
 * Kanonik rate-limit primitifi (spec §8.5).
 *
 * Sahiplik: api-security primitiflerinin uygulama sahibi backend-api.
 *
 * FAIL-CLOSED sözleşme (Architect risk #4): limit servisi hata verirse
 * istek REDDEDİLİR (429). "Limit servisi çalışmıyor → sınırsız geç"
 * davranışı YASAKTIR.
 *
 * Anahtar politikası: IP yalnızca RATE_LIMIT_TRUST_PROXY=true iken
 * X-Forwarded-For'dan okunur (request-context.ts ile AYNI güven
 * politikası — sahte IP ile limit bypass engellenir). IP çözümlenemezse
 * 'unknown' kovası kullanılır: collective limit = fail-closed yönünde.
 *
 * v1: bellek-içi store (tek instance). Dağıtık store (Redis) infra
 * koordinasyonuyla RateLimitStore interface'i arkasına takılır.
 */

export interface RateLimitDecision {
  allowed: boolean;
  /** Kalan süre (sn) — 429 Retry-After için. */
  retryAfterSec: number;
}

export interface RateLimitStore {
  /**
   * Anahtar için sayacı artırır ve kararı verir.
   * Hata fırlatabilir — çağıran fail-closed davranır.
   */
  increment(
    key: string,
    windowMs: number,
    limit: number,
  ): Promise<{ allowed: boolean; resetAt: number }>;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/** Bellek-içi fixed-window store (tek instance; Redis sonra infra ile). */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxKeys: number;

  constructor(maxKeys = 10_000) {
    this.maxKeys = maxKeys;
  }

  async increment(
    key: string,
    windowMs: number,
    limit: number,
  ): Promise<{ allowed: boolean; resetAt: number }> {
    const now = Date.now();
    const existing = this.buckets.get(key);

    // Süresi geçmiş / yok → yeni pencere.
    if (!existing || existing.resetAt <= now) {
      this.evictIfFull(now);
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, resetAt: now + windowMs };
    }

    existing.count += 1;
    return { allowed: existing.count <= limit, resetAt: existing.resetAt };
  }

  private evictIfFull(now: number): void {
    if (this.buckets.size < this.maxKeys) return;
    for (const [k, b] of this.buckets) {
      if (b.resetAt <= now) this.buckets.delete(k);
    }
    // Hala doluysa keyfi bir kovayı at (kaba ama bellek güvenliği).
    if (this.buckets.size >= this.maxKeys) {
      const first = this.buckets.keys().next();
      if (!first.done) this.buckets.delete(first.value);
    }
  }
}

// ─────────────────────────── Kanonik store instance'ı ───────────────────────────

const globalForRateLimit = globalThis as unknown as {
  __iznikRateLimitStore: RateLimitStore | undefined;
};

/** Tek kanonik store (dev hot-reload güvenli). */
export const rateLimitStore: RateLimitStore =
  globalForRateLimit.__iznikRateLimitStore ?? new InMemoryRateLimitStore();

if (process.env.NODE_ENV !== 'production') {
  globalForRateLimit.__iznikRateLimitStore = rateLimitStore;
}

/** Yalnızca test: kanonik store state'ini sıfırlar. */
export function resetRateLimitStoreForTests(): void {
  if (rateLimitStore instanceof InMemoryRateLimitStore) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (rateLimitStore as any).buckets.clear();
  }
}

// ─────────────────────────── Anahtar türetme ───────────────────────────

/**
 * IP anahtarı: trust-proxy açıkken XFF'un SAĞDAN (rightmost) elemanı;
 * aksi halde 'unknown' (collective bucket — fail-closed yönünde).
 *
 * Rightmost gerekçesi (güvenlik incelemesi M-2): XFF append eden proxy
 * zincirinde SOL elemanlar istemci tarafından tamamen kontrol edilir
 * (`X-Forwarded-For: 1.1.1.1, ...` spoof'u). Sağdan ilk eleman, bize en
 * yakın (kendi trusted proxy'mizin eklediği) değerdir → spoof edilemez.
 */
export function resolveIpKey(request: Request): string {
  if (process.env.RATE_LIMIT_TRUST_PROXY !== 'true') return 'unknown';
  const header = request.headers.get('x-forwarded-for');
  if (!header) return 'unknown';
  const parts = header.split(',');
  const rightmost = parts[parts.length - 1]?.trim() ?? '';
  if (!rightmost || rightmost.length > 45 || !/^[0-9a-fA-F:.]+$/.test(rightmost)) {
    return 'unknown';
  }
  return rightmost;
}

export interface RateLimitKeyParts {
  ip: string;
  anonymousId?: string;
  /**
   * Kimliği doğrulanmış aktör (admin) — yalnızca requireRole SONRASI
   * kullanılır (§8.5 "Admin upload: kullanıcı ve IP bazlı limit").
   * Pre-auth katmanda (withApiHandler) tanımsız bırakılır.
   */
  userId?: string;
}

export function buildRateLimitKey(
  rule: RateLimitRule,
  parts: RateLimitKeyParts,
): string {
  const segments: string[] = [rule.name];
  if (rule.keyBy.includes('ip')) segments.push(`ip:${parts.ip}`);
  if (rule.keyBy.includes('anonymousId') && parts.anonymousId) {
    segments.push(`anon:${parts.anonymousId}`);
  }
  if (rule.keyBy.includes('userId') && parts.userId) {
    segments.push(`user:${parts.userId}`);
  }
  return segments.join('|');
}

// ─────────────────────────── Karar ───────────────────────────

export interface RateLimitResult {
  ok: boolean;
  decision?: RateLimitDecision;
}

/**
 * Kuralı uygular. Fail-closed: store hata fırlatırsa `{ ok: false }`
 * döner ve çağıran isteği 429 ile REDDETMELİDİR (withApiHandler yapar).
 */
export async function enforceRateLimit(
  rule: RateLimitRule,
  parts: RateLimitKeyParts,
  store: RateLimitStore = rateLimitStore,
): Promise<RateLimitResult> {
  const key = buildRateLimitKey(rule, parts);
  try {
    const result = await store.increment(key, rule.windowMs, rule.limit);
    if (!result.allowed) {
      return {
        ok: false,
        decision: {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000)),
        },
      };
    }
    return { ok: true, decision: { allowed: true, retryAfterSec: 0 } };
  } catch (error) {
    // FAIL-CLOSED (Architect risk #4): limit servisi hata verdi → REDDET.
    console.error('[rate-limit] store failure — failing closed', {
      rule: rule.name,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      decision: { allowed: false, retryAfterSec: Math.ceil(rule.windowMs / 1000) },
    };
  }
}

/** İsimle kanonik kuralı uygular (endpoint'lerin normal giriş noktası). */
export async function enforceNamedRateLimit(
  name: RateLimitKeyName,
  parts: RateLimitKeyParts,
  store: RateLimitStore = rateLimitStore,
): Promise<RateLimitResult> {
  return enforceRateLimit(getRateLimitRule(name), parts, store);
}
