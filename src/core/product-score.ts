/**
 * Product Score — "how healthy is this product operationally?"
 *
 * Deliberately backward-looking: it grades demonstrated performance, not
 * attractiveness. See `opportunity-score.ts` for the forward-looking view.
 */

import type { AnalyticsConfig } from '../config/analytics-config.ts';
import type {
  ProductMetricInput,
  ProductScoreResult,
  ScoreBand,
  ScoreFactor,
} from '../types/metrics.ts';
import {
  assessConfidence,
  computeGrowth,
  computeRates,
  clamp,
  scoreAbove,
  scoreBelow,
} from './metrics.ts';
import { computeStockIntelligence } from './stock.ts';
import { expectedMarginRate } from './profit-calculator.ts';

/** A factor with no usable data, carrying its weight for redistribution. */
interface RawFactor {
  key: string;
  normalized: number | null;
  weight: number;
}

/**
 * Combines factors into a 0-100 score, redistributing the weight of any
 * factor that had no data across the factors that did.
 *
 * The alternative — scoring a missing factor as zero — would punish products
 * for gaps in our own data collection rather than for their performance.
 */
export function combineFactors(raw: RawFactor[]): {
  score: number;
  factors: ScoreFactor[];
} {
  const usable = raw.filter((f) => f.normalized !== null);
  const totalUsableWeight = usable.reduce((sum, f) => sum + f.weight, 0);

  if (totalUsableWeight <= 0) {
    return {
      score: 0,
      factors: raw.map((f) => ({
        key: f.key,
        normalized: 0,
        weight: f.weight,
        points: 0,
        omitted: true,
      })),
    };
  }

  const factors: ScoreFactor[] = raw.map((f) => {
    if (f.normalized === null) {
      return {
        key: f.key,
        normalized: 0,
        weight: 0,
        points: 0,
        omitted: true,
      };
    }
    const effectiveWeight = f.weight / totalUsableWeight;
    return {
      key: f.key,
      normalized: f.normalized,
      weight: effectiveWeight,
      points: f.normalized * effectiveWeight * 100,
    };
  });

  const score = factors.reduce((sum, f) => sum + f.points, 0);
  return { score: clamp(score, 0, 100), factors };
}

export function classifyScore(
  score: number | null,
  config: AnalyticsConfig,
): ScoreBand {
  if (score === null) return 'not_enough_data';
  if (score >= config.bands.excellent) return 'excellent';
  if (score >= config.bands.strong) return 'strong';
  if (score >= config.bands.testCarefully) return 'test_carefully';
  return 'risky';
}

export function computeProductScore(
  input: ProductMetricInput,
  config: AnalyticsConfig,
): ProductScoreResult {
  const confidence = assessConfidence(input.current.total, config);

  // Below the minimum sample we refuse to score rather than publish a number
  // built on a handful of orders.
  if (!confidence.scorable) {
    return {
      score: null,
      band: 'not_enough_data',
      confidence,
      factors: [],
    };
  }

  const rates = computeRates(input.current);
  const stock = computeStockIntelligence(input.stock, config);
  const growth = computeGrowth(
    input.current.total,
    input.previous.total,
    input.ageDays,
    config,
    input.stock.windowDays,
  );
  const margin = expectedMarginRate(
    input.pricing.basePrice,
    input.pricing.recommendedSellingPrice,
  );

  const windowDays = Math.max(1, input.stock.windowDays || 1);
  const dailyVelocity = input.current.delivered / windowDays;

  const weights = config.productScoreWeights;
  const raw: RawFactor[] = [
    {
      key: 'delivery',
      normalized: scoreAbove(rates.deliveryRate, config.benchmarks.deliveryRate),
      weight: weights.delivery,
    },
    {
      key: 'cancellation',
      normalized: scoreBelow(
        rates.cancellationRate,
        config.benchmarks.cancellationRate,
        config.ceilings.cancellationRate,
      ),
      weight: weights.cancellation,
    },
    {
      key: 'returns',
      normalized: scoreBelow(
        rates.returnRate,
        config.benchmarks.returnRate,
        config.ceilings.returnRate,
      ),
      weight: weights.returns,
    },
    {
      key: 'velocity',
      normalized: clamp(dailyVelocity / config.benchmarks.strongDailyVelocity),
      weight: weights.velocity,
    },
    {
      key: 'stockHealth',
      normalized: stock.healthScore,
      weight: weights.stockHealth,
    },
    {
      key: 'profitability',
      normalized:
        margin === null
          ? null
          : clamp(margin / config.benchmarks.strongMargin),
      weight: weights.profitability,
    },
    {
      key: 'growth',
      normalized:
        growth.growth === null
          ? null
          : // Map [-100%, +100%] onto [0, 1]; flat growth sits at the midpoint.
            clamp((growth.growth + 1) / 2),
      weight: weights.growth,
    },
  ];

  const { score, factors } = combineFactors(raw);

  return {
    score,
    band: classifyScore(score, config),
    confidence,
    factors,
  };
}
