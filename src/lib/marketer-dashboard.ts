/**
 * Marketer dashboard.
 *
 * Every figure is scoped to the requesting marketer's own orders. A marketer
 * can never see another marketer's revenue, orders or identity through this
 * module — the marketer id always comes from the session.
 */

import { sql } from '../db/client.ts';
import { CONFIRMED_STATUSES } from '../core/order-status.ts';
import { loadConfig } from './config-store.ts';
import { computeRates } from '../core/metrics.ts';

export interface MarketerInsight {
  kind: 'positive' | 'warning' | 'info';
  text: string;
}

export interface MarketerDashboard {
  totals: {
    ordersToday: number;
    ordersThisMonth: number;
    delivered: number;
    pending: number;
    cancelled: number;
    returned: number;
    deliveryRate: number | null;
    estimatedProfit: number;
    availableProfit: number;
    productCount: number;
  };
  topProducts: Array<{
    id: number;
    nameAr: string;
    orders: number;
    delivered: number;
    deliveryRate: number | null;
    profit: number;
  }>;
  losingMomentum: Array<{ id: number; nameAr: string; growth: number | null }>;
  lowStock: Array<{ id: number; nameAr: string; availableStock: number; stockStatus: string }>;
  highCancellation: Array<{ id: number; nameAr: string; cancellationRate: number | null }>;
  recentOrders: Array<{
    id: number;
    productNameAr: string;
    status: string;
    city: string;
    createdAt: string;
  }>;
  insights: MarketerInsight[];
}

const CONFIRMED = [...CONFIRMED_STATUSES];
const PENDING = ['pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery'];

export async function getMarketerDashboard(
  marketerId: number,
): Promise<MarketerDashboard> {
  const config = await loadConfig();

  const [totals] = await sql`
    SELECT
      COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE)::int AS orders_today,
      COUNT(*) FILTER (WHERE created_at >= date_trunc('month', CURRENT_DATE))::int AS orders_month,
      COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
      COUNT(*) FILTER (WHERE status = ANY(${PENDING}))::int AS pending,
      COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
      COUNT(*) FILTER (WHERE status = 'returned')::int AS returned,
      COUNT(*) FILTER (WHERE status = 'failed_delivery')::int AS failed_delivery,
      COUNT(*) FILTER (WHERE status = ANY(${CONFIRMED}))::int AS confirmed,
      COUNT(*)::int AS total,
      -- Profit is recognised on delivery: an undelivered COD order has earned
      -- the marketer nothing.
      COALESCE(SUM((selling_price - base_price) * quantity)
        FILTER (WHERE status = 'delivered'), 0)::numeric AS delivered_profit,
      COALESCE(SUM((selling_price - base_price) * quantity)
        FILTER (WHERE status = ANY(${PENDING})), 0)::numeric AS pipeline_profit
    FROM orders WHERE marketer_id = ${marketerId}`;

  const [{ count: productCount }] = await sql`
    SELECT COUNT(*)::int AS count FROM marketer_products WHERE marketer_id = ${marketerId}`;

  const topProducts = await sql`
    SELECT
      p.id, p.name_ar,
      COUNT(*)::int AS orders,
      COUNT(*) FILTER (WHERE o.status = 'delivered')::int AS delivered,
      COUNT(*) FILTER (WHERE o.status = ANY(${CONFIRMED}))::int AS confirmed,
      COALESCE(SUM((o.selling_price - o.base_price) * o.quantity)
        FILTER (WHERE o.status = 'delivered'), 0)::numeric AS profit
    FROM orders o
    JOIN products p ON p.id = o.product_id
    WHERE o.marketer_id = ${marketerId}
      AND o.created_at >= NOW() - INTERVAL '30 days'
    GROUP BY p.id, p.name_ar
    ORDER BY profit DESC
    LIMIT 5`;

  // Momentum and stock come from the marketer's own product set, joined to the
  // platform-level snapshots (which are anonymized and shared).
  const losingMomentum = await sql`
    SELECT p.id, p.name_ar, s.growth
    FROM marketer_products mp
    JOIN products p ON p.id = mp.product_id
    JOIN product_metric_snapshots s ON s.product_id = p.id AND s.period_days = 30
    WHERE mp.marketer_id = ${marketerId}
      AND s.snapshot_date = (SELECT MAX(snapshot_date) FROM product_metric_snapshots WHERE period_days = 30)
      AND s.growth IS NOT NULL AND s.growth < ${config.growth.declining}
    ORDER BY s.growth ASC LIMIT 5`;

  const lowStock = await sql`
    SELECT p.id, p.name_ar, s.available_stock, s.stock_status
    FROM marketer_products mp
    JOIN products p ON p.id = mp.product_id
    JOIN product_metric_snapshots s ON s.product_id = p.id AND s.period_days = 30
    WHERE mp.marketer_id = ${marketerId}
      AND s.snapshot_date = (SELECT MAX(snapshot_date) FROM product_metric_snapshots WHERE period_days = 30)
      AND s.stock_status IN ('low', 'critical', 'out_of_stock')
    ORDER BY s.available_stock ASC LIMIT 5`;

  const highCancellation = await sql`
    SELECT p.id, p.name_ar,
      (COUNT(*) FILTER (WHERE o.status = 'cancelled')::numeric
        / NULLIF(COUNT(*), 0)) AS cancellation_rate
    FROM orders o
    JOIN products p ON p.id = o.product_id
    WHERE o.marketer_id = ${marketerId}
      AND o.created_at >= NOW() - INTERVAL '30 days'
    GROUP BY p.id, p.name_ar
    HAVING COUNT(*) >= ${config.confidence.minimumSample}
       AND (COUNT(*) FILTER (WHERE o.status = 'cancelled')::numeric
            / NULLIF(COUNT(*), 0)) > ${config.benchmarks.cancellationRate}
    ORDER BY cancellation_rate DESC LIMIT 5`;

  const recentOrders = await sql`
    SELECT o.id, p.name_ar AS product_name_ar, o.status, o.city, o.created_at
    FROM orders o
    JOIN products p ON p.id = o.product_id
    WHERE o.marketer_id = ${marketerId}
    ORDER BY o.created_at DESC LIMIT 10`;

  const rates = computeRates({
    total: Number(totals.total),
    confirmed: Number(totals.confirmed),
    delivered: Number(totals.delivered),
    cancelled: Number(totals.cancelled),
    returned: Number(totals.returned),
    failedDelivery: Number(totals.failed_delivery),
  });

  const mappedTop = topProducts.map((r) => ({
    id: r.id as number,
    nameAr: r.name_ar as string,
    orders: Number(r.orders),
    delivered: Number(r.delivered),
    deliveryRate:
      Number(r.confirmed) > 0 ? Number(r.delivered) / Number(r.confirmed) : null,
    profit: Number(r.profit),
  }));

  return {
    totals: {
      ordersToday: Number(totals.orders_today),
      ordersThisMonth: Number(totals.orders_month),
      delivered: Number(totals.delivered),
      pending: Number(totals.pending),
      cancelled: Number(totals.cancelled),
      returned: Number(totals.returned),
      deliveryRate: rates.deliveryRate,
      estimatedProfit: Number(totals.pipeline_profit),
      availableProfit: Number(totals.delivered_profit),
      productCount: Number(productCount),
    },
    topProducts: mappedTop,
    losingMomentum: losingMomentum.map((r) => ({
      id: r.id as number,
      nameAr: r.name_ar as string,
      growth: r.growth === null ? null : Number(r.growth),
    })),
    lowStock: lowStock.map((r) => ({
      id: r.id as number,
      nameAr: r.name_ar as string,
      availableStock: Number(r.available_stock),
      stockStatus: r.stock_status as string,
    })),
    highCancellation: highCancellation.map((r) => ({
      id: r.id as number,
      nameAr: r.name_ar as string,
      cancellationRate:
        r.cancellation_rate === null ? null : Number(r.cancellation_rate),
    })),
    recentOrders: recentOrders.map((r) => ({
      id: r.id as number,
      productNameAr: r.product_name_ar as string,
      status: r.status as string,
      city: r.city as string,
      createdAt: new Date(r.created_at as string).toISOString(),
    })),
    insights: buildInsights(mappedTop, rates.deliveryRate, {
      losingMomentum: losingMomentum.length,
      lowStock: lowStock.length,
      highCancellation: highCancellation.length,
    }),
  };
}

/**
 * Insights are derived from the numbers above, never templated onto arbitrary
 * products. Each one states a fact the marketer can verify on this page.
 */
function buildInsights(
  topProducts: Array<{ nameAr: string; deliveryRate: number | null }>,
  overallDeliveryRate: number | null,
  counts: { losingMomentum: number; lowStock: number; highCancellation: number },
): MarketerInsight[] {
  const insights: MarketerInsight[] = [];

  if (overallDeliveryRate !== null) {
    const better = topProducts.filter(
      (p) => p.deliveryRate !== null && p.deliveryRate > overallDeliveryRate + 0.05,
    );
    if (better.length > 0) {
      const best = better[0];
      const diff = Math.round(
        ((best.deliveryRate as number) - overallDeliveryRate) * 100,
      );
      insights.push({
        kind: 'positive',
        text: `${best.nameAr} يحقق نسبة توصيل أعلى من متوسطك بـ ${diff}%.`,
      });
    }
  }

  if (counts.lowStock > 0) {
    insights.push({
      kind: 'warning',
      text: `${counts.lowStock} من منتجاتك مخزونها منخفض — راجعها قبل زيادة الإنفاق الإعلاني.`,
    });
  }

  if (counts.highCancellation > 0) {
    insights.push({
      kind: 'warning',
      text: `${counts.highCancellation} من منتجاتك تتجاوز معدل الإلغاء المرجعي للمنصة.`,
    });
  }

  if (counts.losingMomentum > 0) {
    insights.push({
      kind: 'info',
      text: `${counts.losingMomentum} من منتجاتك تتراجع طلباتها مقارنة بالفترة السابقة.`,
    });
  }

  if (insights.length === 0) {
    insights.push({
      kind: 'info',
      text: 'لا توجد ملاحظات تتطلب إجراءً حالياً بناءً على بياناتك.',
    });
  }

  return insights;
}
