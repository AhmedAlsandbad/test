'use client';

import { useEffect, useState } from 'react';
import type { ExplorerProduct } from '../src/lib/explorer-query.ts';
import {
  formatCurrency,
  formatGrowth,
  formatNumber,
  formatPercent,
  formatScore,
  COMPETITION_LABELS,
  NO_DATA,
} from '../src/lib/format.ts';

interface CompareResponse {
  products: ExplorerProduct[];
  insights: {
    bestDelivery: number | null;
    bestMargin: number | null;
    bestMomentum: number | null;
    bestOpportunity: number | null;
    bestForTesting: number | null;
  };
}

const INSIGHT_LABELS: Array<[keyof CompareResponse['insights'], string]> = [
  ['bestOpportunity', 'أفضل فرصة'],
  ['bestDelivery', 'أفضل توصيل'],
  ['bestMargin', 'أفضل هامش'],
  ['bestMomentum', 'أقوى زخم'],
  ['bestForTesting', 'الأنسب للتجربة'],
];

/**
 * Compare tray and modal.
 *
 * The "best on X" verdicts come from the API, which derives them from the same
 * stored metrics the table shows — nothing is decided in the browser.
 */
export function CompareTray({
  ids,
  period,
  onClear,
  onRemove,
}: {
  ids: number[];
  period: number;
  onClear: () => void;
  onRemove: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<CompareResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || ids.length < 2) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/compare?ids=${ids.join(',')}&period=${period}`)
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (!body.ok) {
          setError(body.error ?? 'تعذر تحميل المقارنة.');
          return;
        }
        setData(body.data as CompareResponse);
      })
      .catch(() => !cancelled && setError('تعذر الاتصال بالخادم.'))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [open, ids, period]);

  const rows: Array<[string, (p: ExplorerProduct) => string]> = [
    ['سعر التكلفة', (p) => formatCurrency(p.basePrice)],
    ['سعر البيع المقترح', (p) => formatCurrency(p.recommendedSellingPrice)],
    ['الربح لكل قطعة', (p) => formatCurrency(p.marginPerUnit)],
    ['الطلبات', (p) => formatNumber(p.orders)],
    ['تم التوصيل', (p) => formatNumber(p.delivered)],
    ['نسبة التوصيل', (p) => formatPercent(p.deliveryRate)],
    ['نسبة الإلغاء', (p) => formatPercent(p.cancellationRate)],
    ['نسبة الإرجاع', (p) => formatPercent(p.returnRate)],
    ['النمو', (p) => formatGrowth(p.growth)],
    ['المخزون', (p) => formatNumber(p.availableStock)],
    ['تقييم المنتج', (p) => (p.productScore === null ? NO_DATA : formatScore(p.productScore))],
    [
      'درجة الفرصة',
      (p) => (p.opportunityScore === null ? NO_DATA : formatScore(p.opportunityScore)),
    ],
    ['المنافسة', (p) => COMPETITION_LABELS[p.competition] ?? p.competition],
  ];

  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-3 py-2.5 shadow-lg">
        <div className="mx-auto flex w-full max-w-[1440px] items-center gap-2">
          <span className="ltr-num shrink-0 rounded-full bg-brand-600 px-2 py-0.5 text-[12px] font-semibold text-white">
            {ids.length}
          </span>
          <span className="shrink-0 text-[12px] text-slate-600">
            محدد للمقارنة {ids.length < 2 && '(اختر منتجاً آخر)'}
          </span>

          <div className="flex-1" />

          <button
            type="button"
            onClick={onClear}
            className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] text-slate-600 hover:bg-slate-50"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={ids.length < 2}
            onClick={() => setOpen(true)}
            className="shrink-0 rounded-lg bg-brand-600 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-brand-700 disabled:opacity-40"
          >
            قارن
          </button>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">مقارنة المنتجات</h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-[13px]"
              >
                إغلاق
              </button>
            </div>

            {loading && <div className="py-10 text-center text-sm text-slate-500">جاري التحميل...</div>}

            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700">
                {error}
              </div>
            )}

            {data && !loading && (
              <>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {INSIGHT_LABELS.map(([key, label]) => {
                    const winnerId = data.insights[key];
                    const winner = data.products.find((p) => p.id === winnerId);
                    return (
                      <span
                        key={key}
                        className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] text-emerald-800"
                      >
                        {label}:{' '}
                        <strong>{winner ? winner.nameAr : 'لا ينطبق'}</strong>
                      </span>
                    );
                  })}
                </div>

                <div className="scroll-x">
                  <table className="w-full min-w-[520px] border-collapse text-[12px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50">
                        <th className="px-2.5 py-2 text-start font-semibold text-slate-600">
                          المقياس
                        </th>
                        {data.products.map((p) => (
                          <th key={p.id} className="px-2.5 py-2 text-start font-semibold">
                            <div className="flex items-start gap-1">
                              <span className="line-clamp-2">{p.nameAr}</span>
                              <button
                                type="button"
                                onClick={() => onRemove(p.id)}
                                aria-label={`إزالة ${p.nameAr}`}
                                className="shrink-0 text-slate-400 hover:text-red-600"
                              >
                                ×
                              </button>
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(([label, render]) => (
                        <tr key={label} className="border-b border-slate-100 last:border-0">
                          <td className="px-2.5 py-2 text-slate-600">{label}</td>
                          {data.products.map((p) => (
                            <td
                              key={p.id}
                              className="ltr-num px-2.5 py-2 tabular-nums font-medium"
                            >
                              {render(p)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
