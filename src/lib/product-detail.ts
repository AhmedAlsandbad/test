/**
 * Product detail intelligence.
 *
 * Assembles the overview, period comparison, trend series, regional delivery,
 * stock position and creative library for one product. Regional rows below the
 * sample threshold are returned with `scorable: false` so the UI can render
 * "Not Enough Data" instead of a rate built on three orders.
 */

import { sql } from '../db/client.ts';
import { loadConfig } from './config-store.ts';
import { mapProductRow, type ExplorerProduct } from './explorer-query.ts';
import { computeRates } from '../core/metrics.ts';
import { computeStockIntelligence } from '../core/stock.ts';
import type { OrderCounters } from '../types/metrics.ts';

export interface PeriodComparison {
  current: OrderCounters;
  previous: Pick<OrderCounters, 'total' | 'confirmed' | 'delivered'>;
  rates: ReturnType<typeof computeRates>;
  previousRates: {
    deliveryRate: number | null;
    confirmationRate: number | null;
  };
  ordersChange: number | null;
  deliveredChange: number | null;
}

export interface RegionRow {
  region: string;
  orders: number;
  delivered: number;
  deliveryRate: number | null;
  scorable: boolean;
}

export interface TrendPoint {
  day: string;
  orders: number;
  delivered: number;
}

export interface CreativeAsset {
  id: number;
  type: string;
  platform: string;
  format: string | null;
  url: string | null;
  textContent: string | null;
  downloads: number;
  createdAt: string;
}

export interface ProductDetail {
  product: ExplorerProduct;
  periodDays: number;
  comparison: PeriodComparison;
  regions: RegionRow[];
  trend: TrendPoint[];
  stock: {
    available: number;
    reserved: number;
    soldInPeriod: number;
    averageDailySales: number | null;
    daysOfCover: number | null;
    status: string;
    estimatedFromUnitsOnly: boolean;
  };
  creatives: CreativeAsset[];
  factors: unknown;
  /** True when the product had too few orders to score honestly. */
  notEnoughData: boolean;
}

function change(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return (current - previous) / previous;
}

export async function getProductDetail(
  productId: number,
  periodDays: number,
  viewerId: number | null,
): Promise<ProductDetail | null> {
  const config = await loadConfig();

  const [latest] = await sql`
    SELECT MAX(snapshot_date) AS snapshot_date
    FROM product_metric_snapshots WHERE period_days = ${periodDays}`;
  const snapshotDate = latest?.snapshot_date;
  if (!snapshotDate) return null;

  const rows = await sql`
    SELECT
      p.id, p.sku, p.name_ar, p.name_en, p.brand, p.image_url,
      p.base_price, p.recommended_selling_price, p.listed_at,
      c.name_ar AS category_name_ar, c.name_en AS category_name_en,
      s.orders, s.confirmed, s.delivered, s.cancelled, s.returned, s.failed_delivery,
      s.prev_orders, s.prev_confirmed, s.prev_delivered,
      s.delivery_rate, s.cancellation_rate, s.return_rate, s.confirmation_rate,
      s.growth, s.trend, s.available_stock, s.days_of_cover, s.stock_status,
      s.margin_rate, s.margin_per_unit, s.product_score, s.opportunity_score,
      s.score_band, s.confidence, s.scorable, s.competition, s.active_marketers,
      s.factors,
      i.reserved,
      ${viewerId === null ? sql`FALSE` : sql`(w.id IS NOT NULL)`} AS watched
    FROM product_metric_snapshots s
    JOIN products p ON p.id = s.product_id
    JOIN categories c ON c.id = p.category_id
    LEFT JOIN inventory i ON i.product_id = p.id
    ${
      viewerId === null
        ? sql``
        : sql`LEFT JOIN product_watchlists w
             ON w.product_id = p.id AND w.marketer_id = ${viewerId}`
    }
    WHERE s.product_id = ${productId}
      AND s.period_days = ${periodDays}
      AND s.snapshot_date = ${snapshotDate}
    LIMIT 1`;

  if (rows.length === 0) return null;
  const row = rows[0];

  const current: OrderCounters = {
    total: Number(row.orders),
    confirmed: Number(row.confirmed),
    delivered: Number(row.delivered),
    cancelled: Number(row.cancelled),
    returned: Number(row.returned),
    failedDelivery: Number(row.failed_delivery),
  };
  const previous = {
    total: Number(row.prev_orders),
    confirmed: Number(row.prev_confirmed),
    delivered: Number(row.prev_delivered),
  };

  const regionRows = await sql`
    SELECT region, orders, delivered, delivery_rate, scorable
    FROM delivery_metric_snapshots
    WHERE product_id = ${productId}
      AND period_days = ${periodDays}
      AND snapshot_date = ${snapshotDate}
    ORDER BY orders DESC`;

  const trendRows = await sql`
    SELECT day, orders, delivered
    FROM product_daily_stats
    WHERE product_id = ${productId}
      AND day >= CURRENT_DATE - (${periodDays} * INTERVAL '1 day')
    ORDER BY day ASC`;

  const creativeRows = await sql`
    SELECT id, type, platform, format, url, text_content, downloads, created_at
    FROM creatives WHERE product_id = ${productId}
    ORDER BY created_at DESC LIMIT 60`;

  const stock = computeStockIntelligence(
    {
      available: Number(row.available_stock),
      reserved: Number(row.reserved ?? 0),
      soldInWindow: current.delivered,
      windowDays: periodDays,
    },
    config,
  );

  return {
    product: mapProductRow(row),
    periodDays,
    comparison: {
      current,
      previous,
      rates: computeRates(current),
      previousRates: {
        deliveryRate:
          previous.confirmed > 0 ? previous.delivered / previous.confirmed : null,
        confirmationRate:
          previous.total > 0 ? previous.confirmed / previous.total : null,
      },
      ordersChange: change(current.total, previous.total),
      deliveredChange: change(current.delivered, previous.delivered),
    },
    regions: regionRows.map((r) => ({
      region: r.region as string,
      orders: Number(r.orders),
      delivered: Number(r.delivered),
      deliveryRate: r.delivery_rate === null ? null : Number(r.delivery_rate),
      scorable: Boolean(r.scorable),
    })),
    trend: trendRows.map((r) => ({
      day: new Date(r.day as string).toISOString().slice(0, 10),
      orders: Number(r.orders),
      delivered: Number(r.delivered),
    })),
    stock: {
      available: stock.available,
      reserved: stock.reserved,
      soldInPeriod: current.delivered,
      averageDailySales: stock.averageDailySales,
      daysOfCover: stock.daysOfCover,
      status: stock.status,
      estimatedFromUnitsOnly: stock.estimatedFromUnitsOnly,
    },
    creatives: creativeRows.map((r) => ({
      id: r.id as number,
      type: r.type as string,
      platform: r.platform as string,
      format: (r.format as string) ?? null,
      url: (r.url as string) ?? null,
      textContent: (r.text_content as string) ?? null,
      downloads: Number(r.downloads),
      createdAt: new Date(r.created_at as string).toISOString(),
    })),
    factors: row.factors,
    notEnoughData: !row.scorable,
  };
}
