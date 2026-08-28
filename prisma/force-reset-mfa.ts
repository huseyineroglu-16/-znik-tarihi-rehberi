/**
 * Acil MFA sıfırlama scripti — doğrudan DB'den tüm MFA alanlarını temizler.
 *
 * Kullanım:  npx tsx prisma/force-reset-mfa.ts <email>
 * Örnek:     npx tsx prisma/force-reset-mfa.ts admin@iznik.local
 *
 * Bu script:
 *  - mfaEnabled = false
 *  - mfaSecretEncrypted = null
 *  - lastTotpTimeStep = null
 *  - lastTotpCodeHash = null
 *  - lastTotpUsedAt = null
 *  - failedLoginCount = 0
 *  - lockedUntil = null
 * yapar. Sonra giriş yapıp sıfırdan MFA kurabilirsiniz.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error('Kullanım: npx tsx prisma/force-reset-mfa.ts <email>');
    process.exitCode = 1;
    return;
  }

  const user = await prisma.adminUser.findUnique({
    where: { email },
    select: { id: true, email: true, mfaEnabled: true },
  });

  if (!user) {
    console.error(`Admin bulunamadı: ${email}`);
    process.exitCode = 1;
    return;
  }

  await prisma.adminUser.update({
    where: { id: user.id },
    data: {
      mfaEnabled: false,
      mfaEnforced: true,
      mfaSecretEncrypted: null,
      lastTotpTimeStep: null,
      lastTotpCodeHash: null,
      lastTotpUsedAt: null,
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });

  console.log(`✓ Tüm MFA alanları sıfırlandı: ${user.email}`);
  console.log('  Şimdi giriş yapın, size yeni QR kod gösterilecek.');
}

main()
  .catch((e) => {
    console.error('HATA:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
