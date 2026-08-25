import { PrismaClient } from '@prisma/client';

/**
 * Tek Prisma client singleton (blueprint §2 — sahiplik: backend-api).
 *
 * Development'ta hot-reload sırasında bağlantı havuzu tükenmesini önler.
 * Tüm DB erişimi bu client üzerinden yapılır; raw string concatenation
 * YASAK (spec §20.1).
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? ['warn', 'error']
        : ['error'], // production'da verbose kapalı (spec §18.2)
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
