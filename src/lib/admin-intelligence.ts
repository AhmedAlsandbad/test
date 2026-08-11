/**
 * Admin intelligence.
 *
 * Admin-only. This is the one module permitted to surface marketer identities
 * and cross-marketer aggregates, and every caller must pass `requireAdmin()`
 * before reaching it.
 */

import { sql } from '../db/client.ts';
import { CONFIRMED_STATUSES } from '../core/order-status.ts';
import { loadConfig } from './config-store.ts';

export type MarketerHealthState =
  | 'growing'
  | 'healthy'
  | 'needs_support'
  | 'needs_reactivation'
  | 'inactive'
  | 'high_cancellation'
  | 'high_return_risk';

export interface AdminIntelligence {
  overview: {
    products: number;
    marketers: number;
    orders30d: number;
    deliveryRate: number | null;
    cancellationRate: number | null;
    returnRate: number | null;
  };
  stockRisks: Array<{
    id: number;
    nameAr: string;
    availableStock: number;
    daysOfCover: number | null;
    stockStatus: string;
    growth: number | null;
  }>;
  deliveryProblems: Array<{
    region: string;
    orders: number;
    delivered: number;
    deliveryRate: number | null;
  }>;
  productsToReview: Array<{
    id: number;
    nameAr: string;
    productScore: number | null;
    cancellationRate: number | null;
    returnRate: number | null;
  }>;
  growingFast: Array<{ id: number; nameAr: string; growth: number | null; orders: number }>;
  losingPerformance: Array<{ id: number; nameAr: string; growth: number | null }>;
  marketerHealth: Array<{
    id: number;
    name: string;
    email: string;
    state: MarketerHealthState;
    orders30d: number;
    deliveryRate: number | null;
    cancellationRate: number | null;
    daysSinceLastOrder: number | null;
  }>;
  courierPerformance: Array<{
    carrier: string;
    orders: number;
    delivered: number;
    deliveryRate: number | null;
  }>;
}

const CONFIRMED = [...CONFIRMED_STATUSES];

export async function getAdminIntelligence(): Promise<AdminIntelligence> {
  const config = await loadConfig();

  const [latest] = await sql`
    SELECT MAX(snapshot_date) AS d FROM product_metric_snapshots WHERE period_days = 30`;
  const snapshotDate = latest?.d ?? null;

  const [overview] = await sql`
    SELECT
      (SELECT COUNT(*)::int FROM products WHERE active) AS products,
      (SELECT COUNT(*)::int FROM users WHERE role = 'marketer') AS marketers,
      COUNT(*)::int AS orders_30d,
      (COUNT(*) FILTER (WHERE status = 'delivered')::numeric
        / NULLIF(COUNT(*) FILTER (WHERE status = ANY(${CONFIRMED})), 0)) AS delivery_rate,
      (COUNT(*) FILTER (WHERE status = 'cancelled')::numeric
        / NULLIF(COUNT(*), 0)) AS cancellation_rate,
      (COUNT(*) FILTER (WHERE status = 'returned')::numeric
        / NULLIF(COUNT(*) FILTER (WHERE status = 'delivered'), 0)) AS return_rate
    FROM orders WHERE created_at >= NOW() - INTERVAL '30 days'`;

  const stockRisks = snapshotDate
    ? await sql`
        SELECT p.id, p.name_ar, s.available_stock, s.days_of_cover, s.stock_status, s.growth
        FROM product_metric_snapshots s
        JOIN products p ON p.id = s.product_id
        WHERE s.period_days = 30 AND s.snapshot_date = ${snapshotDate}
          AND s.stock_status IN ('low', 'critical', 'out_of_stock')
        ORDER BY
          CASE s.stock_status WHEN 'out_of_stock' THEN 0 WHEN 'critical' THEN 1 ELSE 2 END,
          s.growth DESC NULLS LAST
        LIMIT 15`
    : [];

  const deliveryProblems = await sql`
    SELECT region,
      COUNT(*) FILTER (WHERE status = ANY(${CONFIRMED}))::int AS orders,
      COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
      (COUNT(*) FILTER (WHERE status = 'delivered')::numeric
        / NULLIF(COUNT(*) FILTER (WHERE status = ANY(${CONFIRMED})), 0)) AS delivery_rate
    FROM orders
    WHERE created_at >= NOW() - INTERVAL '30 days'
    GROUP BY region
    HAVING COUNT(*) FILTER (WHERE status = ANY(${CONFIRMED})) >= ${config.confidence.minimumRegionSample}
    ORDER BY delivery_rate ASC
    LIMIT 10`;

  const productsToReview = snapshotDate
    ? await sql`
        SELECT p.id, p.name_ar, s.product_score, s.cancellation_rate, s.return_rate
        FROM product_metric_snapshots s
        JOIN products p ON p.id = s.product_id
        WHERE s.period_days = 30 AND s.snapshot_date = ${snapshotDate}
          AND s.scorable = TRUE
          AND (s.product_score < ${config.bands.testCarefully}
               OR s.return_rate > ${config.ceilings.returnRate}
               OR s.cancellation_rate > ${config.ceilings.cancellationRate})
        ORDER BY s.product_score ASC NULLS LAST
        LIMIT 15`
    : [];

  const growingFast = snapshotDate
    ? await sql`
        SELECT p.id, p.name_ar, s.growth, s.orders
        FROM product_metric_snapshots s
        JOIN products p ON p.id = s.product_id
        WHERE s.period_days = 30 AND s.snapshot_date = ${snapshotDate}
          AND s.scorable = TRUE AND s.growth >= ${config.growth.rapidGrowth}
        ORDER BY s.growth DESC LIMIT 15`
    : [];

  const losingPerformance = snapshotDate
    ? await sql`
        SELECT p.id, p.name_ar, s.growth
        FROM product_metric_snapshots s
        JOIN products p ON p.id = s.product_id
        WHERE s.period_days = 30 AND s.snapshot_date = ${snapshotDate}
          AND s.scorable = TRUE AND s.growth <= ${config.growth.declining}
        ORDER BY s.growth ASC LIMIT 15`
    : [];

  const marketerRows = await sql`
    SELECT
      u.id, u.name, u.email,
      COUNT(o.id) FILTER (WHERE o.created_at >= NOW() - INTERVAL '30 days')::int AS orders_30d,
      COUNT(o.id) FILTER (WHERE o.created_at >= NOW() - INTERVAL '60 days'
                            AND o.created_at < NOW() - INTERVAL '30 days')::int AS orders_prev_30d,
      MAX(o.created_at) AS last_order_at,
      (COUNT(o.id) FILTER (WHERE o.status = 'delivered'
             AND o.created_at >= NOW() - INTERVAL '30 days')::numeric
        / NULLIF(COUNT(o.id) FILTER (WHERE o.status = ANY(${CONFIRMED})
             AND o.created_at >= NOW() - INTERVAL '30 days'), 0)) AS delivery_rate,
      (COUNT(o.id) FILTER (WHERE o.status = 'cancelled'
             AND o.created_at >= NOW() - INTERVAL '30 days')::numeric
        / NULLIF(COUNT(o.id) FILTER (WHERE o.created_at >= NOW() - INTERVAL '30 days'), 0)) AS cancellation_rate,
      (COUNT(o.id) FILTER (WHERE o.status = 'returned'
             AND o.created_at >= NOW() - INTERVAL '30 days')::numeric
        / NULLIF(COUNT(o.id) FILTER (WHERE o.status = 'delivered'
             AND o.created_at >= NOW() - INTERVAL '30 days'), 0)) AS return_rate
    FROM users u
    LEFT JOIN orders o ON o.marketer_id = u.id
    WHERE u.role = 'marketer'
    GROUP BY u.id, u.name, u.email
    ORDER BY orders_30d DESC
    LIMIT 60`;

  const courierPerformance = await sql`
    SELECT carrier,
      COUNT(*) FILTER (WHERE status = ANY(${CONFIRMED}))::int AS orders,
      COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
      (COUNT(*) FILTER (WHERE status = 'delivered')::numeric
        / NULLIF(COUNT(*) FILTER (WHERE status = ANY(${CONFIRMED})), 0)) AS delivery_rate
    FROM orders
    WHERE created_at >= NOW() - INTERVAL '30 days' AND carrier IS NOT NULL
    GROUP BY carrier
    ORDER BY delivery_rate ASC`;

  return {
    overview: {
      products: Number(overview.products),
      marketers: Number(overview.marketers),
      orders30d: Number(overview.orders_30d),
      deliveryRate: overview.delivery_rate === null ? null : Number(overview.delivery_rate),
      cancellationRate:
        overview.cancellation_rate === null ? null : Number(overview.cancellation_rate),
      returnRate: overview.return_rate === null ? null : Number(overview.return_rate),
    },
    stockRisks: stockRisks.map((r) => ({
      id: r.id as number,
      nameAr: r.name_ar as string,
      availableStock: Number(r.available_stock),
      daysOfCover: r.days_of_cover === null ? null : Number(r.days_of_cover),
      stockStatus: r.stock_status as string,
      growth: r.growth === null ? null : Number(r.growth),
    })),
    deliveryProblems: deliveryProblems.map((r) => ({
      region: r.region as string,
      orders: Number(r.orders),
      delivered: Number(r.delivered),
      deliveryRate: r.delivery_rate === null ? null : Number(r.delivery_rate),
    })),
    productsToReview: productsToReview.map((r) => ({
      id: r.id as number,
      nameAr: r.name_ar as string,
      productScore: r.product_score === null ? null : Number(r.product_score),
      cancellationRate:
        r.cancellation_rate === null ? null : Number(r.cancellation_rate),
      returnRate: r.return_rate === null ? null : Number(r.return_rate),
    })),
    growingFast: growingFast.map((r) => ({
      id: r.id as number,
      nameAr: r.name_ar as string,
      growth: r.growth === null ? null : Number(r.growth),
      orders: Number(r.orders),
    })),
    losingPerformance: losingPerformance.map((r) => ({
      id: r.id as number,
      nameAr: r.name_ar as string,
      growth: r.growth === null ? null : Number(r.growth),
    })),
    marketerHealth: marketerRows.map((r) => {
      const orders30d = Number(r.orders_30d);
      const ordersPrev = Number(r.orders_prev_30d);
      const lastOrderAt = r.last_order_at ? new Date(r.last_order_at as string) : null;
      const daysSinceLastOrder = lastOrderAt
        ? Math.floor((Date.now() - lastOrderAt.getTime()) / 86400_000)
        : null;
      const deliveryRate = r.delivery_rate === null ? null : Number(r.delivery_rate);
      const cancellationRate =
        r.cancellation_rate === null ? null : Number(r.cancellation_rate);
      const returnRate = r.return_rate === null ? null : Number(r.return_rate);

      return {
        id: r.id as number,
        name: r.name as string,
        email: r.email as string,
        orders30d,
        deliveryRate,
        cancellationRate,
        daysSinceLastOrder,
        state: classifyMarketer({
          orders30d,
          ordersPrev,
          daysSinceLastOrder,
          cancellationRate,
          returnRate,
          deliveryRate,
          config,
        }),
      };
    }),
    courierPerformance: courierPerformance.map((r) => ({
      carrier: r.carrier as string,
      orders: Number(r.orders),
      delivered: Number(r.delivered),
      deliveryRate: r.delivery_rate === null ? null : Number(r.delivery_rate),
    })),
  };
}

/**
 * Marketer health state.
 *
 * Order matters: risk states are checked before growth states, so a marketer
 * growing fast on cancelled orders is flagged rather than congratulated.
 */
function classifyMarketer({
  orders30d,
  ordersPrev,
  daysSinceLastOrder,
  cancellationRate,
  returnRate,
  deliveryRate,
  config,
}: {
  orders30d: number;
  ordersPrev: number;
  daysSinceLastOrder: number | null;
  cancellationRate: number | null;
  returnRate: number | null;
  deliveryRate: number | null;
  config: Awaited<ReturnType<typeof loadConfig>>;
}): MarketerHealthState {
  if (daysSinceLastOrder === null) return 'inactive';

  if (daysSinceLastOrder >= config.marketerInactivityDays) {
    // Someone who used to sell and stopped is a different problem from someone
    // who never started.
    return ordersPrev > 0 || orders30d > 0 ? 'needs_reactivation' : 'inactive';
  }

  if (
    cancellationRate !== null &&
    cancellationRate > config.ceilings.cancellationRate
  ) {
    return 'high_cancellation';
  }

  if (returnRate !== null && returnRate > config.ceilings.returnRate) {
    return 'high_return_risk';
  }

  if (
    deliveryRate !== null &&
    deliveryRate < config.benchmarks.deliveryRate * 0.8
  ) {
    return 'needs_support';
  }

  if (ordersPrev > 0 && orders30d > ordersPrev * (1 + config.growth.growing)) {
    return 'growing';
  }

  if (ordersPrev > 0 && orders30d < ordersPrev * 0.5) return 'needs_support';

  return 'healthy';
}
