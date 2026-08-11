/**
 * Explorer quick presets, expressed as declarative filter/sort criteria.
 *
 * Presets are data, not UI: the API layer translates a `PresetDefinition` into
 * query predicates so a preset returns exactly what its label claims. They are
 * built from the same config thresholds as the scoring engines, so tuning the
 * config retunes the presets.
 */

import type { AnalyticsConfig } from '../config/analytics-config.ts';
import type { CompetitionLevel, StockStatus, TrendLabel } from '../types/metrics.ts';

export type SortKey =
  | 'recommended'
  | 'product_score'
  | 'opportunity_score'
  | 'growth'
  | 'orders'
  | 'delivered'
  | 'delivery_rate'
  | 'cancellation_rate'
  | 'return_rate'
  | 'profit'
  | 'stock'
  | 'newest';

export interface ExplorerCriteria {
  minProductScore?: number;
  minOpportunityScore?: number;
  minDeliveryRate?: number;
  maxCancellationRate?: number;
  maxReturnRate?: number;
  minGrowth?: number;
  maxGrowth?: number;
  minMarginRate?: number;
  minStockDays?: number;
  minAvailableStock?: number;
  maxActiveMarketers?: number;
  minOrders?: number;
  maxAgeDays?: number;
  stockStatuses?: StockStatus[];
  competitionLevels?: CompetitionLevel[];
  trends?: TrendLabel[];
  /** Require a scorable sample; presets that make claims must set this. */
  requireScorable?: boolean;
}

export interface PresetDefinition {
  key: string;
  labelEn: string;
  labelAr: string;
  icon: string;
  description: string;
  criteria: ExplorerCriteria;
  sort: SortKey;
}

export type PresetKey =
  | 'trending'
  | 'hidden_gems'
  | 'new_products'
  | 'high_stock'
  | 'high_delivery'
  | 'high_margin'
  | 'fast_movers'
  | 'good_for_testing';

export function buildPresets(
  config: AnalyticsConfig,
): Record<PresetKey, PresetDefinition> {
  const { benchmarks, hiddenGems, goodForTesting, growth, stock } = config;

  return {
    trending: {
      key: 'trending',
      labelEn: 'Trending',
      labelAr: 'الأكثر رواجاً',
      icon: '🔥',
      description: 'Products whose order volume is climbing fastest this period.',
      criteria: {
        minGrowth: growth.growing,
        trends: ['rapid_growth', 'growing'],
        requireScorable: true,
      },
      sort: 'growth',
    },

    hidden_gems: {
      key: 'hidden_gems',
      labelEn: 'Hidden Gems',
      labelAr: 'فرص مخفية',
      icon: '💎',
      // Explicitly not "best sellers": the point is products performing well
      // that few marketers have found yet.
      description:
        'Strong delivery and margin with low return rates, still carried by few marketers.',
      criteria: {
        minDeliveryRate: benchmarks.deliveryRate + hiddenGems.deliveryEdge,
        maxReturnRate: benchmarks.returnRate,
        maxCancellationRate: benchmarks.cancellationRate,
        minGrowth: hiddenGems.minGrowth,
        minMarginRate: hiddenGems.minMargin,
        minStockDays: hiddenGems.minStockDays,
        maxActiveMarketers: hiddenGems.maxActiveMarketers,
        competitionLevels: ['low', 'moderate'],
        requireScorable: true,
      },
      sort: 'opportunity_score',
    },

    new_products: {
      key: 'new_products',
      labelEn: 'New Products',
      labelAr: 'منتجات جديدة',
      icon: '🆕',
      description: 'Recently listed products, newest first.',
      criteria: { maxAgeDays: growth.newProductAgeDays },
      sort: 'newest',
    },

    high_stock: {
      key: 'high_stock',
      labelEn: 'High Stock',
      labelAr: 'مخزون وفير',
      icon: '📦',
      description: 'Deep inventory with comfortable days of cover.',
      criteria: {
        stockStatuses: ['healthy'],
        minStockDays: stock.healthyDays,
      },
      sort: 'stock',
    },

    high_delivery: {
      key: 'high_delivery',
      labelEn: 'High Delivery',
      labelAr: 'نسبة توصيل عالية',
      icon: '✅',
      description: 'Delivery performance above the platform benchmark.',
      criteria: {
        minDeliveryRate: benchmarks.deliveryRate,
        requireScorable: true,
      },
      sort: 'delivery_rate',
    },

    high_margin: {
      key: 'high_margin',
      labelEn: 'High Margin',
      labelAr: 'هامش ربح مرتفع',
      icon: '💰',
      description: 'Widest gap between base price and recommended selling price.',
      criteria: { minMarginRate: benchmarks.strongMargin },
      sort: 'profit',
    },

    fast_movers: {
      key: 'fast_movers',
      labelEn: 'Fast Movers',
      labelAr: 'الأسرع مبيعاً',
      icon: '⚡',
      description: 'Highest delivered volume in the selected period.',
      criteria: { requireScorable: true },
      sort: 'delivered',
    },

    good_for_testing: {
      key: 'good_for_testing',
      labelEn: 'Good for Testing',
      labelAr: 'مناسب للتجربة',
      icon: '🧪',
      description:
        'Enough history to trust, healthy delivery and margin, room left to compete.',
      criteria: {
        minOrders: goodForTesting.minSample,
        minDeliveryRate: benchmarks.deliveryRate,
        maxReturnRate: benchmarks.returnRate,
        maxCancellationRate: benchmarks.cancellationRate,
        minMarginRate: goodForTesting.minMargin,
        minStockDays: goodForTesting.minStockDays,
        competitionLevels: ['low', 'moderate'],
        minGrowth: 0,
        requireScorable: true,
      },
      sort: 'opportunity_score',
    },
  };
}
