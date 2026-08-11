/**
 * Side-by-side product comparison.
 *
 * "Best on X" is always derived from the same metrics the cards display —
 * never hand-assigned — so the comparison can't disagree with the explorer.
 */

import type { AnalyticsConfig } from '../config/analytics-config.ts';
import type { ProductMetricInput } from '../types/metrics.ts';
import { computeGrowth, computeRates } from './metrics.ts';
import { computeStockIntelligence } from './stock.ts';
import { computeSaturation } from './saturation.ts';
import { computeProductScore } from './product-score.ts';
import { computeOpportunityScore } from './opportunity-score.ts';
import { expectedMarginRate } from './profit-calculator.ts';

export const MIN_COMPARE_PRODUCTS = 2;
export const MAX_COMPARE_PRODUCTS = 4;

export interface ComparisonRow {
  productId: string;
  basePrice: number;
  recommendedSellingPrice: number;
  marginPerUnit: number | null;
  marginRate: number | null;
  orders: number;
  delivered: number;
  deliveryRate: number | null;
  cancellationRate: number | null;
  returnRate: number | null;
  growth: number | null;
  availableStock: number;
  daysOfCover: number | null;
  productScore: number | null;
  opportunityScore: number | null;
  competition: string;
  scorable: boolean;
}

export interface ComparisonInsights {
  bestDelivery: string | null;
  bestMargin: string | null;
  bestMomentum: string | null;
  bestOpportunity: string | null;
  bestForTesting: string | null;
}

export interface ComparisonResult {
  rows: ComparisonRow[];
  insights: ComparisonInsights;
  warnings: string[];
}

export function compareProducts(
  inputs: ProductMetricInput[],
  config: AnalyticsConfig,
): ComparisonResult {
  const warnings: string[] = [];

  if (inputs.length < MIN_COMPARE_PRODUCTS) {
    warnings.push('too_few_products_to_compare');
  }
  if (inputs.length > MAX_COMPARE_PRODUCTS) {
    warnings.push('too_many_products_truncated');
  }

  const selected = inputs.slice(0, MAX_COMPARE_PRODUCTS);

  const rows: ComparisonRow[] = selected.map((input) => {
    const rates = computeRates(input.current);
    const stock = computeStockIntelligence(input.stock, config);
    const saturation = computeSaturation(input.adoption, config);
    const growth = computeGrowth(
      input.current.total,
      input.previous.total,
      input.ageDays,
      config,
      input.stock.windowDays,
    );
    const product = computeProductScore(input, config);
    const opportunity = computeOpportunityScore(input, config, product.score);
    const marginRate = expectedMarginRate(
      input.pricing.basePrice,
      input.pricing.recommendedSellingPrice,
    );

    return {
      productId: input.productId,
      basePrice: input.pricing.basePrice,
      recommendedSellingPrice: input.pricing.recommendedSellingPrice,
      marginPerUnit:
        input.pricing.recommendedSellingPrice - input.pricing.basePrice,
      marginRate,
      orders: input.current.total,
      delivered: input.current.delivered,
      deliveryRate: rates.deliveryRate,
      cancellationRate: rates.cancellationRate,
      returnRate: rates.returnRate,
      growth: growth.growth,
      availableStock: stock.available,
      daysOfCover: stock.daysOfCover,
      productScore: product.score,
      opportunityScore: opportunity.score,
      competition: saturation.level,
      scorable: product.confidence.scorable,
    };
  });

  return { rows, insights: deriveInsights(rows, config), warnings };
}

/** Returns the id of the row maximising `pick`, ignoring rows with no value. */
function bestBy(
  rows: ComparisonRow[],
  pick: (row: ComparisonRow) => number | null,
): string | null {
  let bestId: string | null = null;
  let bestValue = -Infinity;
  for (const row of rows) {
    const value = pick(row);
    if (value === null || !Number.isFinite(value)) continue;
    if (value > bestValue) {
      bestValue = value;
      bestId = row.productId;
    }
  }
  return bestId;
}

function deriveInsights(
  rows: ComparisonRow[],
  config: AnalyticsConfig,
): ComparisonInsights {
  // Claims about performance are restricted to rows with a trustworthy sample.
  const scorable = rows.filter((r) => r.scorable);

  const testable = scorable.filter(
    (r) =>
      r.orders >= config.goodForTesting.minSample &&
      (r.marginRate ?? 0) >= config.goodForTesting.minMargin &&
      (r.daysOfCover ?? 0) >= config.goodForTesting.minStockDays &&
      (r.competition === 'low' || r.competition === 'moderate'),
  );

  return {
    bestDelivery: bestBy(scorable, (r) => r.deliveryRate),
    bestMargin: bestBy(rows, (r) => r.marginRate),
    bestMomentum: bestBy(scorable, (r) => r.growth),
    bestOpportunity: bestBy(scorable, (r) => r.opportunityScore),
    bestForTesting: bestBy(testable, (r) => r.opportunityScore),
  };
}
