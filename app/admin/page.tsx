import { redirect } from 'next/navigation';
import { getCurrentUser } from '../../src/lib/auth.ts';
import { getAdminIntelligence } from '../../src/lib/admin-intelligence.ts';
import {
  formatGrowth,
  formatNumber,
  formatPercent,
  formatDays,
  formatScore,
  NO_DATA,
  STOCK_LABELS,
} from '../../src/lib/format.ts';

export const dynamic = 'force-dynamic';

const HEALTH_LABELS: Record<string, string> = {
  growing: 'ينمو',
  healthy: 'جيد',
  needs_support: 'يحتاج دعم',
  needs_reactivation: 'يحتاج إعادة تنشيط',
  inactive: 'غير نشط',
  high_cancellation: 'إلغاء مرتفع',
  high_return_risk: 'إرجاع مرتفع',
};

const HEALTH_TONES: Record<string, string> = {
  growing: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  healthy: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  needs_support: 'bg-amber-50 text-amber-700 border-amber-200',
  needs_reactivation: 'bg-amber-50 text-amber-700 border-amber-200',
  inactive: 'bg-slate-50 text-slate-600 border-slate-200',
  high_cancellation: 'bg-red-50 text-red-700 border-red-200',
  high_return_risk: 'bg-red-50 text-red-700 border-red-200',
};

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  // Server-side role gate. The API route enforces the same check independently.
  if (user.role !== 'admin') redirect('/tools/product-explorer');

  const data = await getAdminIntelligence();
  const o = data.overview;

  return (
    <div>
      <h1 className="mb-1 text-lg font-bold text-slate-900">ذكاء الإدارة</h1>
      <p className="mb-4 text-[13px] text-slate-500">
        مؤشرات المنصة وقوائم العمل — آخر ٣٠ يوم.
      </p>

      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {(
          [
            ['المنتجات', formatNumber(o.products)],
            ['المسوقون', formatNumber(o.marketers)],
            ['الطلبات', formatNumber(o.orders30d)],
            ['نسبة التوصيل', formatPercent(o.deliveryRate)],
            ['نسبة الإلغاء', formatPercent(o.cancellationRate)],
            ['نسبة الإرجاع', formatPercent(o.returnRate)],
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-[11px] text-slate-500">{label}</div>
            <div className="ltr-num text-lg font-bold tabular-nums text-slate-800">
              {value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Queue
          title="مخاطر المخزون"
          empty="لا توجد مخاطر مخزون حالياً."
          rows={data.stockRisks.map((r) => ({
            key: r.id,
            main: r.nameAr,
            secondary: `${STOCK_LABELS[r.stockStatus] ?? r.stockStatus}${
              r.daysOfCover !== null ? ` · ${formatDays(r.daysOfCover)} يوم` : ''
            }`,
            value: formatNumber(r.availableStock),
            tone: r.stockStatus === 'out_of_stock' ? 'bad' : 'warn',
          }))}
        />

        <Queue
          title="مشاكل التوصيل حسب المنطقة"
          empty="لا توجد مناطق بعينة كافية."
          rows={data.deliveryProblems.map((r) => ({
            key: r.region,
            main: r.region,
            secondary: `${formatNumber(r.delivered)} من ${formatNumber(r.orders)}`,
            value: formatPercent(r.deliveryRate),
            tone: (r.deliveryRate ?? 1) < 0.7 ? 'bad' : 'warn',
          }))}
        />

        <Queue
          title="منتجات تحتاج مراجعة"
          empty="لا توجد منتجات تحتاج مراجعة."
          rows={data.productsToReview.map((r) => ({
            key: r.id,
            main: r.nameAr,
            secondary: `إلغاء ${formatPercent(r.cancellationRate)} · إرجاع ${formatPercent(r.returnRate)}`,
            value: r.productScore === null ? NO_DATA : formatScore(r.productScore),
            tone: 'bad',
          }))}
        />

        <Queue
          title="منتجات تنمو بسرعة"
          empty="لا توجد منتجات بنمو سريع."
          rows={data.growingFast.map((r) => ({
            key: r.id,
            main: r.nameAr,
            secondary: `${formatNumber(r.orders)} طلب`,
            value: formatGrowth(r.growth),
            tone: 'good',
          }))}
        />

        <Queue
          title="منتجات يتراجع أداؤها"
          empty="لا توجد منتجات متراجعة."
          rows={data.losingPerformance.map((r) => ({
            key: r.id,
            main: r.nameAr,
            secondary: '',
            value: formatGrowth(r.growth),
            tone: 'bad',
          }))}
        />

        <Queue
          title="أداء شركات الشحن"
          empty="لا توجد بيانات شحن."
          rows={data.courierPerformance.map((r) => ({
            key: r.carrier,
            main: r.carrier.toUpperCase(),
            secondary: `${formatNumber(r.delivered)} من ${formatNumber(r.orders)}`,
            value: formatPercent(r.deliveryRate),
            tone: (r.deliveryRate ?? 1) < 0.75 ? 'warn' : 'good',
          }))}
        />
      </div>

      <section className="mt-5">
        <h2 className="mb-2 text-[13px] font-bold text-slate-800">صحة المسوقين</h2>
        <div className="scroll-x rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[620px] border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="px-3 py-2 text-start font-semibold text-slate-600">المسوق</th>
                <th className="px-3 py-2 text-start font-semibold text-slate-600">الحالة</th>
                <th className="px-3 py-2 text-end font-semibold text-slate-600">طلبات ٣٠ يوم</th>
                <th className="px-3 py-2 text-end font-semibold text-slate-600">التوصيل</th>
                <th className="px-3 py-2 text-end font-semibold text-slate-600">الإلغاء</th>
                <th className="px-3 py-2 text-end font-semibold text-slate-600">آخر طلب</th>
              </tr>
            </thead>
            <tbody>
              {data.marketerHealth.map((m) => (
                <tr key={m.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-800">{m.name}</div>
                    <div className="ltr-num text-[10px] text-slate-400">{m.email}</div>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] ${HEALTH_TONES[m.state]}`}
                    >
                      {HEALTH_LABELS[m.state]}
                    </span>
                  </td>
                  <td className="ltr-num px-3 py-2 text-end tabular-nums">
                    {formatNumber(m.orders30d)}
                  </td>
                  <td className="ltr-num px-3 py-2 text-end tabular-nums">
                    {formatPercent(m.deliveryRate)}
                  </td>
                  <td className="ltr-num px-3 py-2 text-end tabular-nums">
                    {formatPercent(m.cancellationRate)}
                  </td>
                  <td className="ltr-num px-3 py-2 text-end tabular-nums text-slate-500">
                    {m.daysSinceLastOrder === null
                      ? NO_DATA
                      : `${m.daysSinceLastOrder} يوم`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Queue({
  title,
  rows,
  empty,
}: {
  title: string;
  empty: string;
  rows: Array<{
    key: string | number;
    main: string;
    secondary: string;
    value: string;
    tone: 'good' | 'warn' | 'bad';
  }>;
}) {
  const toneClass = {
    good: 'text-emerald-700',
    warn: 'text-amber-700',
    bad: 'text-red-700',
  };

  return (
    <section>
      <h2 className="mb-2 text-[13px] font-bold text-slate-800">{title}</h2>
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-6 text-center text-[13px] text-slate-500">
          {empty}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-slate-800">
                  {row.main}
                </div>
                {row.secondary && (
                  <div className="ltr-num truncate text-[11px] text-slate-500">
                    {row.secondary}
                  </div>
                )}
              </div>
              <span
                className={`ltr-num shrink-0 text-[13px] font-bold tabular-nums ${toneClass[row.tone]}`}
              >
                {row.value}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
