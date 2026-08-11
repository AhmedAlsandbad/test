'use client';

import { useEffect, useState } from 'react';
import type { ProductDetail } from '../src/lib/product-detail.ts';
import { TrendChart } from './TrendChart.tsx';
import { ProfitCalculator } from './ProfitCalculator.tsx';
import { CreativeLibrary } from './CreativeLibrary.tsx';
import {
  ScoreBadge,
  TrendChip,
  CompetitionChip,
  StockChip,
  BandLabel,
  ConfidenceChip,
  MetricCell,
} from './Metrics.tsx';
import {
  formatCurrency,
  formatDays,
  formatGrowth,
  formatNumber,
  formatPercent,
  NO_DATA,
  rateTone,
} from '../src/lib/format.ts';

type Tab = 'overview' | 'performance' | 'delivery' | 'stock' | 'profit' | 'creatives';

const TABS: Array<[Tab, string]> = [
  ['overview', 'نظرة عامة'],
  ['performance', 'الأداء'],
  ['delivery', 'التوصيل'],
  ['stock', 'المخزون'],
  ['profit', 'حاسبة الربح'],
  ['creatives', 'المواد الإعلانية'],
];

export function ProductDetailDrawer({
  productId,
  period,
  onClose,
}: {
  productId: number;
  period: number;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/products/${productId}?period=${period}`)
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (!body.ok) {
          setError(body.error ?? 'تعذر تحميل بيانات المنتج.');
          return;
        }
        setDetail(body.data as ProductDetail);
      })
      .catch(() => !cancelled && setError('تعذر الاتصال بالخادم.'))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [productId, period]);

  // Escape closes the drawer, matching normal dialog behaviour.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-start">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="تفاصيل المنتج"
        className="relative ms-auto flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-slate-200 p-4">
          <div className="min-w-0 flex-1">
            {loading ? (
              <div className="h-5 w-40 animate-pulse rounded bg-slate-200" />
            ) : (
              <>
                <h2 className="truncate text-base font-bold text-slate-900">
                  {detail?.product.nameAr ?? 'المنتج'}
                </h2>
                <p className="ltr-num truncate text-[11px] text-slate-500">
                  {detail?.product.sku}
                </p>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] hover:bg-slate-50"
          >
            إغلاق
          </button>
        </header>

        <nav className="scroll-x flex shrink-0 gap-1 border-b border-slate-200 px-3 py-2">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              aria-pressed={tab === key}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] transition ${
                tab === key
                  ? 'bg-brand-600 font-medium text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto p-4">
          {loading && (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700">
              {error}
            </div>
          )}

          {detail && !loading && (
            <>
              {detail.notEnoughData && (
                <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[13px] text-slate-600">
                  البيانات المتاحة لهذا المنتج غير كافية لحساب تقييم موثوق خلال هذه
                  الفترة. الأرقام المعروضة صحيحة لكنها مبنية على عينة صغيرة.
                </div>
              )}

              {tab === 'overview' && <OverviewTab detail={detail} />}
              {tab === 'performance' && <PerformanceTab detail={detail} />}
              {tab === 'delivery' && <DeliveryTab detail={detail} />}
              {tab === 'stock' && <StockTab detail={detail} />}
              {tab === 'profit' && (
                <ProfitCalculator
                  basePrice={detail.product.basePrice}
                  sellingPrice={detail.product.recommendedSellingPrice}
                  orders={detail.comparison.current.total}
                  confirmedOrders={detail.comparison.current.confirmed}
                  deliveredOrders={detail.comparison.current.delivered}
                />
              )}
              {tab === 'creatives' && <CreativeLibrary creatives={detail.creatives} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="mb-2 text-[13px] font-bold text-slate-800">{title}</h3>
      {children}
    </section>
  );
}

function OverviewTab({ detail }: { detail: ProductDetail }) {
  const p = detail.product;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ScoreBadge score={p.opportunityScore} label="الفرصة" size="lg" />
        <ScoreBadge score={p.productScore} label="التقييم" size="lg" />
        <BandLabel band={p.scoreBand} />
        <ConfidenceChip confidence={p.confidence} scorable={p.scorable} />
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
        <TrendChip trend={p.trend} growth={p.growth} />
        <CompetitionChip level={p.competition} />
        <StockChip status={p.stockStatus} stock={p.availableStock} />
      </div>

      <Section title="التسعير">
        <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 p-3">
          <MetricCell label="سعر التكلفة" value={formatCurrency(p.basePrice)} />
          <MetricCell label="سعر البيع المقترح" value={formatCurrency(p.recommendedSellingPrice)} />
          <MetricCell
            label="هامش الربح"
            value={formatCurrency(p.marginPerUnit)}
            tone="good"
            hint="الفرق بين سعر البيع المقترح وسعر التكلفة قبل مصاريف الإعلان"
          />
        </div>
      </Section>

      <Section title="الاتجاه اليومي">
        <TrendChart data={detail.trend} />
      </Section>

      <Section title="التصنيف">
        <p className="text-[13px] text-slate-600">
          {p.categoryNameAr}
          {p.brand && <span className="ltr-num ms-2 text-slate-400">{p.brand}</span>}
        </p>
      </Section>
    </>
  );
}

function PerformanceTab({ detail }: { detail: ProductDetail }) {
  const { current, previous, rates, previousRates, ordersChange, deliveredChange } =
    detail.comparison;

  const rows: Array<[string, string, string, string | null]> = [
    ['الطلبات', formatNumber(current.total), formatNumber(previous.total), formatGrowth(ordersChange)],
    ['المؤكدة', formatNumber(current.confirmed), formatNumber(previous.confirmed), null],
    ['تم التوصيل', formatNumber(current.delivered), formatNumber(previous.delivered), formatGrowth(deliveredChange)],
    ['الملغاة', formatNumber(current.cancelled), NO_DATA, null],
    ['المرتجعة', formatNumber(current.returned), NO_DATA, null],
    ['فشل التوصيل', formatNumber(current.failedDelivery), NO_DATA, null],
  ];

  return (
    <>
      <Section title="مقارنة بالفترة السابقة">
        <div className="scroll-x rounded-xl border border-slate-200">
          <table className="w-full min-w-[380px] border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="px-3 py-2 text-start font-semibold text-slate-600">المقياس</th>
                <th className="px-3 py-2 text-end font-semibold text-slate-600">الحالية</th>
                <th className="px-3 py-2 text-end font-semibold text-slate-600">السابقة</th>
                <th className="px-3 py-2 text-end font-semibold text-slate-600">التغير</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, currentValue, previousValue, changeValue]) => (
                <tr key={label} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2 text-slate-600">{label}</td>
                  <td className="ltr-num px-3 py-2 text-end font-semibold tabular-nums">
                    {currentValue}
                  </td>
                  <td className="ltr-num px-3 py-2 text-end tabular-nums text-slate-500">
                    {previousValue}
                  </td>
                  <td className="ltr-num px-3 py-2 text-end tabular-nums text-slate-600">
                    {changeValue ?? NO_DATA}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="المعدلات">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ['نسبة التأكيد', rates.confirmationRate, previousRates.confirmationRate],
              ['نسبة التوصيل', rates.deliveryRate, previousRates.deliveryRate],
              ['نسبة الإلغاء', rates.cancellationRate, null],
              ['نسبة الإرجاع', rates.returnRate, null],
            ] as Array<[string, number | null, number | null]>
          ).map(([label, value, prev]) => (
            <div key={label} className="rounded-xl border border-slate-200 p-3">
              <div className="text-[11px] text-slate-500">{label}</div>
              <div className="ltr-num text-lg font-bold tabular-nums text-slate-800">
                {formatPercent(value)}
              </div>
              {prev !== null && (
                <div className="ltr-num text-[11px] tabular-nums text-slate-400">
                  السابقة: {formatPercent(prev)}
                </div>
              )}
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

function DeliveryTab({ detail }: { detail: ProductDetail }) {
  if (detail.regions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-[13px] text-slate-500">
        لا توجد بيانات توصيل لهذه الفترة.
      </div>
    );
  }

  return (
    <Section title="أداء التوصيل حسب المنطقة">
      <div className="scroll-x rounded-xl border border-slate-200">
        <table className="w-full min-w-[380px] border-collapse text-[12px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="px-3 py-2 text-start font-semibold text-slate-600">المنطقة</th>
              <th className="px-3 py-2 text-end font-semibold text-slate-600">الطلبات</th>
              <th className="px-3 py-2 text-end font-semibold text-slate-600">موصلة</th>
              <th className="px-3 py-2 text-end font-semibold text-slate-600">النسبة</th>
            </tr>
          </thead>
          <tbody>
            {detail.regions.map((region) => (
              <tr key={region.region} className="border-b border-slate-100 last:border-0">
                <td className="px-3 py-2 font-medium text-slate-700">{region.region}</td>
                <td className="ltr-num px-3 py-2 text-end tabular-nums">
                  {formatNumber(region.orders)}
                </td>
                <td className="ltr-num px-3 py-2 text-end tabular-nums">
                  {formatNumber(region.delivered)}
                </td>
                <td className="px-3 py-2 text-end">
                  {/* Regions below the sample threshold show no rate at all,
                      rather than a percentage nobody should act on. */}
                  {region.scorable ? (
                    <span
                      className={`ltr-num tabular-nums font-semibold ${
                        {
                          good: 'text-emerald-700',
                          warn: 'text-amber-700',
                          bad: 'text-red-700',
                          none: 'text-slate-400',
                        }[rateTone(region.deliveryRate, { good: 0.8, bad: 0.6 })]
                      }`}
                    >
                      {formatPercent(region.deliveryRate)}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">بيانات غير كافية</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function StockTab({ detail }: { detail: ProductDetail }) {
  const s = detail.stock;
  return (
    <>
      <Section title="وضع المخزون">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] text-slate-500">المتاح</div>
            <div className="ltr-num text-lg font-bold tabular-nums">
              {formatNumber(s.available)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] text-slate-500">محجوز</div>
            <div className="ltr-num text-lg font-bold tabular-nums">
              {formatNumber(s.reserved)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] text-slate-500">مبيعات الفترة</div>
            <div className="ltr-num text-lg font-bold tabular-nums">
              {formatNumber(s.soldInPeriod)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] text-slate-500">متوسط المبيع اليومي</div>
            <div className="ltr-num text-lg font-bold tabular-nums">
              {s.averageDailySales === null ? NO_DATA : formatDays(s.averageDailySales)}
            </div>
          </div>
          <div className="col-span-2 rounded-xl border border-slate-200 p-3">
            <div className="text-[11px] text-slate-500">
              أيام التغطية المتوقعة <span className="text-slate-400">(تقديري)</span>
            </div>
            <div className="ltr-num text-lg font-bold tabular-nums">
              {s.daysOfCover === null ? NO_DATA : `${formatDays(s.daysOfCover)} يوم`}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              {s.estimatedFromUnitsOnly
                ? 'لا توجد مبيعات حديثة كافية لتقدير مدة التغطية.'
                : 'تقدير مبني على متوسط المبيعات الأخيرة، وقد يتغير مع تغير الطلب.'}
            </p>
          </div>
        </div>
      </Section>

      <div className="mt-2">
        <StockChip status={s.status} stock={s.available} />
      </div>

      {(s.status === 'low' || s.status === 'critical') &&
        detail.product.growth !== null &&
        detail.product.growth > 0 && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-800">
            الطلب على هذا المنتج في ازدياد بينما المخزون المتاح بدأ ينخفض.
          </div>
        )}
    </>
  );
}
