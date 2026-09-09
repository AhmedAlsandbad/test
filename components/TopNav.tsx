import Link from 'next/link';
import type { SessionUser } from '../src/lib/auth.ts';

/**
 * Admin links are omitted for non-admins here, but that is presentation only —
 * every admin route re-checks the role server-side.
 */
export function TopNav({ user }: { user: SessionUser | null }) {
  const links: Array<{ href: string; label: string }> = user
    ? [
        { href: '/tools/product-explorer', label: 'مستكشف المنتجات' },
        { href: '/tools/ad-spy', label: 'مستكشف الإعلانات' },
        { href: '/tools/price-check', label: 'أسعار السوق' },
        { href: '/dashboard', label: 'لوحتي' },
        { href: '/watchlist', label: 'المحفوظة' },
        ...(user.role === 'admin'
          ? [{ href: '/admin', label: 'ذكاء الإدارة' }]
          : []),
      ]
    : [];

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex w-full max-w-[1440px] items-center gap-3 px-3 py-2.5 sm:px-5">
        <Link href="/" className="flex min-h-[44px] shrink-0 items-center text-sm font-bold text-brand-700">
          مخازن الجملة
        </Link>

        <nav className="scroll-x flex min-w-0 flex-1 items-center gap-1">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex min-h-[44px] items-center whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {user ? (
          <form action="/api/auth/logout" method="post" className="shrink-0">
            <button
              type="submit"
              className="min-h-[40px] rounded-lg border border-slate-200 px-2.5 text-[13px] text-slate-600 hover:bg-slate-50"
            >
              خروج
            </button>
          </form>
        ) : (
          <Link
            href="/login"
            className="flex min-h-[40px] shrink-0 items-center rounded-lg bg-brand-600 px-3 text-[13px] font-medium text-white hover:bg-brand-700"
          >
            دخول
          </Link>
        )}
      </div>
    </header>
  );
}
