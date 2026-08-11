/**
 * Stock coverage and health.
 *
 * Days of cover is an estimate derived from recent velocity and must always be
 * presented as such — it assumes demand holds steady, which it does not.
 */

import type { AnalyticsConfig } from '../config/analytics-config.ts';
import type { StockSnapshot, StockStatus } from '../types/metrics.ts';
import { clamp } from './metrics.ts';

export interface StockIntelligence {
  available: number;
  reserved: number;
  /** Units sold per day across the velocity window. */
  averageDailySales: number | null;
  /** Estimated days until stock-out at current velocity; null when unknowable. */
  daysOfCover: number | null;
  status: StockStatus;
  /** Stock contribution to scoring, in [0, 1]. */
  healthScore: number;
  /** True when cover could not be estimated and status came from units alone. */
  estimatedFromUnitsOnly: boolean;
}

export function computeStockIntelligence(
  stock: StockSnapshot,
  config: AnalyticsConfig,
): StockIntelligence {
  const available = Math.max(0, stock.available || 0);
  const reserved = Math.max(0, stock.reserved || 0);
  const windowDays = Math.max(0, stock.windowDays || 0);
  const sold = Math.max(0, stock.soldInWindow || 0);

  const averageDailySales = windowDays > 0 ? sold / windowDays : null;

  // With no recent sales there is no meaningful burn rate, so cover is
  // unknowable rather than infinite.
  const daysOfCover =
    averageDailySales !== null && averageDailySales > 0
      ? available / averageDailySales
      : null;

  const status = classifyStock(available, daysOfCover, config);

  return {
    available,
    reserved,
    averageDailySales,
    daysOfCover,
    status,
    healthScore: stockHealthScore(available, daysOfCover, status, config),
    estimatedFromUnitsOnly: daysOfCover === null,
  };
}

export function classifyStock(
  available: number,
  daysOfCover: number | null,
  config: AnalyticsConfig,
): StockStatus {
  if (available <= 0) return 'out_of_stock';

  if (daysOfCover === null) {
    // No velocity signal: fall back to raw units so a nearly empty shelf still
    // reads as critical.
    return available <= config.stock.criticalUnits ? 'critical' : 'healthy';
  }

  if (daysOfCover <= config.stock.criticalDays) return 'critical';
  if (daysOfCover <= config.stock.lowDays) return 'low';
  if (daysOfCover < config.stock.healthyDays) return 'low';
  return 'healthy';
}

function stockHealthScore(
  available: number,
  daysOfCover: number | null,
  status: StockStatus,
  config: AnalyticsConfig,
): number {
  if (status === 'out_of_stock') return 0;
  if (daysOfCover === null) {
    return available <= config.stock.criticalUnits ? 0.25 : 0.6;
  }
  return clamp(daysOfCover / config.stock.healthyDays);
}

/**
 * A product whose demand is climbing while cover shrinks is the case worth
 * warning about — either signal alone is routine.
 */
export function shouldWarnLowStock(
  stock: StockIntelligence,
  growth: number | null,
  config: AnalyticsConfig,
): boolean {
  if (stock.status === 'out_of_stock') return true;
  const growing = growth !== null && growth >= config.growth.growing;
  const tight = stock.status === 'critical' || stock.status === 'low';
  return growing && tight;
}
