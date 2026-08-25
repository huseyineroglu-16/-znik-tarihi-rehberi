import Link from 'next/link';

/**
 * Kök 404 sayfası — geçersiz slug/rezerve slug/unpublished içerik dahil
 * TÜM güvenli 404'ler için tek biçimli yüzey (spec §13.2 "unknown city/site
 * için güvenli 404"). Varlık var/yok bilgisi SIZMAZ.
 */
export default function NotFound() {
  return (
    <main className="status-page">
      <h1>Sayfa bulunamadı</h1>
      <p>Aradığınız sayfa mevcut değil veya yayından kaldırılmış olabilir.</p>
      <p>
        <Link className="cta" href="/">
          Ana sayfaya dön
        </Link>
      </p>
    </main>
  );
}
