/**
 * Competition / saturation engine.
 *
 * Operates strictly on anonymized counts. Marketer identities must never be
 * passed into this module, and nothing it returns may reveal who is selling
 * what.
 */

import type { AnalyticsConfig } from '../config/analytics-config.ts';
import type { AdoptionSnapshot, CompetitionLevel } from '../types/metrics.ts';
import { clamp } from './metrics.ts';

export interface SaturationResult {
  level: CompetitionLevel;
  activeMarketers: number;
  newMarketers: number;
  /** Fraction of active marketers who joined this period. */
  adoptionMomentum: number | null;
  /** 1 = wide open, 0 = fully saturated. Feeds the opportunity score. */
  opennessScore: number | null;
}

/**
 * Grades how contested a product is.
 *
 * The raw marketer count is adjusted for concentration: twenty marketers where
 * one holds most of the volume leaves more room for a newcomer than twenty
 * splitting it evenly, so a dominated product is graded one band gentler.
 */
export function computeSaturation(
  adoption: AdoptionSnapshot,
  config: AnalyticsConfig,
): SaturationResult {
  const activeMarketers = Math.max(0, adoption.activeMarketers || 0);
  const newMarketers = Math.max(0, adoption.newMarketers || 0);

  if (activeMarketers === 0) {
    return {
      level: 'low',
      activeMarketers: 0,
      newMarketers,
      adoptionMomentum: null,
      opennessScore: 1,
    };
  }

  const { moderateMarketers, competitiveMarketers, saturatedMarketers } =
    config.saturation;

  let level: CompetitionLevel;
  if (activeMarketers >= saturatedMarketers) level = 'saturated';
  else if (activeMarketers >= competitiveMarketers) level = 'competitive';
  else if (activeMarketers >= moderateMarketers) level = 'moderate';
  else level = 'low';

  const dominated =
    adoption.topMarketerOrderShare !== null &&
    adoption.topMarketerOrderShare !== undefined &&
    adoption.topMarketerOrderShare >= config.saturation.dominatedShare;

  if (dominated) level = relaxOneBand(level);

  return {
    level,
    activeMarketers,
    newMarketers,
    adoptionMomentum: clamp(newMarketers / activeMarketers),
    opennessScore: opennessFromCount(activeMarketers, dominated, config),
  };
}

function relaxOneBand(level: CompetitionLevel): CompetitionLevel {
  switch (level) {
    case 'saturated':
      return 'competitive';
    case 'competitive':
      return 'moderate';
    case 'moderate':
      return 'low';
    default:
      return level;
  }
}

/**
 * Maps marketer count onto [0, 1] openness, decaying toward zero as the count
 * approaches the saturation threshold.
 */
function opennessFromCount(
  activeMarketers: number,
  dominated: boolean,
  config: AnalyticsConfig,
): number {
  const ceiling = Math.max(1, config.saturation.saturatedMarketers);
  const base = clamp(1 - activeMarketers / ceiling);
  // A dominated product is more open than the raw count suggests; recover part
  // of the gap to 1 rather than jumping straight there.
  return dominated ? clamp(base + (1 - base) * 0.3) : base;
}

/**
 * Rising adoption is a signal others have validated the product, but runaway
 * adoption means the window is closing. Peak score sits at moderate momentum.
 */
export function scoreAdoptionMomentum(
  saturation: SaturationResult,
): number | null {
  if (saturation.adoptionMomentum === null) return null;
  const m = saturation.adoptionMomentum;
  // Triangular: 0 at m=0, 1 at m=0.4, decaying to 0.25 at m=1.
  if (m <= 0.4) return clamp(m / 0.4);
  return clamp(1 - ((m - 0.4) / 0.6) * 0.75);
}
