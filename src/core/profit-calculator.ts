/**
 * Marketer-facing profitability engine.
 *
 * Scope rule: this models the *marketer's* economics only. Warehousing,
 * packing, staffing and other platform-side costs are deliberately absent —
 * the marketer does not pay them, so including them would understate their
 * real profit. Only costs the marketer actually bears belong here.
 *
 * All amounts are SAR.
 */

import {
  DEFAULT_ANALYTICS_CONFIG,
  type AnalyticsConfig,
} from '../config/analytics-config.ts';
import { rate } from './metrics.ts';

export interface ProfitInput {
  /** What the marketer pays the platform per unit. */
  basePrice: number;
  /** What the customer pays the marketer per unit. */
  sellingPrice: number;
  /** Total advertising spend for the campaign. */
  adSpend: number;
  orders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  /** Per-delivered-order costs the marketer pays directly, if any. */
  shippingCostPerDeliveredOrder?: number;
  /** Fixed costs borne by the marketer over the period, if any. */
  fixedCosts?: number;
  /** Units per order; defaults to 1. */
  unitsPerOrder?: number;
}

export interface ProfitResult {
  currency: string;
  revenue: number;
  costOfGoods: number;
  /** Revenue less cost of goods, before advertising. */
  grossMargin: number;
  grossMarginPerDeliveredOrder: number | null;
  /** Margin as a fraction of revenue. */
  grossMarginRate: number | null;
  adSpend: number;
  shippingCost: number;
  fixedCosts: number;
  netProfit: number;
  netProfitPerDeliveredOrder: number | null;

  costPerOrder: number | null;
  costPerConfirmedOrder: number | null;
  /** Ad cost per delivered order — the CPA that actually matters under COD. */
  cpa: number | null;

  roas: number | null;
  /** Return on total marketer investment, as a fraction. */
  roi: number | null;

  /** Highest ad cost per delivered order that still breaks even. */
  breakEvenCpa: number | null;
  breakEvenRoas: number | null;

  /** Delivered orders needed to cover ad spend and fixed costs. */
  breakEvenDeliveredOrders: number | null;

  confirmationRate: number | null;
  deliveryRate: number | null;

  warnings: string[];
}

function nonNegative(value: number | undefined, fallback = 0): number {
  if (value === undefined || value === null || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, value);
}

/**
 * Computes the full marketer P&L for a campaign.
 *
 * Revenue is recognised on delivery, not on order: under cash-on-delivery an
 * undelivered order produces no money but has already consumed ad spend.
 */
export function calculateProfit(
  input: ProfitInput,
  config: AnalyticsConfig = DEFAULT_ANALYTICS_CONFIG,
): ProfitResult {
  const warnings: string[] = [];

  const basePrice = nonNegative(input.basePrice);
  const sellingPrice = nonNegative(input.sellingPrice);
  const adSpend = nonNegative(input.adSpend);
  const unitsPerOrder = Math.max(1, nonNegative(input.unitsPerOrder, 1));
  const fixedCosts = nonNegative(input.fixedCosts);
  const shippingPerOrder = nonNegative(input.shippingCostPerDeliveredOrder);

  const orders = Math.floor(nonNegative(input.orders));
  const confirmedOrders = Math.floor(nonNegative(input.confirmedOrders));
  const deliveredOrders = Math.floor(nonNegative(input.deliveredOrders));

  if (confirmedOrders > orders) {
    warnings.push('confirmed_orders_exceed_orders');
  }
  if (deliveredOrders > confirmedOrders) {
    warnings.push('delivered_orders_exceed_confirmed_orders');
  }
  if (sellingPrice > 0 && sellingPrice < basePrice) {
    warnings.push('selling_price_below_base_price');
  }

  const units = deliveredOrders * unitsPerOrder;
  const revenue = sellingPrice * units;
  const costOfGoods = basePrice * units;
  const grossMargin = revenue - costOfGoods;
  const shippingCost = shippingPerOrder * deliveredOrders;

  const netProfit = grossMargin - adSpend - shippingCost - fixedCosts;
  const totalInvestment = costOfGoods + adSpend + shippingCost + fixedCosts;

  const unitMargin = (sellingPrice - basePrice) * unitsPerOrder - shippingPerOrder;

  // Break-even CPA is the per-delivered-order ad budget that exactly consumes
  // the unit margin. A non-positive unit margin cannot break even at any spend.
  const breakEvenCpa = unitMargin > 0 ? unitMargin : null;
  if (unitMargin <= 0 && sellingPrice > 0) {
    warnings.push('no_margin_at_current_prices');
  }

  const breakEvenRoas =
    grossMargin > 0 && revenue > 0 ? revenue / grossMargin : null;

  const breakEvenDeliveredOrders =
    unitMargin > 0 ? Math.ceil((adSpend + fixedCosts) / unitMargin) : null;

  return {
    currency: config.currency,
    revenue,
    costOfGoods,
    grossMargin,
    grossMarginPerDeliveredOrder: rate(grossMargin, deliveredOrders),
    grossMarginRate: rate(grossMargin, revenue),
    adSpend,
    shippingCost,
    fixedCosts,
    netProfit,
    netProfitPerDeliveredOrder: rate(netProfit, deliveredOrders),

    costPerOrder: rate(adSpend, orders),
    costPerConfirmedOrder: rate(adSpend, confirmedOrders),
    cpa: rate(adSpend, deliveredOrders),

    roas: rate(revenue, adSpend),
    roi: rate(netProfit, totalInvestment),

    breakEvenCpa,
    breakEvenRoas,
    breakEvenDeliveredOrders,

    confirmationRate: rate(confirmedOrders, orders),
    deliveryRate: rate(deliveredOrders, confirmedOrders),

    warnings,
  };
}

/**
 * Expected margin fraction at recommended pricing, used by the scoring
 * engines. Returns null when pricing is not set.
 */
export function expectedMarginRate(
  basePrice: number,
  sellingPrice: number,
): number | null {
  if (!Number.isFinite(basePrice) || !Number.isFinite(sellingPrice)) return null;
  if (sellingPrice <= 0) return null;
  return (sellingPrice - basePrice) / sellingPrice;
}

/** Splits a VAT-inclusive amount into its net and tax parts. */
export function extractVat(
  grossAmount: number,
  config: AnalyticsConfig = DEFAULT_ANALYTICS_CONFIG,
): { net: number; vat: number; gross: number } {
  const gross = nonNegative(grossAmount);
  const net = gross / (1 + config.vatRate);
  return { net, vat: gross - net, gross };
}

/** Adds VAT to a net amount. */
export function applyVat(
  netAmount: number,
  config: AnalyticsConfig = DEFAULT_ANALYTICS_CONFIG,
): { net: number; vat: number; gross: number } {
  const net = nonNegative(netAmount);
  const vat = net * config.vatRate;
  return { net, vat, gross: net + vat };
}
