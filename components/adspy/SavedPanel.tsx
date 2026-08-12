'use client';

import { useState } from 'react';

/**
 * Saved creatives and collections.
 *
 * Saved items are metadata plus a link back to the original source — the
 * platform never mirrors third-party media, so every card leads outward.
 */

export interface SavedCreative {
  id: number;
  provider: string;
  externalId: string;
  sourceUrl: string;
  title: string | null;
  advertiser: string | null;
  caption: string | null;
  thumbnailUrl: string | null;
  mediaType: string;
  license: string | null;
  savedAt: string;
}

export interface Collection {
  id: number;
  name: string;
  itemCount: number;
}

export function SavedPanel({
  saved,
  collections,
  onChanged,
  onRemove,
  advertiserFilter,
  onClearAdvertiserFilter,
}: {
  saved: SavedCreative[];
  collections: Collection[];
  onChanged: () => void;
  onRemove: (id: number) => void;
  /** Set when arriving from a competitor's "view saved" action. */
  advertiserFilter?: string | null;
  onClearAdvertiserFilter?: () => void;
}) {
  const [activeCollection, setActiveCollection] = useState<number | null>(null);
  const [items, setItems] = useState<SavedCreative[] | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const base = activeCollection === null ? saved : (items ?? []);

  // Competitor names are matched case-insensitively against the advertiser
  // recorded on each saved creative.
  const showing = advertiserFilter
    ? base.filter(
        (item) =>
          (item.advertiser ?? '').toLowerCase() === advertiserFilter.toLowerCase(),
      )
    : base;

  const openCollection = async (id: number | null) => {
    setActiveCollection(id);
    setError(null);
    if (id === null) {
      setItems(null);
      return;
    }
    try {
      const response = await fetch(`/api/ad-spy/saved?collectionId=${id}`);
      const body = await response.json();
      setItems(body.ok ? body.data.items : []);
    } catch {
      setItems([]);
      setError('تعذر تحميل المجموعة.');
    }
  };

  const createCollection = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;

    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/ad-spy/collections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const body = await response.json();
      if (!body.ok) {
        setError(body.error ?? 'تعذر إنشاء المجموعة.');
        return;
      }
      setNewName('');
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const addToCollection = async (savedCreativeId: number, collectionId: number) => {
    await fetch('/api/ad-spy/collections', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ savedCreativeId, collectionId, action: 'add' }),
    });
    onChanged();
  };

  const moveToCollection = async (savedCreativeId: number, toCollectionId: number) => {
    if (activeCollection === null) return;
    await fetch('/api/ad-spy/collections', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        savedCreativeId,
        fromCollectionId: activeCollection,
        collectionId: toCollectionId,
        action: 'move',
      }),
    });
    openCollection(activeCollection);
    onChanged();
  };

  const removeFromCollection = async (savedCreativeId: number) => {
    if (activeCollection === null) return;
    await fetch('/api/ad-spy/collections', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        savedCreativeId,
        collectionId: activeCollection,
        action: 'remove',
      }),
    });
    openCollection(activeCollection);
    onChanged();
  };

  const deleteSaved = async (id: number) => {
    await fetch(`/api/ad-spy/saved?id=${id}`, { method: 'DELETE' });
    onRemove(id);
    if (activeCollection !== null) openCollection(activeCollection);
    onChanged();
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => openCollection(null)}
          aria-pressed={activeCollection === null}
          className={`min-h-[36px] rounded-full border px-3 text-[12px] ${
            activeCollection === null
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          كل المحفوظات
          <span className="ltr-num ms-1 opacity-70">{saved.length}</span>
        </button>

        {collections.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => openCollection(c.id)}
            aria-pressed={activeCollection === c.id}
            className={`min-h-[36px] rounded-full border px-3 text-[12px] ${
              activeCollection === c.id
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {c.name}
            <span className="ltr-num ms-1 opacity-70">{c.itemCount}</span>
          </button>
        ))}

        <form onSubmit={createCollection} className="flex items-center gap-1">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="مجموعة جديدة"
            className="min-h-[36px] w-32 rounded-full border border-slate-200 px-3 text-[12px] focus:border-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !newName.trim()}
            className="min-h-[36px] rounded-full border border-slate-200 px-3 text-[12px] text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            إضافة
          </button>
        </form>
      </div>

      {advertiserFilter && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-700">
          <span>
            معروض فقط محفوظات: <strong>{advertiserFilter}</strong>
          </span>
          <button
            type="button"
            onClick={onClearAdvertiserFilter}
            className="min-h-[28px] rounded-lg border border-slate-200 bg-white px-2 text-[11px] hover:bg-slate-50"
          >
            عرض الكل
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
          {error}
        </div>
      )}

      {showing.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
          <p className="text-sm text-slate-600">
            {activeCollection === null
              ? 'لم تحفظ أي إبداع بعد.'
              : 'هذه المجموعة فارغة.'}
          </p>
          <p className="mt-1 text-[12px] text-slate-400">
            استخدم زر ☆ على أي نتيجة لحفظها هنا.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {showing.map((item) => (
            <article
              key={item.id}
              className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <div className="aspect-[4/5] w-full overflow-hidden bg-slate-100">
                {item.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.thumbnailUrl}
                    alt={item.title ?? 'creative'}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-[11px] text-slate-400">
                    لا توجد معاينة
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col gap-1.5 p-2.5">
                {item.title && (
                  <h3 className="line-clamp-2 text-[12px] font-semibold text-slate-900">
                    {item.title}
                  </h3>
                )}
                {item.advertiser && (
                  <p className="truncate text-[11px] text-slate-500">{item.advertiser}</p>
                )}
                {item.license && (
                  <span className="ltr-num w-fit rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                    {item.license}
                  </span>
                )}

                <div className="mt-auto flex flex-col gap-1 pt-1.5">
                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex min-h-[32px] items-center justify-center rounded-lg bg-slate-900 px-2 text-[11px] text-white hover:bg-slate-800"
                  >
                    فتح المصدر
                  </a>

                  {collections.length > 0 && activeCollection === null && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        if (id) addToCollection(item.id, id);
                        e.target.value = '';
                      }}
                      aria-label="أضف إلى مجموعة"
                      className="min-h-[32px] rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600"
                    >
                      <option value="">أضف إلى مجموعة…</option>
                      {collections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {activeCollection !== null ? (
                    <>
                      {/* Moving is a distinct action from adding: it removes
                          the item from the collection being viewed. */}
                      {collections.length > 1 && (
                        <select
                          defaultValue=""
                          onChange={(e) => {
                            const id = Number(e.target.value);
                            if (id) moveToCollection(item.id, id);
                            e.target.value = '';
                          }}
                          aria-label="نقل إلى مجموعة"
                          className="min-h-[32px] rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600"
                        >
                          <option value="">نقل إلى…</option>
                          {collections
                            .filter((c) => c.id !== activeCollection)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => removeFromCollection(item.id)}
                        className="min-h-[32px] rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-50"
                      >
                        إزالة من المجموعة
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => deleteSaved(item.id)}
                      className="min-h-[32px] rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-red-50 hover:text-red-700"
                    >
                      حذف
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
