/**
 * Data contract for the product intelligence core.
 *
 * Nothing in this package reads a database. The host platform is responsible
 * for producing these shapes from its own orders/inventory tables; every
 * formula in `src/core` is a pure function over them. That keeps the business
 * logic portable across whatever ORM and framework the platform actually uses.
 */

/** Normalized, courier-independent order lifecycle status. */
export type NormalizedOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'returned'
  | 'failed_delivery';

/**
 * Raw order counters for a single product over a single period.
 * These are counts of orders, not of line items.
 */
export interface OrderCounters {
  /** Every order placed in the period, regardless of outcome. */
  total: number;
  confirmed: number;
  delivered: number;
  cancelled: number;
  returned: number;
  failedDelivery: number;
}

/** Rates derived from `OrderCounters`. All values are fractions in [0, 1]. */
export interface OrderRates {
  confirmationRate: number | null;
  deliveryRate: number | null;
  cancellationRate: number | null;
  returnRate: number | null;
  failedDeliveryRate: number | null;
}

/**
 * How much we trust a rate computed from a given sample.
 *
 * `insufficient` is deliberately not a low score — callers must render
 * "Not Enough Data" rather than a misleading number.
 */
export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'insufficient';

export interface Confidence {
  level: ConfidenceLevel;
  sampleSize: number;
  /** True when the sample is large enough to score at all. */
  scorable: boolean;
}

/** Inventory position for a product at evaluation time. */
export interface StockSnapshot {
  available: number;
  reserved: number;
  /** Units sold (delivered) within the trailing window used for velocity. */
  soldInWindow: number;
  /** Length in days of the window `soldInWindow` covers. */
  windowDays: number;
}

export type StockStatus = 'healthy' | 'low' | 'critical' | 'out_of_stock';

/** Pricing inputs, all in SAR, all VAT-exclusive unless stated otherwise. */
export interface Pricing {
  /** What the marketer pays the platform per unit. */
  basePrice: number;
  /** Platform-recommended retail price per unit. */
  recommendedSellingPrice: number;
}

/**
 * Anonymized adoption data. Individual marketer identity must never reach
 * this layer — only counts.
 */
export interface AdoptionSnapshot {
  /** Distinct marketers with at least one order for this product in the period. */
  activeMarketers: number;
  /** Marketers whose first-ever order for this product fell in the period. */
  newMarketers: number;
  /**
   * Share of the period's orders held by the single largest marketer, in
   * [0, 1]. High concentration means one seller dominates, which reads as
   * less contested for a newcomer than the raw marketer count suggests.
   */
  topMarketerOrderShare: number | null;
}

export type CompetitionLevel =
  | 'low'
  | 'moderate'
  | 'competitive'
  | 'saturated'
  | 'unknown';

export type TrendLabel =
  | 'rapid_growth'
  | 'growing'
  | 'stable'
  | 'declining'
  | 'new'
  | 'unknown';

export type ProductAgeBucket = 'new' | 'last_7_days' | 'last_30_days' | 'older';

/**
 * Everything the scoring engines need about one product for one date range.
 * Assembled by the host platform's aggregation layer.
 */
export interface ProductMetricInput {
  productId: string;
  /** Counters for the selected period. */
  current: OrderCounters;
  /** Counters for the immediately preceding period of equal length. */
  previous: OrderCounters;
  stock: StockSnapshot;
  pricing: Pricing;
  adoption: AdoptionSnapshot;
  /** Days since the product was first listed on the platform. */
  ageDays: number;
}

export type ScoreBand =
  | 'excellent'
  | 'strong'
  | 'test_carefully'
  | 'risky'
  | 'not_enough_data';

/** Per-factor contribution, retained so the UI can explain a score. */
export interface ScoreFactor {
  key: string;
  /** Normalized factor performance in [0, 1] before weighting. */
  normalized: number;
  weight: number;
  /** `normalized * weight * 100`, i.e. points contributed to the 0-100 score. */
  points: number;
  /** Set when this factor had no usable data and was redistributed away. */
  omitted?: boolean;
}

export interface ProductScoreResult {
  /** Null when there is not enough data to score honestly. */
  score: number | null;
  band: ScoreBand;
  confidence: Confidence;
  factors: ScoreFactor[];
}

export interface OpportunityScoreResult {
  score: number | null;
  band: ScoreBand;
  confidence: Confidence;
  factors: ScoreFactor[];
}
