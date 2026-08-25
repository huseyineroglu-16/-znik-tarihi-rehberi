import { PrismaClient } from '@prisma/client';
import { hashPassword, validatePasswordPolicy } from '../src/lib/auth/password';

/**
 * İlk Super Admin seed scripti (spec §6.2, §5.1).
 *
 * Kullanım: ADMIN_SEED_EMAIL ve ADMIN_SEED_PASSWORD env değişkenleriyle
 *   npx tsx prisma/seed.ts
 *
 * - Parola politikası (min 12 karakter) burada da uygulanır; parola ASLA
 *   log'a yazılmaz.
 * - mfaEnforced=true, mfaEnabled=false → kullanıcı İLK login'inde MFA
 *   (TOTP) kurulumuna zorlanır (login route'u otpauthUrl üretir).
 * - Idempotent: e-posta zaten kayıtlıysa mevcut kayıt DEĞİŞTİRİLMEZ.
 */

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.ADMIN_SEED_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_SEED_PASSWORD;
  const name = process.env.ADMIN_SEED_NAME?.trim() || 'Super Admin';

  if (!email) {
    throw new Error('ADMIN_SEED_EMAIL is required.');
  }
  const policy = validatePasswordPolicy(password);
  if (!policy.ok) {
    throw new Error(
      'ADMIN_SEED_PASSWORD does not meet the password policy (min 12 chars).',
    );
  }

  const existing = await prisma.adminUser.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    console.log(`Seed skipped: admin user ${email} already exists.`);
    return;
  }

  const user = await prisma.adminUser.create({
    data: {
      email,
      name,
      passwordHash: await hashPassword(password as string),
      role: 'SUPER_ADMIN',
      isActive: true,
      mfaEnabled: false,
      mfaEnforced: true, // ilk login'de TOTP kurulumu zorunlu (spec §6.2)
    },
    select: { id: true, email: true },
  });

  console.log(
    `Seeded Super Admin: ${user.email} (id: ${user.id}) — MFA setup will be enforced at first login.`,
  );
}

main()
  .catch((error) => {
    console.error('Seed failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
