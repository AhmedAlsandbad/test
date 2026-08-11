import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getCurrentUser } from '../../src/lib/auth.ts';
import { getMarketerDashboard } from '../../src/lib/marketer-dashboard.ts';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  formatGrowth,
  NO_DATA,
  STOCK_LABELS,
} from '../../src/lib/format.ts';

export const dynamic = 'force-dynamic';

const STATUS_LABELS: Record<string, string> = {
  pending: 'قيد الانتظار',
  confirmed: 'مؤكد',
  processing: 'قيد التجهيز',
  shipped: 'تم الشحن',
  out_for_delivery: 'خارج للتوصيل',
  delivered: 'تم التوصيل',
  cancelled: 'ملغي',
  returned: 'مرتجع',
  failed_delivery: 'فشل التوصيل',
};

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const data = await getMarketerDashboard(user.id);
  const t = data.totals;

  const tiles: Array<[string, string]> = [
    ['طلبات اليوم', formatNumber(t.ordersToday)],
    ['طلبات هذا الشهر', formatNumber(t.ordersThisMonth)],
    ['تم التوصيل', formatNumber(t.delivered)],
    ['قيد التنفيذ', formatNumber(t.pending)],
    ['ملغاة', formatNumber(t.cancelled)],
    ['مرتجعة', formatNumber(t.returned)],
    ['نسبة التوصيل', formatPercent(t.deliveryRate)],
    ['منتجاتي', formatNumber(t.productCount)],
  ];

  return (
    <div>
      <h1 className="mb-1 text-lg font-bold text-slate-900">لوحتي</h1>
      <p className="mb-4 text-[13px] text-slate-500">
        أهلاً {user.name} — ملخص أدائك على المنصة.
      </p>

      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-[11px] text-slate-500">{label}</div>
            <div className="ltr-num text-lg font-bold tabular-nums text-slate-800">
              {value}
            </div>
          </div>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-[11px] text-emerald-800">الأرباح المتاحة (طلبات موصلة)</div>
          <div className="ltr-num text-xl font-bold tabular-nums text-emerald-700">
            {formatCurrency(t.availableProfit)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">أرباح متوقعة (قيد التنفيذ)</div>
          <div className="ltr-num text-xl font-bold tabular-nums text-slate-700">
            {formatCurrency(t.estimatedProfit)}
          </div>
        </div>
      </div>

      <Section title="ملاحظات وتوصيات">
        <div className="space-y-1.5">
          {data.insights.map((insight, i) => (
            <div
              key={i}
              className={`rounded-lg border px-3 py-2 text-[13px] ${
                insight.kind === 'positive'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : insight.kind === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              {insight.text}
            </div>
          ))}
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="أفضل منتجاتك (٣٠ يوم)">
          {data.topProducts.length === 0 ? (
            <Empty text="لا توجد طلبات خلال آخر ٣٠ يوم." />
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {data.topProducts.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-3 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                    {p.nameAr}
                  </span>
                  <span className="ltr-num shrink-0 text-[12px] tabular-nums text-slate-500">
                    {formatNumber(p.delivered)} موصل
                  </span>
                  <span className="ltr-num shrink-0 text-[12px] font-semibold tabular-nums text-emerald-700">
                    {formatCurrency(p.profit)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="منتجات يتراجع أداؤها">
          {data.losingMomentum.length === 0 ? (
            <Empty text="لا توجد منتجات متراجعة حالياً." />
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {data.losingMomentum.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-3 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-[13px]">{p.nameAr}</span>
                  <span className="ltr-num shrink-0 text-[12px] font-semibold tabular-nums text-red-700">
                    {formatGrowth(p.growth)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="منتجات مخزونها منخفض">
          {data.lowStock.length === 0 ? (
            <Empty text="لا توجد تنبيهات مخزون." />
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {data.lowStock.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-3 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-[13px]">{p.nameAr}</span>
                  <span className="shrink-0 text-[11px] text-amber-700">
                    {STOCK_LABELS[p.stockStatus]}
                  </span>
                  <span className="ltr-num shrink-0 text-[12px] tabular-nums text-slate-500">
                    {formatNumber(p.availableStock)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="منتجات مرتفعة الإلغاء">
          {data.highCancellation.length === 0 ? (
            <Empty text="لا توجد منتجات تتجاوز معدل الإلغاء المرجعي." />
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {data.highCancellation.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-3 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-[13px]">{p.nameAr}</span>
                  <span className="ltr-num shrink-0 text-[12px] font-semibold tabular-nums text-red-700">
                    {formatPercent(p.cancellationRate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section title="أحدث الطلبات">
        {data.recentOrders.length === 0 ? (
          <Empty text="لا توجد طلبات بعد." />
        ) : (
          <div className="scroll-x rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[420px] border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="px-3 py-2 text-start font-semibold text-slate-600">المنتج</th>
                  <th className="px-3 py-2 text-start font-semibold text-slate-600">الحالة</th>
                  <th className="px-3 py-2 text-start font-semibold text-slate-600">المدينة</th>
                  <th className="px-3 py-2 text-start font-semibold text-slate-600">التاريخ</th>
                </tr>
              </thead>
              <tbody>
                {data.recentOrders.map((o) => (
                  <tr key={o.id} className="border-b border-slate-100 last:border-0">
                    <td className="max-w-[180px] truncate px-3 py-2">{o.productNameAr}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {STATUS_LABELS[o.status] ?? o.status}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{o.city}</td>
                    <td className="ltr-num px-3 py-2 tabular-nums text-slate-500">
                      {o.createdAt.slice(0, 10)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="mt-4">
        <Link
          href="/tools/product-explorer"
          className="inline-block rounded-xl bg-brand-600 px-4 py-2.5 text-[13px] font-medium text-white hover:bg-brand-700"
        >
          اكتشف منتجات جديدة
        </Link>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h2 className="mb-2 text-[13px] font-bold text-slate-800">{title}</h2>
      {children}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-6 text-center text-[13px] text-slate-500">
      {text}
    </div>
  );
}
