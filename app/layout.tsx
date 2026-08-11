import type { Metadata, Viewport } from 'next';
import './globals.css';
import { getCurrentUser } from '../src/lib/auth.ts';
import { TopNav } from '../components/TopNav.tsx';

export const metadata: Metadata = {
  title: 'مخازن الجملة — منصة ذكاء المنتجات',
  description: 'اكتشف المنتجات الأنسب للتسويق بناءً على بيانات المنصة الفعلية.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Zoom stays enabled: disabling it breaks accessibility on dense dashboards.
  maximumScale: 5,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();

  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen">
        <TopNav user={user} />
        <main className="mx-auto w-full max-w-[1440px] px-3 pb-16 pt-4 sm:px-5">
          {children}
        </main>
      </body>
    </html>
  );
}
