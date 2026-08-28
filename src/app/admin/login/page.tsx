'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import styles from '@/components/admin/admin.module.css';

/**
 * /admin/login — auth gerektirmeyen tek admin alt yolu (spec §9.2).
 *
 * Minimal giriş arayüzü (Faz 3): e-posta + parola; MFA gerekliyse TOTP kodu.
 * Token/secret localStorage'a ASLA yazılmaz — oturum HttpOnly cookie'dedir;
 * CSRF token'ı double-submit cookie'den okunur (src/lib/auth/csrf.ts).
 * Stil YALNIZCA CSS Module'den (admin.module.css) — inline style/script
 * YOKTUR (nonce'lu strict CSP görev kısıtı).
 *
 * MFA sıfırlama: eğer authenticator uygulaması kaybolduysa, e-posta + parola
 * ile MFA'yı sıfırlayıp yeniden kurabilirsiniz.
 */

/** otpauth:// URL'den secret base32 değerini çıkarır. */
function extractSecret(otpauthUrl: string): string | null {
  try {
    const u = new URL(otpauthUrl);
    return u.searchParams.get('secret');
  } catch {
    return null;
  }
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [setupUrl, setSetupUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);

  const secretKey = useMemo(
    () => (setupUrl ? extractSecret(setupUrl) : null),
    [setupUrl],
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          ...(totpCode ? { totpCode } : {}),
        }),
      });
      const data: unknown = await response.json();

      if (response.ok) {
        router.push('/admin');
        router.refresh();
        return;
      }

      const err = (data as { error?: { code?: string; message?: string } })
        .error;
      if (err?.code === 'MFA_REQUIRED') {
        setNeedsTotp(true);
        const otpauthUrl = (data as { otpauthUrl?: string }).otpauthUrl;
        if (otpauthUrl) setSetupUrl(otpauthUrl);
        setError(err.message ?? 'Çok faktörlü doğrulama kodu gerekli.');
      } else if (err?.code === 'MFA_SETUP_REQUIRED') {
        setNeedsTotp(true);
        setSetupUrl(
          (data as { otpauthUrl?: string }).otpauthUrl ?? null,
        );
        setError(err.message ?? 'Çok faktörlü doğrulama kurulumu gerekli.');
      } else {
        setError(err?.message ?? 'Giriş başarısız.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Giriş yapılamadı.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetMfa() {
    if (!email || !password) {
      setError('MFA sıfırlamak için e-posta ve parolanızı girin.');
      return;
    }
    setError(null);
    setResetting(true);
    try {
      const response = await fetch('/api/admin/auth/reset-mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (response.ok) {
        setNeedsTotp(false);
        setSetupUrl(null);
        setTotpCode('');
        setError('MFA sıfırlandı! Şimdi tekrar giriş yapın, size yeni bir QR kod gösterilecek.');
      } else {
        const data: unknown = await response.json();
        const msg = (data as { error?: { message?: string } })?.error?.message ?? 'MFA sıfırlanamadı.';
        setError(msg);
      }
    } catch {
      setError('MFA sıfırlanamadı. Sunucu hatası.');
    } finally {
      setResetting(false);
    }
  }

  return (
    <section className={styles.loginShell}>
      <div className={styles.loginCard}>
        <h1 className={styles.loginTitle}>Yönetim Paneli Girişi</h1>
        <p className={styles.loginSubtitle}>
          Devam etmek için yönetici kimlik bilgilerinizi girin.
        </p>
        <form className={styles.loginForm} onSubmit={handleSubmit}>
          <div className={styles.loginField}>
            <label className={styles.loginLabel} htmlFor="admin-login-email">
              E-posta
            </label>
            <input
              id="admin-login-email"
              className={styles.loginInput}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
            />
          </div>
          <div className={styles.loginField}>
            <label className={styles.loginLabel} htmlFor="admin-login-password">
              Parola
            </label>
            <input
              id="admin-login-password"
              className={styles.loginInput}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          {needsTotp ? (
            <div className={styles.loginField}>
              <label className={styles.loginLabel} htmlFor="admin-login-totp">
                Doğrulama Kodu (TOTP)
              </label>
              <input
                id="admin-login-totp"
                className={styles.loginInput}
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                autoComplete="one-time-code"
                required
              />
            </div>
          ) : null}
          {setupUrl ? (
            <div className={styles.loginSetup}>
              <p>Authenticator uygulamanıza eklemek için QR kodu taratın:</p>
              <div className={styles.qrWrapper}>
                <QRCodeSVG
                  value={setupUrl}
                  size={180}
                  level="M"
                  fgColor="#1a202c"
                />
              </div>
              {secretKey ? (
                <>
                  <p className={styles.loginSetupAlt}>
                    QR kod taranamazsa, anahtarı elle girin:
                  </p>
                  <code className={styles.codeBlock}>{secretKey}</code>
                </>
              ) : null}
            </div>
          ) : null}
          {error ? (
            <p role="alert" className={styles.errorAlert}>
              {error}
            </p>
          ) : null}
          <button type="submit" className={styles.loginButton} disabled={busy}>
            {busy ? 'Gönderiliyor…' : 'Giriş Yap'}
          </button>
        </form>

        <hr className={styles.loginDivider} />

        <button
          type="button"
          className={styles.resetMfaBtn}
          onClick={handleResetMfa}
          disabled={resetting}
        >
          {resetting ? 'Sıfırlanıyor…' : 'MFA / Google Authenticator sıfırla (QR yeniden gösterilecek)'}
        </button>
      </div>
    </section>
  );
}
