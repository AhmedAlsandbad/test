/**
 * Analytics aggregation job.
 *
 * Recomputes product metric snapshots, regional delivery snapshots and daily
 * trend stats from raw orders. The explorer never touches the orders table —
 * it reads only what this job writes, which is what keeps filtering and
 * sorting indexable at scale.
 *
 * Intended to run on a schedule (hourly for short periods, daily for 30/90).
 * Safe to re-run: every write is an upsert keyed on
 * (product_id, period_days, snapshot_date).
 *
 * Aggregation is done in SQL over the whole catalogue per period — one query
 * per period rather than one per product — then scored in JS by the same pure
 * functions the tests cover.
 */

import { sql } from '../src/db/client.ts';
import { CONFIRMED_STATUSES } from '../src/core/order-status.ts';
import { loadConfig } from '../src/lib/config-store.ts';
import { computeProductScore } from '../src/core/product-score.ts';
import { computeOpportunityScore } from '../src/core/opportunity-score.ts';
import { computeSaturation } from '../src/core/saturation.ts';
import { computeStockIntelligence } from '../src/core/stock.ts';
import { computeGrowth, computeRates, assessConfidence } from '../src/core/metrics.ts';
import { expectedMarginRate } from '../src/core/profit-calculator.ts';
import type { ProductMetricInput } from '../src/types/metrics.ts';

export const PERIODS = [1, 7, 14, 30, 90] as const;

const CONFIRMED = [...CONFIRMED_STATUSES];

interface AggregateRow {
  product_id: number;
  base_price: string;
  recommended_selling_price: string;
  listed_at: Date;
  available: number | null;
  reserved: number | null;
  orders: number;
  confirmed: number;
  delivered: number;
  cancelled: number;
  returned: number;
  failed_delivery: number;
  prev_orders: number;
  prev_confirmed: number;
  prev_delivered: number;
  active_marketers: number;
  new_marketers: number;
  top_marketer_orders: number;
}

async function aggregatePeriod(periodDays: number, snapshotDate: string) {
  const config = await loadConfig();

  const rows = (await sql`
    WITH bounds AS (
      SELECT
        NOW() - (${periodDays} * INTERVAL '1 day') AS current_start,
        NOW() - (${periodDays * 2} * INTERVAL '1 day') AS previous_start
    ),
    current_orders AS (
      SELECT
        o.product_id,
        COUNT(*)::int AS orders,
        COUNT(*) FILTER (WHERE o.status = ANY(${CONFIRMED}))::int AS confirmed,
        COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
        COUNT(*) FILTER (WHERE o.status = 'cancelled')::int AS cancelled,
        COUNT(*) FILTER (WHERE o.status = 'returned')::int AS returned,
        COUNT(*) FILTER (WHERE o.status = 'failed_delivery')::int AS failed_delivery,
        COUNT(DISTINCT o.marketer_id)::int AS active_marketers
      FROM orders o, bounds b
      WHERE o.created_at >= b.current_start
      GROUP BY o.product_id
    ),
    previous_orders AS (
      SELECT
        o.product_id,
        COUNT(*)::int AS prev_orders,
        COUNT(*) FILTER (WHERE o.status = ANY(${CONFIRMED}))::int AS prev_confirmed,
        COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS prev_delivered
      FROM orders o, bounds b
      WHERE o.created_at >= b.previous_start AND o.created_at < b.current_start
      GROUP BY o.product_id
    ),
    -- A marketer is "new" to a product when their first-ever order for it
    -- falls inside the current period.
    first_seen AS (
      SELECT product_id, marketer_id, MIN(created_at) AS first_order
      FROM orders GROUP BY product_id, marketer_id
    ),
    new_marketers AS (
      SELECT f.product_id, COUNT(*)::int AS new_marketers
      FROM first_seen f, bounds b
      WHERE f.first_order >= b.current_start
      GROUP BY f.product_id
    ),
    -- Largest single marketer's order count, for concentration analysis.
    marketer_totals AS (
      SELECT o.product_id, o.marketer_id, COUNT(*)::int AS n
      FROM orders o, bounds b
      WHERE o.created_at >= b.current_start
      GROUP BY o.product_id, o.marketer_id
    ),
    top_marketer AS (
      SELECT product_id, MAX(n)::int AS top_marketer_orders
      FROM marketer_totals GROUP BY product_id
    )
    SELECT
      p.id AS product_id,
      p.base_price,
      p.recommended_selling_price,
      p.listed_at,
      i.available,
      i.reserved,
      COALESCE(c.orders, 0) AS orders,
      COALESCE(c.confirmed, 0) AS confirmed,
      COALESCE(c.delivered, 0) AS delivered,
      COALESCE(c.cancelled, 0) AS cancelled,
      COALESCE(c.returned, 0) AS returned,
      COALESCE(c.failed_delivery, 0) AS failed_delivery,
      COALESCE(pr.prev_orders, 0) AS prev_orders,
      COALESCE(pr.prev_confirmed, 0) AS prev_confirmed,
      COALESCE(pr.prev_delivered, 0) AS prev_delivered,
      COALESCE(c.active_marketers, 0) AS active_marketers,
      COALESCE(nm.new_marketers, 0) AS new_marketers,
      COALESCE(tm.top_marketer_orders, 0) AS top_marketer_orders
    FROM products p
    LEFT JOIN inventory i ON i.product_id = p.id
    LEFT JOIN current_orders c ON c.product_id = p.id
    LEFT JOIN previous_orders pr ON pr.product_id = p.id
    LEFT JOIN new_marketers nm ON nm.product_id = p.id
    LEFT JOIN top_marketer tm ON tm.product_id = p.id
    WHERE p.active = TRUE
  `) as unknown as AggregateRow[];

  const now = Date.now();
  const snapshots = rows.map((row) => {
    const ageDays = Math.max(
      0,
      Math.floor((now - new Date(row.listed_at).getTime()) / 86400_000),
    );

    const input: ProductMetricInput = {
      productId: String(row.product_id),
      current: {
        total: row.orders,
        confirmed: row.confirmed,
        delivered: row.delivered,
        cancelled: row.cancelled,
        returned: row.returned,
        failedDelivery: row.failed_delivery,
      },
      previous: {
        total: row.prev_orders,
        confirmed: row.prev_confirmed,
        delivered: row.prev_delivered,
        cancelled: 0,
        returned: 0,
        failedDelivery: 0,
      },
      stock: {
        available: row.available ?? 0,
        reserved: row.reserved ?? 0,
        soldInWindow: row.delivered,
        windowDays: periodDays,
      },
      pricing: {
        basePrice: Number(row.base_price),
        recommendedSellingPrice: Number(row.recommended_selling_price),
      },
      adoption: {
        activeMarketers: row.active_marketers,
        newMarketers: row.new_marketers,
        topMarketerOrderShare:
          row.orders > 0 ? row.top_marketer_orders / row.orders : null,
      },
      ageDays,
    };

    const rates = computeRates(input.current);
    const stock = computeStockIntelligence(input.stock, config);
    const saturation = computeSaturation(input.adoption, config);
    const growth = computeGrowth(
      row.orders,
      row.prev_orders,
      ageDays,
      config,
      periodDays,
    );
    const product = computeProductScore(input, config);
    const opportunity = computeOpportunityScore(input, config, product.score);
    const confidence = assessConfidence(row.orders, config);
    const marginRate = expectedMarginRate(
      input.pricing.basePrice,
      input.pricing.recommendedSellingPrice,
    );

    return {
      product_id: row.product_id,
      period_days: periodDays,
      snapshot_date: snapshotDate,
      orders: row.orders,
      confirmed: row.confirmed,
      delivered: row.delivered,
      cancelled: row.cancelled,
      returned: row.returned,
      failed_delivery: row.failed_delivery,
      prev_orders: row.prev_orders,
      prev_confirmed: row.prev_confirmed,
      prev_delivered: row.prev_delivered,
      delivery_rate: rates.deliveryRate,
      cancellation_rate: rates.cancellationRate,
      return_rate: rates.returnRate,
      confirmation_rate: rates.confirmationRate,
      growth: growth.growth,
      trend: growth.trend,
      available_stock: stock.available,
      days_of_cover: stock.daysOfCover === null ? null : Number(stock.daysOfCover.toFixed(2)),
      stock_status: stock.status,
      margin_rate: marginRate,
      margin_per_unit:
        input.pricing.recommendedSellingPrice - input.pricing.basePrice,
      active_marketers: saturation.activeMarketers,
      new_marketers: saturation.newMarketers,
      competition: saturation.level,
      product_score: product.score === null ? null : Number(product.score.toFixed(2)),
      opportunity_score:
        opportunity.score === null ? null : Number(opportunity.score.toFixed(2)),
      score_band: product.band,
      confidence: confidence.level,
      scorable: confidence.scorable,
      factors: JSON.stringify({
        product: product.factors,
        opportunity: opportunity.factors,
      }),
    };
  });

  for (let i = 0; i < snapshots.length; i += 200) {
    const chunk = snapshots.slice(i, i + 200);
    await sql`
      INSERT INTO product_metric_snapshots ${sql(chunk)}
      ON CONFLICT (product_id, period_days, snapshot_date) DO UPDATE SET
        orders = EXCLUDED.orders,
        confirmed = EXCLUDED.confirmed,
        delivered = EXCLUDED.delivered,
        cancelled = EXCLUDED.cancelled,
        returned = EXCLUDED.returned,
        failed_delivery = EXCLUDED.failed_delivery,
        prev_orders = EXCLUDED.prev_orders,
        prev_confirmed = EXCLUDED.prev_confirmed,
        prev_delivered = EXCLUDED.prev_delivered,
        delivery_rate = EXCLUDED.delivery_rate,
        cancellation_rate = EXCLUDED.cancellation_rate,
        return_rate = EXCLUDED.return_rate,
        confirmation_rate = EXCLUDED.confirmation_rate,
        growth = EXCLUDED.growth,
        trend = EXCLUDED.trend,
        available_stock = EXCLUDED.available_stock,
        days_of_cover = EXCLUDED.days_of_cover,
        stock_status = EXCLUDED.stock_status,
        margin_rate = EXCLUDED.margin_rate,
        margin_per_unit = EXCLUDED.margin_per_unit,
        active_marketers = EXCLUDED.active_marketers,
        new_marketers = EXCLUDED.new_marketers,
        competition = EXCLUDED.competition,
        product_score = EXCLUDED.product_score,
        opportunity_score = EXCLUDED.opportunity_score,
        score_band = EXCLUDED.score_band,
        confidence = EXCLUDED.confidence,
        scorable = EXCLUDED.scorable,
        factors = EXCLUDED.factors,
        computed_at = NOW()`;
  }

  return snapshots.length;
}

/** Per-region delivery performance, with the regional sample-size gate. */
async function aggregateRegions(periodDays: number, snapshotDate: string) {
  const config = await loadConfig();

  await sql`
    INSERT INTO delivery_metric_snapshots
      (product_id, period_days, snapshot_date, region, city, orders, delivered, delivery_rate, scorable)
    SELECT
      o.product_id,
      ${periodDays},
      ${snapshotDate}::date,
      o.region,
      NULL,
      COUNT(*) FILTER (WHERE o.status = ANY(${CONFIRMED}))::int AS orders,
      COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
      CASE
        WHEN COUNT(*) FILTER (WHERE o.status = ANY(${CONFIRMED})) > 0
        THEN ROUND(
          COUNT(*) FILTER (WHERE o.status = 'delivered')::numeric
          / COUNT(*) FILTER (WHERE o.status = ANY(${CONFIRMED}))::numeric, 4)
        ELSE NULL
      END,
      COUNT(*) FILTER (WHERE o.status = ANY(${CONFIRMED})) >= ${config.confidence.minimumRegionSample}
    FROM orders o
    WHERE o.created_at >= NOW() - (${periodDays} * INTERVAL '1 day')
    GROUP BY o.product_id, o.region
    ON CONFLICT (product_id, period_days, snapshot_date, region) DO UPDATE SET
      orders = EXCLUDED.orders,
      delivered = EXCLUDED.delivered,
      delivery_rate = EXCLUDED.delivery_rate,
      scorable = EXCLUDED.scorable`;
}

/** Daily counts powering the trend chart. */
async function aggregateDaily() {
  await sql`
    INSERT INTO product_daily_stats (product_id, day, orders, delivered)
    SELECT
      o.product_id,
      o.created_at::date AS day,
      COUNT(*)::int,
      COUNT(*) FILTER (WHERE o.status = 'delivered')::int
    FROM orders o
    WHERE o.created_at >= NOW() - INTERVAL '120 days'
    GROUP BY o.product_id, o.created_at::date
    ON CONFLICT (product_id, day) DO UPDATE SET
      orders = EXCLUDED.orders,
      delivered = EXCLUDED.delivered`;
}

export async function runAggregation(): Promise<void> {
  const snapshotDate = new Date().toISOString().slice(0, 10);
  const started = Date.now();

  for (const periodDays of PERIODS) {
    const count = await aggregatePeriod(periodDays, snapshotDate);
    await aggregateRegions(periodDays, snapshotDate);
    console.log(`  period ${periodDays}d: ${count} product snapshots`);
  }

  await aggregateDaily();
  console.log(`Aggregation finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

// Only run when invoked directly, so the API can import runAggregation.
if (process.argv[1]?.endsWith('aggregate.ts')) {
  runAggregation()
    .then(() => sql.end())
    .catch((error) => {
      console.error('Aggregation failed:', error);
      process.exit(1);
    });
}
