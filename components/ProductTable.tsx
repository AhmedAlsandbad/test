'use client';

import type { ExplorerProduct } from '../src/lib/explorer-query.ts';
import {
  formatCurrency,
  formatGrowth,
  formatNumber,
  formatPercent,
  formatScore,
  NO_DATA,
  COMPETITION_LABELS,
  rateTone,
} from '../src/lib/format.ts';

/**
 * Table view.
 *
 * Sorting is delegated to the backend via `onSort` — clicking a header changes
 * the query, it never reorders the current page in memory. The table scrolls
 * inside its own container so the page body never scrolls sideways.
 */

const COLUMNS: Array<{
  key: string;
  label: string;
  sortKey: string | null;
  align?: 'start' | 'end';
}> = [
  { key: 'product', label: 'المنتج', sortKey: null },
  { key: 'category', label: 'التصنيف', sortKey: null },
  { key: 'base', label: 'التكلفة', sortKey: null, align: 'end' },
  { key: 'sell', label: 'سعر البيع', sortKey: null, align: 'end' },
  { key: 'profit', label: 'الربح', sortKey: 'profit', align: 'end' },
  { key: 'orders', label: 'الطلبات', sortKey: 'orders', align: 'end' },
  { key: 'delivered', label: 'موصلة', sortKey: 'delivered', align: 'end' },
  { key: 'deliveryRate', label: 'التوصيل', sortKey: 'delivery_rate', align: 'end' },
  { key: 'cancelRate', label: 'الإلغاء', sortKey: 'cancellation_rate', align: 'end' },
  { key: 'returnRate', label: 'الإرجاع', sortKey: 'return_rate', align: 'end' },
  { key: 'growth', label: 'النمو', sortKey: 'growth', align: 'end' },
  { key: 'stock', label: 'المخزون', sortKey: 'stock', align: 'end' },
  { key: 'score', label: 'التقييم', sortKey: 'product_score', align: 'end' },
  { key: 'opportunity', label: 'الفرصة', sortKey: 'opportunity_score', align: 'end' },
  { key: 'competition', label: 'المنافسة', sortKey: null },
];

const toneClass = {
  good: 'text-emerald-700',
  warn: 'text-amber-700',
  bad: 'text-red-700',
  none: 'text-slate-400',
};

export function ProductTable({
  products,
  sort,
  onSort,
  onOpen,
  selected,
  onToggleSelect,
}: {
  products: ExplorerProduct[];
  sort: string;
  onSort: (key: string) => void;
  onOpen: (id: number) => void;
  selected: number[];
  onToggleSelect: (id: number) => void;
}) {
  return (
    <div className="scroll-x rounded-2xl border border-slate-200 bg-white">
      <table className="w-full min-w-[1100px] border-collapse text-[12px]">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50">
            <th className="w-8 px-2 py-2.5" />
            {COLUMNS.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={`whitespace-nowrap px-2.5 py-2.5 font-semibold text-slate-600 ${
                  col.align === 'end' ? 'text-end' : 'text-start'
                }`}
              >
                {col.sortKey ? (
                  <button
                    type="button"
                    onClick={() => onSort(col.sortKey!)}
                    className={`hover:text-brand-700 ${
                      sort === col.sortKey ? 'font-bold text-brand-700' : ''
                    }`}
                  >
                    {col.label}
                    {sort === col.sortKey && <span aria-hidden="true"> ▾</span>}
                  </button>
                ) : (
                  col.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr
              key={p.id}
              className="border-b border-slate-100 last:border-0 hover:bg-slate-50"
            >
              <td className="px-2 py-2">
                <input
                  type="checkbox"
                  checked={selected.includes(p.id)}
                  onChange={() => onToggleSelect(p.id)}
                  aria-label={`اختيار ${p.nameAr} للمقارنة`}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                />
              </td>
              <td className="max-w-[220px] px-2.5 py-2">
                <button
                  type="button"
                  onClick={() => onOpen(p.id)}
                  className="block w-full truncate text-start font-medium text-slate-900 hover:text-brand-700"
                >
                  {p.nameAr}
                </button>
                <span className="ltr-num block truncate text-[10px] text-slate-400">
                  {p.sku}
                </span>
              </td>
              <td className="max-w-[120px] truncate px-2.5 py-2 text-slate-600">
                {p.categoryNameAr}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end tabular-nums">
                {formatCurrency(p.basePrice)}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end tabular-nums">
                {formatCurrency(p.recommendedSellingPrice)}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end font-semibold tabular-nums text-emerald-700">
                {formatCurrency(p.marginPerUnit)}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end tabular-nums">
                {formatNumber(p.orders)}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end tabular-nums">
                {formatNumber(p.delivered)}
              </td>
              <td
                className={`ltr-num px-2.5 py-2 text-end tabular-nums ${
                  toneClass[rateTone(p.deliveryRate, { good: 0.8, bad: 0.6 })]
                }`}
              >
                {formatPercent(p.deliveryRate)}
              </td>
              <td
                className={`ltr-num px-2.5 py-2 text-end tabular-nums ${
                  toneClass[
                    rateTone(p.cancellationRate, { good: 0.1, bad: 0.25, inverse: true })
                  ]
                }`}
              >
                {formatPercent(p.cancellationRate)}
              </td>
              <td
                className={`ltr-num px-2.5 py-2 text-end tabular-nums ${
                  toneClass[
                    rateTone(p.returnRate, { good: 0.05, bad: 0.12, inverse: true })
                  ]
                }`}
              >
                {formatPercent(p.returnRate)}
              </td>
              <td
                className={`ltr-num px-2.5 py-2 text-end tabular-nums ${
                  p.growth === null
                    ? 'text-slate-400'
                    : p.growth > 0
                      ? 'text-emerald-700'
                      : 'text-red-700'
                }`}
              >
                {formatGrowth(p.growth)}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end tabular-nums">
                {formatNumber(p.availableStock)}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end font-semibold tabular-nums">
                {p.productScore === null ? (
                  <span className="text-slate-400" title="بيانات غير كافية">
                    {NO_DATA}
                  </span>
                ) : (
                  formatScore(p.productScore)
                )}
              </td>
              <td className="ltr-num px-2.5 py-2 text-end font-semibold tabular-nums">
                {p.opportunityScore === null ? (
                  <span className="text-slate-400" title="بيانات غير كافية">
                    {NO_DATA}
                  </span>
                ) : (
                  formatScore(p.opportunityScore)
                )}
              </td>
              <td className="whitespace-nowrap px-2.5 py-2 text-slate-600">
                {COMPETITION_LABELS[p.competition]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
