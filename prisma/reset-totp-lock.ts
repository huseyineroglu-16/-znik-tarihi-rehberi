/**
 * TOTP kilitlenme sıfırlama scripti (future-lock bug fix sonrası).
 *
 * Kullanım:
 *   npx tsx prisma/reset-totp-lock.ts admin@iznik.local
 *
 * Bu script admin kullanıcısının lastTotpTimeStep alanını sıfırlar,
 * böylece bir sonraki TOTP kodu tekrar kabul edilir.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error('Kullanım: npx tsx prisma/reset-totp-lock.ts <admin-email>');
    process.exitCode = 1;
    return;
  }

  const user = await prisma.adminUser.findUnique({
    where: { email },
    select: { id: true, email: true, lastTotpTimeStep: true },
  });

  if (!user) {
    console.error(`Admin kullanıcı bulunamadı: ${email}`);
    process.exitCode = 1;
    return;
  }

  if (user.lastTotpTimeStep === null) {
    console.log(`${email} zaten kilitli değil (lastTotpTimeStep = null).`);
    return;
  }

  await prisma.adminUser.update({
    where: { id: user.id },
    data: { lastTotpTimeStep: null, lastTotpCodeHash: null, lastTotpUsedAt: null },
  });

  console.log(`✓ ${email} için TOTP kilidi sıfırlandı.`);
  console.log('  Şimdi Google Authenticator\'dan yeni bir kod alıp giriş yapabilirsiniz.');
}

main()
  .catch((error) => {
    console.error('Hata:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });