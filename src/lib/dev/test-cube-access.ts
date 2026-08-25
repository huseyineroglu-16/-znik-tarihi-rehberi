import { timingSafeEqual } from 'node:crypto';
import { resolveIpKey } from '@/lib/api-security/rate-limit';
import { ApiError } from '@/lib/api-security/safeError';

const TEST_CUBE_SECRET_HEADER = 'x-dev-test-cube-secret';
const DISABLED_DEPLOYMENT_ENVS = new Set([
  'production',
  'prod',
  'staging',
  'stage',
  'preview',
]);

function isLoopbackIp(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (normalized === '::1') return true;

  const octets = normalized.split('.');
  return (
    octets.length === 4 &&
    octets[0] === '127' &&
    octets.slice(1).every((octet) => /^(?:0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255)
  );
}

function isLoopbackHost(request: Request): boolean {
  try {
    const hostname = new URL(request.url).hostname;
    return hostname === 'localhost' || isLoopbackIp(hostname);
  } catch {
    return false;
  }
}

function isDeploymentAllowed(): boolean {
  const nodeEnv = process.env.NODE_ENV?.trim().toLowerCase();
  if (nodeEnv !== 'development' && nodeEnv !== 'test') return false;

  // APP_ENV/DEPLOYMENT_ENV are explicit deployment markers. Vercel preview
  // is also treated as non-local, even if a platform misconfigures NODE_ENV.
  return ![
    process.env.APP_ENV,
    process.env.DEPLOYMENT_ENV,
    process.env.VERCEL_ENV,
  ].some(
    (value) =>
      value && DISABLED_DEPLOYMENT_ENVS.has(value.trim().toLowerCase()),
  );
}

function hasValidSecret(request: Request): boolean {
  const expected = process.env.DEV_TEST_CUBE_SECRET;
  const supplied = request.headers.get(TEST_CUBE_SECRET_HEADER);
  if (!expected || !supplied) return false;

  const expectedBytes = Buffer.from(expected, 'utf8');
  const suppliedBytes = Buffer.from(supplied, 'utf8');
  return (
    expectedBytes.length === suppliedBytes.length &&
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

/**
 * Test-cube route gate. This is intentionally fail-closed:
 * - the feature flag must be explicitly true;
 * - only development/test deployments are eligible;
 * - access is local-loopback or protected by a server-only secret.
 *
 * The secret is never returned or logged. X-Forwarded-For is considered only
 * under the existing trusted-proxy policy; otherwise a local URL is required.
 */
export function assertTestCubeAccess(request: Request): void {
  if (process.env.ENABLE_DEV_TEST_CUBE !== 'true' || !isDeploymentAllowed()) {
    throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
  }

  const runtimeIp = (request as Request & { ip?: string }).ip;
  const forwardedIp =
    process.env.RATE_LIMIT_TRUST_PROXY === 'true' ? resolveIpKey(request) : undefined;
  const forwardedHeaderPresent = request.headers.has('x-forwarded-for');
  const runtimeIpPresent = typeof runtimeIp === 'string' && runtimeIp.length > 0;
  const loopback =
    isLoopbackIp(runtimeIp) ||
    isLoopbackIp(forwardedIp) ||
    (!runtimeIpPresent && !forwardedHeaderPresent && isLoopbackHost(request));

  if (!loopback && !hasValidSecret(request)) {
    throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
  }
}
