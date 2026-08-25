import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/**
 * Admin ortak kabuk (spec §9.2).
 *
 * Route yapısı:
 *  - src/app/admin/(protected)/*  → auth guard'lı gerçek panel sayfaları
 *    ((protected)/layout.tsx server-side validateSession yapar; geçersiz
 *    oturumda /admin/login'e yönlendirir).
 *  - src/app/admin/login          → auth gerektirmeyen tek admin alt yolu.
 *
 * ⚠ Layout-level auth guard YETERLİ DEĞİLDİR (spec §9.2): her API çağrısı ve
 * server action'da kanonik requireRole (src/lib/auth/requireRole.ts) ile
 * ayrıca kontrol yapılır. Middleware (src/middleware.ts) yalnızca ilk
 * katmandır.
 */
export const metadata: Metadata = {
  title: 'Yönetim Paneli',
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <main>{children}</main>;
}
