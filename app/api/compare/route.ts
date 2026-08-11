import { sql } from '../../../src/db/client.ts';
import { requireUser } from '../../../src/lib/auth.ts';
import { handleApiError, jsonOk, ValidationError } from '../../../src/lib/api.ts';
import { loadConfig } from '../../../src/lib/config-store.ts';
import { mapProductRow } from '../../../src/lib/explorer-query.ts';
import { MAX_COMPARE_PRODUCTS, MIN_COMPARE_PRODUCTS } from '../../../src/core/compare.ts';

/**
 * Side-by-side comparison.
 *
 * The "best on X" verdicts are derived from the stored snapshot metrics using
 * the same rules as the core comparison engine, and claims about performance
 * are restricted to products whose sample is large enough to score.
 */
export async function GET(request: Request) {
  try {
    await requireUser();
    const config = await loadConfig();
    const url = new URL(request.url);

    const ids = (url.searchParams.get('ids') ?? '')
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, MAX_COMPARE_PRODUCTS);

    if (ids.length < MIN_COMPARE_PRODUCTS) {
      throw new ValidationError(
        `اختر من ${MIN_COMPARE_PRODUCTS} إلى ${MAX_COMPARE_PRODUCTS} منتجات للمقارنة.`,
      );
    }

    const rawPeriod = Number(url.searchParams.get('period'));
    const periodDays = [1, 7, 14, 30, 90].includes(rawPeriod) ? rawPeriod : 30;

    const [latest] = await sql`
      SELECT MAX(snapshot_date) AS snapshot_date
      FROM product_metric_snapshots WHERE period_days = ${periodDays}`;
    if (!latest?.snapshot_date) return jsonOk({ rows: [], insights: {} });

    const rows = await sql`
      SELECT
        p.id, p.sku, p.name_ar, p.name_en, p.brand, p.image_url,
        p.base_price, p.recommended_selling_price, p.listed_at,
        c.name_ar AS category_name_ar, c.name_en AS category_name_en,
        s.orders, s.delivered, s.delivery_rate, s.cancellation_rate, s.return_rate,
        s.growth, s.trend, s.available_stock, s.days_of_cover, s.stock_status,
        s.margin_rate, s.margin_per_unit, s.product_score, s.opportunity_score,
        s.score_band, s.confidence, s.scorable, s.competition, s.active_marketers,
        FALSE AS watched
      FROM product_metric_snapshots s
      JOIN products p ON p.id = s.product_id
      JOIN categories c ON c.id = p.category_id
      WHERE s.product_id = ANY(${ids})
        AND s.period_days = ${periodDays}
        AND s.snapshot_date = ${latest.snapshot_date}`;

    const products = rows.map(mapProductRow);

    const scorable = products.filter((p) => p.scorable);
    const bestBy = <T extends { id: number }>(
      pool: T[],
      pick: (p: T) => number | null,
    ): number | null => {
      let bestId: number | null = null;
      let bestValue = -Infinity;
      for (const item of pool) {
        const value = pick(item);
        if (value === null || !Number.isFinite(value)) continue;
        if (value > bestValue) {
          bestValue = value;
          bestId = item.id;
        }
      }
      return bestId;
    };

    const testable = scorable.filter(
      (p) =>
        p.orders >= config.goodForTesting.minSample &&
        (p.marginRate ?? 0) >= config.goodForTesting.minMargin &&
        (p.daysOfCover ?? 0) >= config.goodForTesting.minStockDays &&
        (p.competition === 'low' || p.competition === 'moderate'),
    );

    return jsonOk({
      periodDays,
      products,
      insights: {
        bestDelivery: bestBy(scorable, (p) => p.deliveryRate),
        bestMargin: bestBy(products, (p) => p.marginRate),
        bestMomentum: bestBy(scorable, (p) => p.growth),
        bestOpportunity: bestBy(scorable, (p) => p.opportunityScore),
        bestForTesting: bestBy(testable, (p) => p.opportunityScore),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
