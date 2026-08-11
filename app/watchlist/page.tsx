import { redirect } from 'next/navigation';
import Link from 'next/link';
import { sql } from '../../src/db/client.ts';
import { getCurrentUser } from '../../src/lib/auth.ts';
import { mapProductRow } from '../../src/lib/explorer-query.ts';
import {
  formatCurrency,
  formatGrowth,
  formatNumber,
  formatPercent,
  formatScore,
  NO_DATA,
  COMPETITION_LABELS,
  STOCK_LABELS,
} from '../../src/lib/format.ts';
import { WatchlistRemoveButton } from '../../components/WatchlistRemoveButton.tsx';

export const dynamic = 'force-dynamic';

const PERIOD = 30;

export default async function WatchlistPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [latest] = await sql`
    SELECT MAX(snapshot_date) AS d FROM product_metric_snapshots WHERE period_days = ${PERIOD}`;

  const rows = latest?.d
    ? await sql`
        SELECT
          p.id, p.sku, p.name_ar, p.name_en, p.brand, p.image_url,
          p.base_price, p.recommended_selling_price, p.listed_at,
          c.name_ar AS category_name_ar, c.name_en AS category_name_en,
          s.orders, s.delivered, s.delivery_rate, s.cancellation_rate, s.return_rate,
          s.growth, s.trend, s.available_stock, s.days_of_cover, s.stock_status,
          s.margin_rate, s.margin_per_unit, s.product_score, s.opportunity_score,
          s.score_band, s.confidence, s.scorable, s.competition, s.active_marketers,
          TRUE AS watched, w.created_at AS saved_at, w.snapshot_at_save
        FROM product_watchlists w
        JOIN products p ON p.id = w.product_id
        JOIN categories c ON c.id = p.category_id
        LEFT JOIN product_metric_snapshots s
          ON s.product_id = p.id AND s.period_days = ${PERIOD} AND s.snapshot_date = ${latest.d}
        WHERE w.marketer_id = ${user.id}
        ORDER BY w.created_at DESC`
    : [];

  if (rows.length === 0) {
    return (
      <div>
        <h1 className="mb-1 text-lg font-bold">المنتجات المحفوظة</h1>
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
          <p className="text-sm text-slate-600">لم تحفظ أي منتج بعد.</p>
          <Link
            href="/tools/product-explorer"
            className="mt-4 inline-block rounded-xl bg-brand-600 px-4 py-2 text-[13px] font-medium text-white"
          >
            استكشف المنتجات
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-1 text-lg font-bold">المنتجات المحفوظة</h1>
      <p className="mb-4 text-[13px] text-slate-500">
        التغيرات معروضة مقارنة بلحظة حفظ المنتج.
      </p>

      <div className="space-y-2.5">
        {rows.map((row) => {
          const product = mapProductRow(row);
          const saved = (row.snapshot_at_save ?? null) as Record<string, unknown> | null;

          const delta = (now: number | null, key: string): number | null => {
            if (!saved) return null;
            const before = saved[key];
            if (before === null || before === undefined || now === null) return null;
            return now - Number(before);
          };

          const changes: Array<[string, number | null, 'up_good' | 'up_bad']> = [
            ['الفرصة', delta(product.opportunityScore, 'opportunityScore'), 'up_good'],
            ['التقييم', delta(product.productScore, 'productScore'), 'up_good'],
            ['المخزون', delta(product.availableStock, 'availableStock'), 'up_good'],
            [
              'السعر المقترح',
              delta(product.recommendedSellingPrice, 'recommendedSellingPrice'),
              'up_good',
            ],
          ];

          const competitionChanged =
            saved && saved.competition !== undefined && saved.competition !== null
              ? String(saved.competition) !== product.competition
              : false;

          return (
            <article
              key={product.id}
              className="rounded-2xl border border-slate-200 bg-white p-3.5"
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-sm font-bold text-slate-900">
                    {product.nameAr}
                  </h2>
                  <p className="ltr-num truncate text-[11px] text-slate-500">
                    {product.sku}
                  </p>
                </div>
                <WatchlistRemoveButton productId={product.id} />
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Cell label="الفرصة" value={product.opportunityScore === null ? NO_DATA : formatScore(product.opportunityScore)} />
                <Cell label="التقييم" value={product.productScore === null ? NO_DATA : formatScore(product.productScore)} />
                <Cell label="النمو" value={formatGrowth(product.growth)} />
                <Cell label="سعر البيع" value={formatCurrency(product.recommendedSellingPrice)} />
                <Cell label="المخزون" value={formatNumber(product.availableStock)} />
                <Cell label="حالة المخزون" value={STOCK_LABELS[product.stockStatus] ?? NO_DATA} />
                <Cell label="التوصيل" value={formatPercent(product.deliveryRate)} />
                <Cell label="المنافسة" value={COMPETITION_LABELS[product.competition] ?? NO_DATA} />
              </div>

              {/* Change detection: only differences worth noticing are shown. */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {changes.map(([label, value]) =>
                  value === null || Math.abs(value) < 0.5 ? null : (
                    <span
                      key={label}
                      className={`ltr-num rounded-full border px-2 py-0.5 text-[11px] tabular-nums ${
                        value > 0
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {label} {value > 0 ? '+' : ''}
                      {Math.round(value)}
                    </span>
                  ),
                )}
                {competitionChanged && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">
                    تغيّر مستوى المنافسة
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[10px] text-slate-500">{label}</div>
      <div className="ltr-num truncate text-[13px] font-semibold tabular-nums text-slate-800">
        {value}
      </div>
    </div>
  );
}
