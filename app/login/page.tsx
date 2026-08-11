import { redirect } from 'next/navigation';
import { getCurrentUser } from '../../src/lib/auth.ts';
import { LoginForm } from '../../components/LoginForm.tsx';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect('/tools/product-explorer');

  return (
    <div className="mx-auto max-w-sm pt-10">
      <h1 className="mb-1 text-lg font-bold">تسجيل الدخول</h1>
      <p className="mb-5 text-[13px] text-slate-500">
        منصة ذكاء المنتجات — مخازن الجملة
      </p>
      <LoginForm />
    </div>
  );
}
