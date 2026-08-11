/**
 * Single source of truth for every weight, threshold and benchmark used by the
 * intelligence engines. Nothing downstream may hardcode a business constant.
 *
 * This object is intentionally a plain, serializable structure so it can later
 * be persisted in an `analytics_config` table and edited by an admin without a
 * deploy. `resolveConfig()` merges a partial override over the defaults.
 */

export interface ProductScoreWeights {
  delivery: number;
  cancellation: number;
  returns: number;
  velocity: number;
  stockHealth: number;
  profitability: number;
  growth: number;
}

export interface OpportunityWeights {
  productScore: number;
  growth: number;
  margin: number;
  stockHealth: number;
  competition: number;
  freshness: number;
  adoptionMomentum: number;
}

export interface AnalyticsConfig {
  currency: string;
  /** Saudi VAT, as a fraction. */
  vatRate: number;

  productScoreWeights: ProductScoreWeights;
  opportunityWeights: OpportunityWeights;

  confidence: {
    /** Below this many orders we refuse to score at all. */
    minimumSample: number;
    mediumSample: number;
    highSample: number;
    /** Region breakdowns need their own, lower bar than product-level scoring. */
    minimumRegionSample: number;
  };

  /**
   * Platform benchmarks. These are the neutral reference points a product is
   * scored against. They should be recomputed periodically from real platform
   * aggregates and written back into config — never guessed per-query.
   */
  benchmarks: {
    deliveryRate: number;
    cancellationRate: number;
    returnRate: number;
    /** Delivered orders per day that counts as a fully healthy velocity. */
    strongDailyVelocity: number;
    /** Net margin fraction treated as a fully healthy margin. */
    strongMargin: number;
  };

  /**
   * Ceilings for rate-based scoring. A cancellation rate at or above
   * `cancellationCeiling` scores zero on that factor; at or below the
   * benchmark it scores full marks.
   */
  ceilings: {
    cancellationRate: number;
    returnRate: number;
  };

  stock: {
    /** Days of cover at current velocity. */
    healthyDays: number;
    lowDays: number;
    criticalDays: number;
    /** Below this many units on hand, treat as critical regardless of cover. */
    criticalUnits: number;
  };

  saturation: {
    /** Active-marketer counts marking each competition band's lower bound. */
    moderateMarketers: number;
    competitiveMarketers: number;
    saturatedMarketers: number;
    /**
     * When one marketer holds at least this share of orders, the product is
     * treated as one band less contested than the raw count implies.
     */
    dominatedShare: number;
  };

  growth: {
    /** Period-over-period order growth marking each trend band. */
    rapidGrowth: number;
    growing: number;
    declining: number;
    /** Products younger than this are labelled `new` rather than trended. */
    newProductAgeDays: number;
    /** Previous-period orders needed before growth is meaningful. */
    minimumPreviousOrders: number;
  };

  bands: {
    excellent: number;
    strong: number;
    testCarefully: number;
  };

  hiddenGems: {
    /** Delivery must beat the platform benchmark by at least this margin. */
    deliveryEdge: number;
    maxActiveMarketers: number;
    minGrowth: number;
    minMargin: number;
    minStockDays: number;
  };

  goodForTesting: {
    minSample: number;
    minStockDays: number;
    minMargin: number;
  };

  /** No orders for this many days marks a marketer inactive. */
  marketerInactivityDays: number;
}

export const DEFAULT_ANALYTICS_CONFIG: AnalyticsConfig = {
  currency: 'SAR',
  vatRate: 0.15,

  productScoreWeights: {
    delivery: 0.3,
    cancellation: 0.15,
    returns: 0.15,
    velocity: 0.15,
    stockHealth: 0.1,
    profitability: 0.1,
    growth: 0.05,
  },

  opportunityWeights: {
    productScore: 0.3,
    growth: 0.15,
    margin: 0.15,
    stockHealth: 0.1,
    competition: 0.15,
    freshness: 0.075,
    adoptionMomentum: 0.075,
  },

  confidence: {
    minimumSample: 20,
    mediumSample: 50,
    highSample: 200,
    minimumRegionSample: 15,
  },

  benchmarks: {
    deliveryRate: 0.75,
    cancellationRate: 0.12,
    returnRate: 0.05,
    strongDailyVelocity: 10,
    strongMargin: 0.35,
  },

  ceilings: {
    cancellationRate: 0.4,
    returnRate: 0.2,
  },

  stock: {
    healthyDays: 21,
    lowDays: 10,
    criticalDays: 4,
    criticalUnits: 20,
  },

  saturation: {
    moderateMarketers: 5,
    competitiveMarketers: 15,
    saturatedMarketers: 40,
    dominatedShare: 0.6,
  },

  growth: {
    rapidGrowth: 0.5,
    growing: 0.1,
    declining: -0.1,
    newProductAgeDays: 14,
    minimumPreviousOrders: 5,
  },

  bands: {
    excellent: 85,
    strong: 70,
    testCarefully: 50,
  },

  hiddenGems: {
    deliveryEdge: 0.05,
    maxActiveMarketers: 10,
    minGrowth: 0.05,
    minMargin: 0.25,
    minStockDays: 14,
  },

  goodForTesting: {
    minSample: 30,
    minStockDays: 14,
    minMargin: 0.2,
  },

  marketerInactivityDays: 30,
};

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export type AnalyticsConfigOverride = DeepPartial<AnalyticsConfig>;

/** Merges a stored override over the defaults, one level into each section. */
export function resolveConfig(
  override?: AnalyticsConfigOverride,
): AnalyticsConfig {
  if (!override) return DEFAULT_ANALYTICS_CONFIG;

  const merged: Record<string, unknown> = { ...DEFAULT_ANALYTICS_CONFIG };
  const defaults = DEFAULT_ANALYTICS_CONFIG as unknown as Record<string, unknown>;

  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const base = defaults[key];
    // Sections are merged one level deep so an override may set a single
    // threshold without having to restate its siblings.
    if (base !== null && typeof base === 'object' && !Array.isArray(base)) {
      merged[key] = { ...(base as object), ...(value as object) };
    } else {
      merged[key] = value;
    }
  }

  return merged as unknown as AnalyticsConfig;
}

/**
 * Weights are authored by hand and later by admins, so they are validated
 * rather than trusted. Returns the problems found; empty means valid.
 */
export function validateConfig(config: AnalyticsConfig): string[] {
  const errors: string[] = [];

  const sum = (weights: object) =>
    Object.values(weights).reduce((a: number, b) => a + Number(b), 0);

  const productSum = sum(config.productScoreWeights);
  if (Math.abs(productSum - 1) > 1e-9) {
    errors.push(`productScoreWeights must sum to 1, got ${productSum}`);
  }

  const opportunitySum = sum(config.opportunityWeights);
  if (Math.abs(opportunitySum - 1) > 1e-9) {
    errors.push(`opportunityWeights must sum to 1, got ${opportunitySum}`);
  }

  for (const [name, weights] of [
    ['productScoreWeights', config.productScoreWeights],
    ['opportunityWeights', config.opportunityWeights],
  ] as const) {
    for (const [key, weight] of Object.entries(weights)) {
      if (weight < 0) errors.push(`${name}.${key} must not be negative`);
    }
  }

  if (config.vatRate < 0 || config.vatRate >= 1) {
    errors.push(`vatRate must be in [0, 1), got ${config.vatRate}`);
  }

  const { minimumSample, mediumSample, highSample } = config.confidence;
  if (!(minimumSample <= mediumSample && mediumSample <= highSample)) {
    errors.push('confidence thresholds must be non-decreasing');
  }

  const { criticalDays, lowDays, healthyDays } = config.stock;
  if (!(criticalDays <= lowDays && lowDays <= healthyDays)) {
    errors.push('stock day thresholds must be non-decreasing');
  }

  const { testCarefully, strong, excellent } = config.bands;
  if (!(testCarefully <= strong && strong <= excellent)) {
    errors.push('score bands must be non-decreasing');
  }

  if (config.ceilings.cancellationRate <= config.benchmarks.cancellationRate) {
    errors.push('cancellation ceiling must exceed its benchmark');
  }
  if (config.ceilings.returnRate <= config.benchmarks.returnRate) {
    errors.push('return ceiling must exceed its benchmark');
  }

  return errors;
}
