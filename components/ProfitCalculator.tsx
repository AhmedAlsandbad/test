'use client';

import { useEffect, useState } from 'react';
import { formatCurrency, formatPercent, NO_DATA } from '../src/lib/format.ts';

/**
 * Profit calculator UI.
 *
 * Calculation happens server-side through the shared engine — the browser
 * never reimplements the formulas, so what is shown here always agrees with
 * the scoring pipeline.
 */

interface ProfitResult {
  revenue: number;
  grossMargin: number;
  netProfit: number;
  netProfitPerDeliveredOrder: number | null;
  grossMarginPerDeliveredOrder: number | null;
  costPerOrder: number | null;
  costPerConfirmedOrder: number | null;
  cpa: number | null;
  roas: number | null;
  roi: number | null;
  breakEvenCpa: number | null;
  breakEvenRoas: number | null;
  breakEvenDeliveredOrders: number | null;
  confirmationRate: number | null;
  deliveryRate: number | null;
  warnings: string[];
}

const WARNING_TEXT: Record<string, string> = {
  no_margin_at_current_prices: 'لا يوجد هامش ربح بالأسعار الحالية — لن تصل نقطة التعادل مهما كان الإنفاق.',
  selling_price_below_base_price: 'سعر البيع أقل من سعر التكلفة.',
  confirmed_orders_exceed_orders: 'عدد الطلبات المؤكدة أكبر من إجمالي الطلبات.',
  delivered_orders_exceed_confirmed_orders: 'عدد الطلبات الموصلة أكبر من الطلبات المؤكدة.',
};

export function ProfitCalculator({
  basePrice,
  sellingPrice,
  orders,
  confirmedOrders,
  deliveredOrders,
}: {
  basePrice: number;
  sellingPrice: number;
  orders: number;
  confirmedOrders: number;
  deliveredOrders: number;
}) {
  const [form, setForm] = useState({
    basePrice: String(basePrice),
    sellingPrice: String(sellingPrice),
    adSpend: '1000',
    orders: String(orders),
    confirmedOrders: String(confirmedOrders),
    deliveredOrders: String(deliveredOrders),
    shippingCostPerDeliveredOrder: '',
  });

  const [result, setResult] = useState<ProfitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch('/api/calculator', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            basePrice: Number(form.basePrice) || 0,
            sellingPrice: Number(form.sellingPrice) || 0,
            adSpend: Number(form.adSpend) || 0,
            orders: Number(form.orders) || 0,
            confirmedOrders: Number(form.confirmedOrders) || 0,
            deliveredOrders: Number(form.deliveredOrders) || 0,
            shippingCostPerDeliveredOrder:
              form.shippingCostPerDeliveredOrder === ''
                ? undefined
                : Number(form.shippingCostPerDeliveredOrder) || 0,
          }),
        });
        const body = await response.json();
        if (cancelled) return;
        if (!body.ok) {
          setError(body.error ?? 'تعذر حساب الأرباح.');
          setResult(null);
          return;
        }
        setResult(body.data as ProfitResult);
      } catch {
        if (!cancelled) setError('تعذر الاتصال بالخادم.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form]);

  const field = (
    key: keyof typeof form,
    label: string,
    suffix?: string,
  ) => (
    <label className="block">
      <span className="mb-1 block text-[11px] text-slate-500">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          dir="ltr"
          value={form[key]}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[13px] tabular-nums focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-200"
        />
        {suffix && <span className="shrink-0 text-[11px] text-slate-400">{suffix}</span>}
      </div>
    </label>
  );

  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3">
        {field('basePrice', 'سعر التكلفة', 'SAR')}
        {field('sellingPrice', 'سعر البيع', 'SAR')}
        {field('adSpend', 'مصروف الإعلان', 'SAR')}
        {field('shippingCostPerDeliveredOrder', 'شحن يدفعه المسوق', 'SAR')}
        {field('orders', 'الطلبات')}
        {field('confirmedOrders', 'الطلبات المؤكدة')}
        {field('deliveredOrders', 'الطلبات الموصلة')}
      </div>

      <p className="mb-3 text-[11px] text-slate-400">
        الحاسبة تعرض اقتصاديات المسوق فقط ولا تشمل تكاليف التخزين أو التشغيل
        الداخلي للمنصة.
      </p>

      {error && (
        <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700">
          {error}
        </div>
      )}

      {result && (
        <>
          {result.warnings.length > 0 && (
            <div className="mb-3 space-y-1">
              {result.warnings.map((w) => (
                <div
                  key={w}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-800"
                >
                  {WARNING_TEXT[w] ?? w}
                </div>
              ))}
            </div>
          )}

          <div
            className={`mb-3 rounded-xl border p-3 ${
              result.netProfit >= 0
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-red-200 bg-red-50'
            } ${loading ? 'opacity-60' : ''}`}
          >
            <div className="text-[11px] text-slate-600">صافي الربح المتوقع</div>
            <div
              className={`ltr-num text-2xl font-bold tabular-nums ${
                result.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatCurrency(result.netProfit)}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(
              [
                ['الإيراد', formatCurrency(result.revenue)],
                ['الهامش قبل الإعلان', formatCurrency(result.grossMargin)],
                ['ربح كل طلب موصل', formatCurrency(result.netProfitPerDeliveredOrder)],
                ['CPA', formatCurrency(result.cpa)],
                ['تكلفة الطلب المؤكد', formatCurrency(result.costPerConfirmedOrder)],
                ['ROAS', result.roas === null ? NO_DATA : result.roas.toFixed(2)],
                ['ROI', formatPercent(result.roi)],
                ['CPA عند التعادل', formatCurrency(result.breakEvenCpa)],
                [
                  'ROAS عند التعادل',
                  result.breakEvenRoas === null ? NO_DATA : result.breakEvenRoas.toFixed(2),
                ],
                [
                  'طلبات التعادل',
                  result.breakEvenDeliveredOrders === null
                    ? NO_DATA
                    : String(result.breakEvenDeliveredOrders),
                ],
                ['نسبة التأكيد', formatPercent(result.confirmationRate)],
                ['نسبة التوصيل', formatPercent(result.deliveryRate)],
              ] as Array<[string, string]>
            ).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-slate-200 p-2.5">
                {/* Latin metric names stay LTR so CPA/ROAS/ROI read correctly. */}
                <div className="text-[10px] text-slate-500">
                  <span className="ltr-num">{label}</span>
                </div>
                <div className="ltr-num text-[15px] font-bold tabular-nums text-slate-800">
                  {value}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
