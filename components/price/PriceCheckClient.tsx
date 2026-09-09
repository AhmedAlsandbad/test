'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatCurrency, NO_DATA } from '../../src/lib/format.ts';

/**
 * Price research.
 *
 * Three honest paths, in the order a marketer actually uses them:
 *  1. search the Saudi retailers (prepared links — no retailer publishes a free
 *     price feed, and this says so rather than faking one),
 *  2. read one product page's own published price,
 *  3. record what was found and compare it against our recommended price.
 */

interface SearchLink {
  retailer: string;
  nameAr: string;
  nameEn: string;
  kindAr: string;
  url: string;
}

interface ReadResult {
  status: string;
  url: string;
  title?: string;
  price?: number;
  priceMax?: number;
  currency?: string;
  availability?: string;
  message: string;
  retailer: string | null;
  retailerNameAr: string | null;
}

interface Observation {
  id: number;
  productId: number | null;
  productNameAr: string | null;
  retailer: string;
  productUrl: string;
  title: string | null;
  price: number;
  currency: string;
  source: 'manual' | 'structured_data';
  observedAt: string;
}

interface Comparison {
  ourPrice: number;
  basePrice: number;
  marketMin: number | null;
  marketMax: number | null;
  marketMedian: number | null;
  sampleSize: number;
  position: 'below_market' | 'within_market' | 'above_market' | 'no_data';
  headroom: number | null;
}

const POSITION_LABELS: Record<string, { text: string; tone: string }> = {
  below_market: {
    text: 'سعرنا أقل من كل الأسعار المرصودة',
    tone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  within_market: {
    text: 'سعرنا ضمن نطاق السوق المرصود',
    tone: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  above_market: {
    text: 'سعرنا أعلى من كل الأسعار المرصودة',
    tone: 'border-red-200 bg-red-50 text-red-800',
  },
  no_data: {
    text: 'لا توجد أسعار مرصودة للمقارنة بعد',
    tone: 'border-slate-200 bg-slate-50 text-slate-600',
  },
};

const SOURCE_LABELS: Record<string, string> = {
  structured_data: 'مقروء من الموقع',
  manual: 'مُدخل يدوياً',
};

export function PriceCheckClient({
  products,
}: {
  products: Array<{ id: number; nameAr: string; sku: string }>;
}) {
  const [query, setQuery] = useState('');
  const [links, setLinks] = useState<SearchLink[]>([]);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  const [url, setUrl] = useState('');
  const [reading, setReading] = useState(false);
  const [readResult, setReadResult] = useState<ReadResult | null>(null);

  const [manualPrice, setManualPrice] = useState('');
  const [productId, setProductId] = useState('');
  const [observations, setObservations] = useState<Observation[]>([]);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadObservations = useCallback(async () => {
    try {
      const response = await fetch('/api/price-check/observations');
      const body = await response.json();
      if (body.ok) setObservations(body.data.observations);
    } catch {
      // Non-critical; search and read still work.
    }
  }, []);

  useEffect(() => {
    loadObservations();
  }, [loadObservations]);

  // When a product is selected, show how our price sits against its records.
  useEffect(() => {
    if (!productId) {
      setComparison(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/price-check/observations?productId=${productId}`)
      .then((r) => r.json())
      .then((body) => {
        if (!cancelled && body.ok) setComparison(body.data.comparison);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [productId, observations]);

  const runSearch = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;

    try {
      const response = await fetch(
        `/api/price-check/search?q=${encodeURIComponent(query.trim())}`,
      );
      const body = await response.json();
      if (body.ok) {
        setLinks(body.data.links);
        setSearchMessage(body.data.message);
      }
    } catch {
      setError('تعذر الاتصال بالخادم.');
    }
  };

  const readUrl = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!url.trim()) return;

    setReading(true);
    setError(null);
    setReadResult(null);
    try {
      const response = await fetch('/api/price-check/read-url', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const body = await response.json();
      if (!body.ok) {
        setError(body.error ?? 'تعذّرت قراءة الصفحة.');
        return;
      }
      setReadResult(body.data as ReadResult);
      if (body.data.price) setManualPrice(String(body.data.price));
    } catch {
      setError('تعذر الاتصال بالخادم.');
    } finally {
      setReading(false);
    }
  };

  const record = async (source: 'manual' | 'structured_data') => {
    const price = Number(manualPrice);
    if (!Number.isFinite(price) || price <= 0) {
      setError('أدخل سعراً صالحاً.');
      return;
    }
    if (!url.trim()) {
      setError('الصق رابط صفحة المنتج أولاً.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/price-check/observations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
          price,
          // Provenance is preserved: a figure typed by hand is never stored as
          // if the retailer published it.
          source,
          title: readResult?.title,
          currency: readResult?.currency ?? 'SAR',
          availability: readResult?.availability,
          productId: productId ? Number(productId) : null,
          retailer: readResult?.retailer ?? undefined,
        }),
      });
      const body = await response.json();
      if (!body.ok) {
        setError(body.error ?? 'تعذّر حفظ السعر.');
        return;
      }
      setObservations((current) => [body.data.observation, ...current]);
      setManualPrice('');
    } catch {
      setError('تعذر الاتصال بالخادم.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number) => {
    await fetch(`/api/price-check/observations?id=${id}`, { method: 'DELETE' });
    setObservations((current) => current.filter((o) => o.id !== id));
  };

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
          {error}
        </div>
      )}

      {/* 1 — search the retailers */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3.5">
        <h2 className="mb-2 text-[14px] font-bold text-slate-900">١. ابحث في المتاجر</h2>
        <form onSubmit={runSearch} className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="اسم المنتج — مثال: سماعات بلوتوث"
            className="min-h-[44px] w-full flex-1 rounded-xl border border-slate-200 px-3 text-[14px] focus:border-slate-400 focus:outline-none sm:w-auto"
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-[13px] font-medium text-white hover:bg-slate-800"
          >
            ابحث
          </button>
        </form>

        {searchMessage && (
          <p className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            {searchMessage}
          </p>
        )}

        {links.length > 0 && (
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {links.map((link) => (
              <a
                key={link.retailer}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="flex min-h-[56px] flex-col justify-center rounded-xl border border-slate-200 px-3 py-2 hover:border-slate-400 hover:bg-slate-50"
              >
                <span className="text-[13px] font-semibold text-slate-900">
                  {link.nameAr} ↗
                </span>
                <span className="text-[11px] text-slate-500">{link.kindAr}</span>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* 2 — read one page's published price */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3.5">
        <h2 className="mb-1 text-[14px] font-bold text-slate-900">
          ٢. اقرأ سعر صفحة منتج
        </h2>
        <p className="mb-2 text-[11px] text-slate-500">
          الصق رابط صفحة منتج عامة. تُقرأ البيانات المنظّمة التي ينشرها الموقع فقط،
          ويُحترم ملف robots.txt. بعض المتاجر ترفض القراءة الآلية — وهذا يُعرض كما هو.
        </p>

        <form onSubmit={readUrl} className="flex flex-wrap items-center gap-2">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            dir="ltr"
            className="min-h-[44px] w-full flex-1 rounded-xl border border-slate-200 px-3 text-[13px] focus:border-slate-400 focus:outline-none sm:w-auto"
          />
          <button
            type="submit"
            disabled={reading}
            className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-[13px] font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {reading ? 'جاري القراءة...' : 'اقرأ السعر'}
          </button>
        </form>

        {readResult && (
          <div
            className={`mt-2.5 rounded-xl border px-3 py-2.5 ${
              readResult.status === 'FOUND'
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            {readResult.status === 'FOUND' ? (
              <>
                <div className="ltr-num text-xl font-bold tabular-nums text-emerald-800">
                  {formatCurrency(readResult.price)}
                  {readResult.priceMax && ` – ${formatCurrency(readResult.priceMax)}`}
                </div>
                {readResult.title && (
                  <div className="mt-0.5 text-[12px] text-slate-700">{readResult.title}</div>
                )}
                <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500">
                  {readResult.retailerNameAr && <span>{readResult.retailerNameAr}</span>}
                  {readResult.availability && (
                    <span className="ltr-num">{readResult.availability}</span>
                  )}
                </div>
              </>
            ) : (
              <p className="text-[13px] text-slate-700">{readResult.message}</p>
            )}
          </div>
        )}
      </section>

      {/* 3 — record and compare */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3.5">
        <h2 className="mb-2 text-[14px] font-bold text-slate-900">٣. سجّل السعر وقارنه</h2>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[11px] text-slate-500">السعر المرصود</span>
            <input
              type="number"
              min={0}
              step="0.01"
              dir="ltr"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-[13px] tabular-nums focus:border-slate-400 focus:outline-none"
            />
          </label>

          <label className="block sm:col-span-2">
            <span className="mb-1 block text-[11px] text-slate-500">
              اربطه بمنتج لدينا (اختياري)
            </span>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-[13px] focus:border-slate-400 focus:outline-none"
            >
              <option value="">بدون ربط</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.nameAr}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => record(readResult?.status === 'FOUND' ? 'structured_data' : 'manual')}
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-[13px] font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? 'جاري الحفظ...' : 'سجّل السعر'}
          </button>
          <span className="self-center text-[11px] text-slate-400">
            {readResult?.status === 'FOUND'
              ? 'سيُحفظ كسعر مقروء من الموقع'
              : 'سيُحفظ كسعر مُدخل يدوياً'}
          </span>
        </div>

        {comparison && (
          <div className={`mt-3 rounded-xl border px-3 py-2.5 ${POSITION_LABELS[comparison.position].tone}`}>
            <div className="text-[13px] font-semibold">
              {POSITION_LABELS[comparison.position].text}
            </div>
            {comparison.sampleSize > 0 && (
              <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    ['سعرنا المقترح', formatCurrency(comparison.ourPrice)],
                    ['أقل سعر بالسوق', formatCurrency(comparison.marketMin)],
                    ['وسيط السوق', formatCurrency(comparison.marketMedian)],
                    ['أعلى سعر بالسوق', formatCurrency(comparison.marketMax)],
                  ] as Array<[string, string]>
                ).map(([label, value]) => (
                  <div key={label}>
                    <div className="text-[10px] opacity-75">{label}</div>
                    <div className="ltr-num text-[14px] font-bold tabular-nums">{value}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="ltr-num mt-1.5 text-[11px] opacity-75">
              مبني على {comparison.sampleSize} رصدة
            </div>
          </div>
        )}
      </section>

      {/* Recorded observations */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3.5">
        <h2 className="mb-2 text-[14px] font-bold text-slate-900">الأسعار المسجّلة</h2>

        {observations.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-slate-500">
            لم تسجّل أي سعر بعد.
          </p>
        ) : (
          <div className="scroll-x">
            <table className="w-full min-w-[560px] border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="px-2.5 py-2 text-start font-semibold text-slate-600">المنتج / العنوان</th>
                  <th className="px-2.5 py-2 text-start font-semibold text-slate-600">المتجر</th>
                  <th className="px-2.5 py-2 text-end font-semibold text-slate-600">السعر</th>
                  <th className="px-2.5 py-2 text-start font-semibold text-slate-600">المصدر</th>
                  <th className="px-2.5 py-2 text-start font-semibold text-slate-600">التاريخ</th>
                  <th className="px-2.5 py-2" />
                </tr>
              </thead>
              <tbody>
                {observations.map((o) => (
                  <tr key={o.id} className="border-b border-slate-100 last:border-0">
                    <td className="max-w-[220px] px-2.5 py-2">
                      <div className="truncate text-slate-800">
                        {o.productNameAr ?? o.title ?? NO_DATA}
                      </div>
                      <a
                        href={o.productUrl}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="ltr-num block truncate text-[10px] text-slate-400 hover:text-slate-600"
                      >
                        {o.productUrl}
                      </a>
                    </td>
                    <td className="px-2.5 py-2 text-slate-600">{o.retailer}</td>
                    <td className="ltr-num px-2.5 py-2 text-end font-semibold tabular-nums">
                      {formatCurrency(o.price)}
                    </td>
                    <td className="px-2.5 py-2">
                      {/* Provenance is always visible: a typed figure must never
                          look like one the retailer published. */}
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] ${
                          o.source === 'structured_data'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}
                      >
                        {SOURCE_LABELS[o.source]}
                      </span>
                    </td>
                    <td className="ltr-num px-2.5 py-2 tabular-nums text-slate-500">
                      {o.observedAt.slice(0, 10)}
                    </td>
                    <td className="px-2.5 py-2 text-end">
                      <button
                        type="button"
                        onClick={() => remove(o.id)}
                        aria-label="حذف"
                        className="min-h-[28px] rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-red-50 hover:text-red-700"
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
