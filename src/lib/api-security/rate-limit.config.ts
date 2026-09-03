/**
 * Rate limit kuralları — config-driven (spec §8.5).
 *
 * Sahiplik: api-security primitiflerinin uygulama sahibi backend-api.
 * Değerler env ile override edilebilir (ops ayar yüzeyi); override
 * değerleri güvenle parse edilir, geçersizse varsayılan kullanılır.
 *
 * Anahtar stratejileri:
 *  - ip                → public read, search, QR, admin login/read/mutation
 *  - ip+anonymousId    → progress, analytics (§8.5)
 */

export type RateLimitKeyName =
  | 'publicRead'
  | 'search'
  | 'progress'
  | 'analyticsEvent'
  | 'adminLogin'
  | 'passwordReset'
  | 'qrRedirect'
  | 'routeOptimize'
  | 'adminUpload'
  | 'adminMutation'
  | 'adminRead'
  | 'publicVote';

export interface RateLimitRule {
  /** Kural adı — log/audit bağlamı. */
  name: RateLimitKeyName;
  /** Pencere başına izin verilen istek sayısı. */
  limit: number;
  /** Pencere süresi (ms). */
  windowMs: number;
  /** Rate limit anahtarında kullanılacak parçalar. */
  keyBy: ReadonlyArray<'ip' | 'anonymousId' | 'userId'>;
  /** Limit aşıldığında audit (RATE_LIMIT_BLOCK) yazılsın mı (§17.1). */
  auditBlock: boolean;
}

interface BaseRule {
  limit: number;
  windowMs: number;
  envOverride?: string;
}

const BASE_RULES: Record<RateLimitKeyName, BaseRule> = {
  // Public read: IP başına makul limit (§8.5)
  publicRead: { limit: 120, windowMs: 60_000, envOverride: 'RATE_LIMIT_PUBLIC_READ_PER_MIN' },
  // Search: daha sıkı limit (§8.5)
  search: { limit: 20, windowMs: 60_000, envOverride: 'RATE_LIMIT_SEARCH_PER_MIN' },
  // Progress: anonymousId + IP bazlı (§8.5)
  progress: { limit: 30, windowMs: 60_000, envOverride: 'RATE_LIMIT_PROGRESS_PER_MIN' },
  // Analytics: anonymousId + IP bazlı (§8.5, §16.4)
  analyticsEvent: { limit: 60, windowMs: 60_000, envOverride: 'RATE_LIMIT_ANALYTICS_PER_MIN' },
  // Admin login: çok sıkı limit — lockout'un ÜSTÜNE ikinci katman (§8.5)
  adminLogin: { limit: 5, windowMs: 15 * 60_000, envOverride: 'RATE_LIMIT_ADMIN_LOGIN_PER_15MIN' },
  // Password-reset: e-posta bombardımanı/token tahmini için çok sıkı limit
  // (güvenlik incelemesi H-1; §6.2 "rate limit edilir")
  passwordReset: { limit: 5, windowMs: 15 * 60_000, envOverride: 'RATE_LIMIT_PASSWORD_RESET_PER_15MIN' },
  // QR redirect: abuse önleyici limit (§8.5)
  qrRedirect: { limit: 30, windowMs: 60_000, envOverride: 'RATE_LIMIT_QR_PER_MIN' },
  // Route optimize: hesap-yoğun POST — search ile aynı sıkılıkta (§8.3/§8.5;
  // map-3d-pwa Faz 6 eklentisi, kanonik config üzerinden)
  routeOptimize: { limit: 20, windowMs: 60_000, envOverride: 'RATE_LIMIT_ROUTE_OPTIMIZE_PER_MIN' },
  // Admin upload: kullanıcı + IP bazlı (§8.5; Faz 7 upload hattı).
  // withApiHandler bu kuralı IP-kovası olarak (kimlik doğrulamadan ÖNCE,
  // savunma derinliği) uygular; upload route'ları requireRole'dan SONRA
  // userId ekleyerek kullanıcı+IP kovasını AYNI kuralla işletir.
  adminUpload: { limit: 10, windowMs: 60_000, envOverride: 'RATE_LIMIT_ADMIN_UPLOAD_PER_MIN' },
  // Admin mutasyonu (publish/unpublish vb.; Faz 7): pre-auth IP katmanı.
  // Upload'a göre daha yüksek limit — küçük JSON gövdeli hızlı işlemler;
  // kimlik/CSRF/cityAccess katmanı requireRole'dadır (§5.2/§6.4).
  adminMutation: { limit: 60, windowMs: 60_000, envOverride: 'RATE_LIMIT_ADMIN_MUTATION_PER_MIN' },
  // Admin okuma (liste/dashboard GET'leri): pre-auth IP katmanı. publicRead
  // DEĞİLDİR — kimlik doğrulamasız erişim requireRole'da 401/403 olur; buradaki
  // limit yalnızızdırmayı/istismarı önler (§8.5). Mutasyondan geniş — okuma
  // ucuzdur; blok audit'i kapalı (auth katmanı zaten fail-closed).
  adminRead: { limit: 120, windowMs: 60_000, envOverride: 'RATE_LIMIT_ADMIN_READ_PER_MIN' },
  // Public vote (star rating): IP + anonymousId bazlı, 10/dk (§8.5)
  publicVote: { limit: 10, windowMs: 60_000, envOverride: 'RATE_LIMIT_PUBLIC_VOTE_PER_MIN' },
};

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Efektif kural seti — her çağrıda env override'ları yeniden okur
 * (test ve ops ayarlarının modül yüklemesinden bağımsız olması için).
 */
export function getRateLimitRule(name: RateLimitKeyName): RateLimitRule {
  const base = BASE_RULES[name];
  const limit =
    (base.envOverride ? parsePositiveInt(process.env[base.envOverride]) : null) ??
    base.limit;

  switch (name) {
    case 'publicRead':
    case 'search':
    case 'qrRedirect':
    case 'routeOptimize':
      return { name, limit, windowMs: base.windowMs, keyBy: ['ip'], auditBlock: false };
    case 'adminLogin':
    case 'passwordReset':
      return { name, limit, windowMs: base.windowMs, keyBy: ['ip'], auditBlock: true };
    case 'progress':
    case 'analyticsEvent':
      return {
        name,
        limit,
        windowMs: base.windowMs,
        keyBy: ['ip', 'anonymousId'],
        auditBlock: false,
      };
    case 'adminUpload':
      // §8.5 "Admin upload: kullanıcı ve IP bazlı limit". userId yalnızca
      // kimlik doğrulamadan SONRA bilinebilir; pre-auth katmanda userId
      // yoksa anahtar IP-kovasına düşer (limit yine uygulanır). Blok audit'i
      // açık — upload kötüye kullanımı güvenlik olayıdır (§17.1).
      return {
        name,
        limit,
        windowMs: base.windowMs,
        keyBy: ['ip', 'userId'],
        auditBlock: true,
      };
    case 'adminMutation':
      // Admin mutasyon endpoint'lerinin pre-auth IP katmanı (§8.5). Blok
      // audit'i kapalı: normal admin iş akışı hızlı olabilir; auth katmanı
      // zaten fail-closed (401/403) ve her gerçek mutasyon kendi audit'ini yazar.
      return { name, limit, windowMs: base.windowMs, keyBy: ['ip'], auditBlock: false };
    case 'adminRead':
      // Admin okuma endpoint'lerinin pre-auth IP katmanı (§8.5). Blok audit'i
      // kapalı: auth katmanı fail-closed (401/403); okuma uçları mutasyon
      // audit'i yazmaz.
      return { name, limit, windowMs: base.windowMs, keyBy: ['ip'], auditBlock: false };
    case 'publicVote':
      return {
        name,
        limit,
        windowMs: base.windowMs,
        keyBy: ['ip', 'anonymousId'],
        auditBlock: false,
      };
  }
}
