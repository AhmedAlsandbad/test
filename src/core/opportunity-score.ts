/**
 * Opportunity Score — "how attractive is this product to test right now?"
 *
 * Distinct from Product Score by design. A proven, heavily-adopted product
 * scores high operationally and low on opportunity, because the marketer
 * testing it today is arriving late into a contested market.
 */

import type { AnalyticsConfig } from '../config/analytics-config.ts';
import type {
  OpportunityScoreResult,
  ProductMetricInput,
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
import { computeSaturation, scoreAdoptionMomentum } from './saturation.ts';
import { combineFactors, classifyScore, computeProductScore } from './product-score.ts';

export function computeOpportunityScore(
  input: ProductMetricInput,
  config: AnalyticsConfig,
  precomputedProductScore?: number | null,
): OpportunityScoreResult {
  const confidence = assessConfidence(input.current.total, config);

  if (!confidence.scorable) {
    return {
      score: null,
      band: 'not_enough_data',
      confidence,
      factors: [],
    };
  }

  const productScore =
    precomputedProductScore !== undefined
      ? precomputedProductScore
      : computeProductScore(input, config).score;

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
  const margin = expectedMarginRate(
    input.pricing.basePrice,
    input.pricing.recommendedSellingPrice,
  );

  // Operational risk gates opportunity: a product bleeding returns is not an
  // opportunity however open its market.
  const deliveryGate = scoreAbove(rates.deliveryRate, config.benchmarks.deliveryRate);
  const returnGate = scoreBelow(
    rates.returnRate,
    config.benchmarks.returnRate,
    config.ceilings.returnRate,
  );

  const weights = config.opportunityWeights;
  const raw = [
    {
      key: 'productScore',
      normalized: productScore === null ? null : clamp(productScore / 100),
      weight: weights.productScore,
    },
    {
      key: 'growth',
      normalized:
        growth.growth === null
          ? null
          : // Opportunity cares about upside: flat scores 0.5, +100% saturates.
            clamp(0.5 + growth.growth / 2),
      weight: weights.growth,
    },
    {
      key: 'margin',
      normalized:
        margin === null ? null : clamp(margin / config.benchmarks.strongMargin),
      weight: weights.margin,
    },
    {
      key: 'stockHealth',
      normalized: stock.healthScore,
      weight: weights.stockHealth,
    },
    {
      key: 'competition',
      normalized: saturation.opennessScore,
      weight: weights.competition,
    },
    {
      key: 'freshness',
      normalized: freshnessScore(input.ageDays, config),
      weight: weights.freshness,
    },
    {
      key: 'adoptionMomentum',
      normalized: scoreAdoptionMomentum(saturation),
      weight: weights.adoptionMomentum,
    },
  ];

  const { score, factors } = combineFactors(raw);

  const gated = applyRiskGates(score, [deliveryGate, returnGate]);

  return {
    score: gated,
    band: classifyScore(gated, config),
    confidence,
    factors: factors as ScoreFactor[],
  };
}

/**
 * Newer products carry more untapped upside. Decays from 1 at launch to a
 * floor of 0.3 once a product is well established.
 */
function freshnessScore(ageDays: number, config: AnalyticsConfig): number {
  const age = Math.max(0, ageDays || 0);
  const horizon = Math.max(1, config.growth.newProductAgeDays * 6);
  return clamp(1 - (age / horizon) * 0.7, 0.3, 1);
}

/**
 * Caps opportunity by the worst operational gate. Multiplying instead would
 * compound two moderate weaknesses into an unfairly harsh score.
 */
function applyRiskGates(score: number, gates: (number | null)[]): number {
  const present = gates.filter((g): g is number => g !== null);
  if (present.length === 0) return score;
  const worst = Math.min(...present);
  // A gate only bites below 1; a passing gate leaves the score untouched.
  return clamp(score * (0.5 + 0.5 * worst), 0, 100);
}
