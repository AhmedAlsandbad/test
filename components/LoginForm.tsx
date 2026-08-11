'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const body = await response.json();

      if (!response.ok || !body.ok) {
        setError(body.error ?? 'تعذر تسجيل الدخول.');
        return;
      }

      router.push('/tools/product-explorer');
      router.refresh();
    } catch {
      setError('تعذر الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <label className="block">
        <span className="mb-1 block text-[12px] text-slate-600">البريد الإلكتروني</span>
        <input
          type="email"
          required
          dir="ltr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-[12px] text-slate-600">كلمة المرور</span>
        <input
          type="password"
          required
          dir="ltr"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
        />
      </label>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full rounded-lg bg-brand-600 px-4 py-2.5 text-[13px] font-medium text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {loading ? 'جاري الدخول...' : 'دخول'}
      </button>

      <p className="pt-1 text-center text-[11px] text-slate-400">
        بيانات العرض التجريبي:{' '}
        <span className="ltr-num">marketer1@makhazen.sa</span> /{' '}
        <span className="ltr-num">demo1234</span>
      </p>
    </form>
  );
}
