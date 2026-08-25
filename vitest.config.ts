import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // Sayfa/bileşen (.tsx) testleri: React automatic JSX runtime
  // (Next.js ile aynı dönüşüm — test/üretim tutarlılığı). Vitest 4 oxc
  // transformunu kullanır; tsconfig'in `jsx: preserve` değeri test
  // dönüşümünde geçersiz kılınır.
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    env: {
      // Test-only değerler (32 byte hex / rastgele dize) — üretim secret'i DEĞİL.
      TOTP_SECRET_ENCRYPTION_KEY: 'ab'.repeat(32),
      CSRF_SECRET: 'test-csrf-secret-not-for-production',
      ENABLE_DEV_TEST_CUBE: 'true',
    },
  },
});
