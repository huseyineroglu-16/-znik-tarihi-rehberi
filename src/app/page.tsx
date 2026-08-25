import { redirect } from 'next/navigation';

/**
 * / → /iznik (spec §13.1: varsayılan giriş).
 *
 * Server-side redirect; hedef sabit internal path'tir (open redirect YASAK,
 * spec §9.6).
 */
export default function RootPage(): never {
  redirect('/iznik');
}
