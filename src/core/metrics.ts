/**
 * Rate, growth and confidence primitives.
 *
 * Every rate returns `null` rather than 0 when its denominator is empty, so
 * "no data" can never be rendered as "0% cancellations".
 */

import type { AnalyticsConfig } from '../config/analytics-config.ts';
import type {
  Confidence,
  OrderCounters,
  OrderRates,
  TrendLabel,
  ProductAgeBucket,
} from '../types/metrics.ts';

export const EMPTY_COUNTERS: OrderCounters = {
  total: 0,
  confirmed: 0,
  delivered: 0,
  cancelled: 0,
  returned: 0,
  failedDelivery: 0,
};

/** Safe division that reports "no denominator" as null instead of 0 or NaN. */
export function rate(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (denominator <= 0) return null;
  return numerator / denominator;
}

export function clamp(value: number, min = 0, max = 1): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Delivery is measured against confirmed orders, not against all orders: an
 * order the customer never confirmed was never the courier's to deliver.
 * Cancellation is measured against all orders, since cancelling is exactly the
 * failure to confirm.
 */
export function computeRates(counters: OrderCounters): OrderRates {
  return {
    confirmationRate: rate(counters.confirmed, counters.total),
    deliveryRate: rate(counters.delivered, counters.confirmed),
    cancellationRate: rate(counters.cancelled, counters.total),
    returnRate: rate(counters.returned, counters.delivered),
    failedDeliveryRate: rate(counters.failedDelivery, counters.confirmed),
  };
}

/**
 * Grades a sample size. `insufficient` means callers must show
 * "Not Enough Data" — it is not a low grade, it is a refusal to grade.
 */
export function assessConfidence(
  sampleSize: number,
  config: AnalyticsConfig,
  minimumOverride?: number,
): Confidence {
  const minimum = minimumOverride ?? config.confidence.minimumSample;
  const size = Number.isFinite(sampleSize) ? Math.max(0, sampleSize) : 0;

  if (size < minimum) {
    return { level: 'insufficient', sampleSize: size, scorable: false };
  }
  if (size >= config.confidence.highSample) {
    return { level: 'high', sampleSize: size, scorable: true };
  }
  if (size >= config.confidence.mediumSample) {
    return { level: 'medium', sampleSize: size, scorable: true };
  }
  return { level: 'low', sampleSize: size, scorable: true };
}

export interface GrowthResult {
  /** Period-over-period change as a fraction; null when not meaningful. */
  growth: number | null;
  trend: TrendLabel;
  current: number;
  previous: number;
}

/**
 * Period-over-period growth in order volume.
 *
 * Growth from a near-zero base is noise, not signal: one order following zero
 * is not "infinite growth". Below `minimumPreviousOrders` we report no growth
 * figure and label the product `new` if it is young, `unknown` otherwise.
 */
export function computeGrowth(
  currentOrders: number,
  previousOrders: number,
  ageDays: number,
  config: AnalyticsConfig,
  /**
   * Length of the comparison window. When given, a product that has not
   * existed for two full windows is treated as having no comparable previous
   * period — see below.
   */
  periodDays?: number,
): GrowthResult {
  const current = Math.max(0, currentOrders || 0);
  const previous = Math.max(0, previousOrders || 0);
  const isNew = ageDays < config.growth.newProductAgeDays;

  // A product listed 20 days ago has no real 30-day "previous period": that
  // window is mostly time before the product existed, so comparing a full
  // current window against it manufactures enormous growth figures. Refuse
  // the comparison rather than publish a number that means nothing.
  if (periodDays !== undefined && ageDays < periodDays * 2) {
    return {
      growth: null,
      trend: isNew || ageDays < periodDays ? 'new' : 'unknown',
      current,
      previous,
    };
  }

  if (previous < config.growth.minimumPreviousOrders) {
    return {
      growth: null,
      trend: isNew ? 'new' : 'unknown',
      current,
      previous,
    };
  }

  const growth = (current - previous) / previous;

  let trend: TrendLabel;
  if (growth >= config.growth.rapidGrowth) trend = 'rapid_growth';
  else if (growth >= config.growth.growing) trend = 'growing';
  else if (growth <= config.growth.declining) trend = 'declining';
  else trend = 'stable';

  return { growth, trend, current, previous };
}

export function bucketProductAge(ageDays: number): ProductAgeBucket {
  if (ageDays <= 2) return 'new';
  if (ageDays <= 7) return 'last_7_days';
  if (ageDays <= 30) return 'last_30_days';
  return 'older';
}

/**
 * Scores a "higher is better" rate against a benchmark: at or above the
 * benchmark scores 1, at zero scores 0, linear in between.
 */
export function scoreAbove(
  value: number | null,
  benchmark: number,
): number | null {
  if (value === null) return null;
  if (benchmark <= 0) return 1;
  return clamp(value / benchmark);
}

/**
 * Scores a "lower is better" rate: at or below the benchmark scores 1, at or
 * above the ceiling scores 0, linear in between.
 */
export function scoreBelow(
  value: number | null,
  benchmark: number,
  ceiling: number,
): number | null {
  if (value === null) return null;
  if (value <= benchmark) return 1;
  if (value >= ceiling) return 0;
  return clamp((ceiling - value) / (ceiling - benchmark));
}
