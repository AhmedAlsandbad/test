'use client';

import type { ExplorerProduct } from '../src/lib/explorer-query.ts';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  rateTone,
} from '../src/lib/format.ts';
import {
  ScoreDial,
  ScoreBadge,
  MetricCell,
  TrendChip,
  CompetitionChip,
  StockChip,
  ConfidenceChip,
} from './Metrics.tsx';

/**
 * Product result card.
 *
 * Visual hierarchy is deliberate and matches the brief's priority order:
 * product identity, then opportunity, then product score and momentum, then
 * margin, then delivery and stock, and only then the secondary operational
 * rates in smaller type.
 */
export function ProductCard({
  product,
  selected,
  onToggleSelect,
  onToggleWatch,
  onOpen,
}: {
  product: ExplorerProduct;
  selected: boolean;
  onToggleSelect: (id: number) => void;
  onToggleWatch: (product: ExplorerProduct) => void;
  onOpen: (id: number) => void;
}) {
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:border-brand-300 hover:shadow-md">
      <div className="flex items-start gap-3">
        <div
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-lg text-slate-400"
          aria-hidden="true"
        >
          {/* No image in the demo dataset; a neutral placeholder is honest
              about that rather than showing a stock photo. */}
          {product.nameAr.slice(0, 1)}
        </div>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpen(product.id)}
            className="block w-full py-1 text-start"
          >
            <h3 className="truncate text-sm font-bold text-slate-900 hover:text-brand-700">
              {product.nameAr}
            </h3>
          </button>
          <p className="truncate text-[11px] text-slate-500">
            {product.categoryNameAr}
            <span className="ltr-num mx-1 opacity-60">·</span>
            <span className="ltr-num">{product.sku}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onToggleWatch(product)}
          aria-pressed={product.watched}
          aria-label={product.watched ? 'إزالة من المحفوظة' : 'حفظ المنتج'}
          className={`shrink-0 rounded-lg border px-2 py-1.5 text-sm transition ${
            product.watched
              ? 'border-amber-300 bg-amber-50 text-amber-600'
              : 'border-slate-200 text-slate-400 hover:bg-slate-50'
          }`}
        >
          {product.watched ? '★' : '☆'}
        </button>
      </div>

      {/* Priority 2 and 3: the two scores, given the most visual weight. */}
      <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
        <ScoreDial score={product.opportunityScore} label="الفرصة" />
        <div className="flex flex-col items-end gap-1">
          <ScoreBadge score={product.productScore} label="التقييم" size="sm" />
          <ConfidenceChip
            confidence={product.confidence}
            scorable={product.scorable}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <TrendChip trend={product.trend} growth={product.growth} />
        <CompetitionChip level={product.competition} />
        <StockChip status={product.stockStatus} stock={product.availableStock} />
      </div>

      {/* Priority 5: margin, stated as the marketer's own economics. */}
      <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-2.5">
        <MetricCell label="سعر التكلفة" value={formatCurrency(product.basePrice)} />
        <MetricCell
          label="سعر البيع المقترح"
          value={formatCurrency(product.recommendedSellingPrice)}
        />
        <MetricCell
          label="الربح المتوقع"
          value={formatCurrency(product.marginPerUnit)}
          tone={product.marginPerUnit > 0 ? 'good' : 'bad'}
        />
      </div>

      {/* Priorities 6-8: operational rates, smaller and lower. */}
      <div className="grid grid-cols-4 gap-2 border-t border-slate-100 pt-2.5">
        <MetricCell label="الطلبات" value={formatNumber(product.orders)} />
        <MetricCell
          label="التوصيل"
          value={formatPercent(product.deliveryRate)}
          tone={rateTone(product.deliveryRate, { good: 0.8, bad: 0.6 })}
        />
        <MetricCell
          label="الإلغاء"
          value={formatPercent(product.cancellationRate)}
          tone={rateTone(product.cancellationRate, { good: 0.1, bad: 0.25, inverse: true })}
        />
        <MetricCell
          label="الإرجاع"
          value={formatPercent(product.returnRate)}
          tone={rateTone(product.returnRate, { good: 0.05, bad: 0.12, inverse: true })}
        />
      </div>

      <div className="mt-auto flex items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => onOpen(product.id)}
          className="flex-1 rounded-lg bg-brand-600 px-2.5 py-2 text-[12px] font-medium text-white hover:bg-brand-700"
        >
          التحليل
        </button>
        <button
          type="button"
          onClick={() => onToggleSelect(product.id)}
          aria-pressed={selected}
          className={`rounded-lg border px-2.5 py-2 text-[12px] font-medium transition ${
            selected
              ? 'border-brand-400 bg-brand-50 text-brand-700'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          {selected ? 'في المقارنة' : 'قارن'}
        </button>
      </div>
    </article>
  );
}
