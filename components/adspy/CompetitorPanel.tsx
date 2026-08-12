'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Competitor watchlist.
 *
 * Stores who to watch and provides correct deep links into the official tools.
 * Deliberately shows no revenue, spend or performance estimates about a
 * competitor — this platform has no basis for such figures.
 */

interface Competitor {
  id: number;
  name: string;
  notes: string | null;
  savedCount: number;
  metaUrl: string;
  tiktokUrl: string | null;
}

export function CompetitorPanel({
  country,
  onViewSaved,
}: {
  country: string;
  /** Opens the saved tab filtered to this competitor's creatives. */
  onViewSaved?: (advertiser: string) => void;
}) {
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [tiktok, setTiktok] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/ad-spy/competitors');
      const body = await response.json();
      if (body.ok) setCompetitors(body.data.competitors);
    } catch {
      // Non-critical panel; the search surface works without it.
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;

    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/ad-spy/competitors', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), tiktokProfile: tiktok.trim() || undefined }),
      });
      const body = await response.json();
      if (!body.ok) {
        setError(body.error ?? 'تعذر إضافة المنافس.');
        return;
      }
      setName('');
      setTiktok('');
      setOpen(false);
      load();
    } catch {
      setError('تعذر الاتصال بالخادم.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    await fetch(`/api/ad-spy/competitors?id=${id}`, { method: 'DELETE' });
    setCompetitors((current) => current.filter((c) => c.id !== id));
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[13px] font-bold text-slate-900">المنافسون</h2>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="min-h-[32px] rounded-lg border border-slate-200 px-2.5 text-[12px] text-slate-600 hover:bg-slate-50"
        >
          {open ? 'إلغاء' : 'إضافة'}
        </button>
      </div>

      {open && (
        <form onSubmit={add} className="mb-3 flex flex-col gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم المنافس أو صفحته"
            className="min-h-[40px] rounded-lg border border-slate-200 px-2.5 text-[12px] focus:border-slate-400 focus:outline-none"
          />
          <input
            type="text"
            value={tiktok}
            onChange={(e) => setTiktok(e.target.value)}
            placeholder="@حساب TikTok (اختياري)"
            dir="ltr"
            className="min-h-[40px] rounded-lg border border-slate-200 px-2.5 text-[12px] focus:border-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="min-h-[40px] rounded-lg bg-slate-900 px-3 text-[12px] font-medium text-white disabled:opacity-40"
          >
            حفظ
          </button>
          {error && <p className="text-[11px] text-red-600">{error}</p>}
        </form>
      )}

      {competitors.length === 0 ? (
        <p className="py-4 text-center text-[12px] text-slate-400">
          أضف منافساً لمتابعة إعلاناته.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {competitors.map((c) => (
            <li key={c.id} className="rounded-xl border border-slate-200 p-2.5">
              <div className="mb-1.5 flex items-start gap-2">
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-800">
                  {c.name}
                </span>
                <button
                  type="button"
                  onClick={() => remove(c.id)}
                  aria-label={`حذف ${c.name}`}
                  className="shrink-0 text-slate-400 hover:text-red-600"
                >
                  ×
                </button>
              </div>

              <div className="flex flex-wrap gap-1">
                <a
                  href={c.metaUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="min-h-[28px] rounded-lg border border-slate-200 px-2 text-[10px] leading-[26px] text-slate-600 hover:bg-slate-50"
                >
                  إعلانات Meta ↗
                </a>
                {c.tiktokUrl && (
                  <a
                    href={c.tiktokUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="min-h-[28px] rounded-lg border border-slate-200 px-2 text-[10px] leading-[26px] text-slate-600 hover:bg-slate-50"
                  >
                    TikTok ↗
                  </a>
                )}
                {/* The count is only actionable if there is something to show,
                    so it becomes a button rather than a static badge. */}
                {c.savedCount > 0 && onViewSaved && (
                  <button
                    type="button"
                    onClick={() => onViewSaved(c.name)}
                    className="ltr-num min-h-[28px] rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] text-slate-700 hover:bg-slate-100"
                  >
                    {c.savedCount} محفوظ ←
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
