'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function WatchlistRemoveButton({ productId }: { productId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const remove = async () => {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`/api/watchlist?productId=${productId}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('failed');
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={remove}
      disabled={busy}
      className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] text-slate-600 hover:bg-slate-50 disabled:opacity-50"
    >
      {busy ? '...' : error ? 'أعد المحاولة' : 'إزالة'}
    </button>
  );
}
