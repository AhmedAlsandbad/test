import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateProfit,
  expectedMarginRate,
  extractVat,
  applyVat,
} from '../src/core/profit-calculator.ts';
import { DEFAULT_ANALYTICS_CONFIG } from '../src/config/analytics-config.ts';

describe('calculateProfit', () => {
  test('reproduces the specified worked example', () => {
    // Base 70, sell 120, 10 delivered, 300 ad spend.
    // Margin before ads = (120 - 70) * 10 = 500. Net = 500 - 300 = 200.
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 300,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 10,
    });

    assert.equal(result.grossMargin, 500);
    assert.equal(result.netProfit, 200);
    assert.equal(result.revenue, 1200);
    assert.equal(result.costOfGoods, 700);
  });

  test('derives per-order economics from the same example', () => {
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 300,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 10,
    });

    assert.equal(result.cpa, 30); // 300 / 10 delivered
    assert.equal(result.costPerOrder, 15); // 300 / 20
    assert.equal(result.grossMarginPerDeliveredOrder, 50);
    assert.equal(result.netProfitPerDeliveredOrder, 20);
    assert.equal(result.roas, 4); // 1200 / 300
    assert.equal(result.breakEvenCpa, 50); // full unit margin
    assert.equal(result.confirmationRate, 0.7);
    assert.equal(result.deliveryRate, 10 / 14);
  });

  test('breaks even exactly when ad spend equals gross margin', () => {
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 500,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 10,
    });

    assert.equal(result.netProfit, 0);
    assert.equal(result.cpa, result.breakEvenCpa);
  });

  test('break-even delivered orders covers ad spend and fixed costs', () => {
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 300,
      fixedCosts: 100,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 10,
    });

    // Unit margin 50; (300 + 100) / 50 = 8 delivered orders.
    assert.equal(result.breakEvenDeliveredOrders, 8);
  });

  test('counts marketer-paid shipping against the unit margin', () => {
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 300,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 10,
      shippingCostPerDeliveredOrder: 10,
    });

    assert.equal(result.shippingCost, 100);
    assert.equal(result.netProfit, 100); // 500 - 300 - 100
    assert.equal(result.breakEvenCpa, 40); // 50 unit margin less 10 shipping
  });

  test('recognises revenue on delivery, not on order', () => {
    // Twenty orders but zero deliveries earns nothing while ads still cost.
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 300,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 0,
    });

    assert.equal(result.revenue, 0);
    assert.equal(result.netProfit, -300);
    assert.equal(result.cpa, null);
    assert.equal(result.roas, 0);
  });

  test('flags pricing that cannot break even at any ad spend', () => {
    const result = calculateProfit({
      basePrice: 120,
      sellingPrice: 100,
      adSpend: 100,
      orders: 10,
      confirmedOrders: 8,
      deliveredOrders: 5,
    });

    assert.equal(result.breakEvenCpa, null);
    assert.equal(result.breakEvenDeliveredOrders, null);
    assert.ok(result.warnings.includes('no_margin_at_current_prices'));
    assert.ok(result.warnings.includes('selling_price_below_base_price'));
  });

  test('flags impossible order funnels instead of silently accepting them', () => {
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 100,
      orders: 5,
      confirmedOrders: 10,
      deliveredOrders: 12,
    });

    assert.ok(result.warnings.includes('confirmed_orders_exceed_orders'));
    assert.ok(result.warnings.includes('delivered_orders_exceed_confirmed_orders'));
  });

  test('never divides by zero on an empty campaign', () => {
    const result = calculateProfit({
      basePrice: 0,
      sellingPrice: 0,
      adSpend: 0,
      orders: 0,
      confirmedOrders: 0,
      deliveredOrders: 0,
    });

    assert.equal(result.netProfit, 0);
    assert.equal(result.cpa, null);
    assert.equal(result.roas, null);
    assert.equal(result.roi, null);
    assert.equal(result.confirmationRate, null);
  });

  test('clamps negative inputs rather than producing negative revenue', () => {
    const result = calculateProfit({
      basePrice: -70,
      sellingPrice: 120,
      adSpend: -300,
      orders: -5,
      confirmedOrders: -5,
      deliveredOrders: -5,
    });

    assert.equal(result.revenue, 0);
    assert.equal(result.adSpend, 0);
    assert.ok(result.netProfit >= 0);
  });

  test('multiplies through units per order', () => {
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 300,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 10,
      unitsPerOrder: 2,
    });

    assert.equal(result.revenue, 2400);
    assert.equal(result.grossMargin, 1000);
    assert.equal(result.netProfit, 700);
  });

  test('roi measures profit against total marketer outlay', () => {
    const result = calculateProfit({
      basePrice: 70,
      sellingPrice: 120,
      adSpend: 300,
      orders: 20,
      confirmedOrders: 14,
      deliveredOrders: 10,
    });

    // Investment = 700 goods + 300 ads = 1000; profit 200 => 20%.
    assert.equal(result.roi, 0.2);
  });
});

describe('margin helpers', () => {
  test('expectedMarginRate is a fraction of selling price', () => {
    assert.equal(expectedMarginRate(70, 120), 50 / 120);
  });

  test('expectedMarginRate refuses to divide by an unset price', () => {
    assert.equal(expectedMarginRate(70, 0), null);
  });

  test('margin rate goes negative when selling below cost', () => {
    assert.ok((expectedMarginRate(120, 100) ?? 0) < 0);
  });
});

describe('VAT at the Saudi 15% rate', () => {
  test('extractVat splits a gross amount', () => {
    const { net, vat } = extractVat(115);
    assert.ok(Math.abs(net - 100) < 1e-9);
    assert.ok(Math.abs(vat - 15) < 1e-9);
  });

  test('applyVat is the inverse of extractVat', () => {
    const gross = applyVat(100).gross;
    assert.ok(Math.abs(extractVat(gross).net - 100) < 1e-9);
  });

  test('uses the configured rate', () => {
    assert.equal(DEFAULT_ANALYTICS_CONFIG.vatRate, 0.15);
  });
});
