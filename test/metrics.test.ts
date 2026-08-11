import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  assessConfidence,
  bucketProductAge,
  computeGrowth,
  computeRates,
  rate,
  scoreAbove,
  scoreBelow,
} from '../src/core/metrics.ts';
import {
  DEFAULT_ANALYTICS_CONFIG as CONFIG,
  resolveConfig,
  validateConfig,
} from '../src/config/analytics-config.ts';
import {
  normalizeOrderStatus,
  registerCarrierStatusMap,
  isConfirmed,
  isTerminal,
} from '../src/core/order-status.ts';
import { computeStockIntelligence, shouldWarnLowStock } from '../src/core/stock.ts';
import { computeSaturation } from '../src/core/saturation.ts';

describe('rate', () => {
  test('reports an empty denominator as null, not zero', () => {
    assert.equal(rate(0, 0), null);
    assert.equal(rate(5, 0), null);
  });

  test('divides normally', () => {
    assert.equal(rate(3, 4), 0.75);
  });
});

describe('computeRates', () => {
  const counters = {
    total: 100,
    confirmed: 80,
    delivered: 60,
    cancelled: 20,
    returned: 6,
    failedDelivery: 8,
  };

  test('measures delivery against confirmed orders', () => {
    assert.equal(computeRates(counters).deliveryRate, 0.75);
  });

  test('measures cancellation against all orders', () => {
    assert.equal(computeRates(counters).cancellationRate, 0.2);
  });

  test('measures returns against delivered orders', () => {
    assert.equal(computeRates(counters).returnRate, 0.1);
  });

  test('returns null rates for a product with no orders', () => {
    const empty = computeRates({
      total: 0,
      confirmed: 0,
      delivered: 0,
      cancelled: 0,
      returned: 0,
      failedDelivery: 0,
    });
    assert.equal(empty.deliveryRate, null);
    assert.equal(empty.cancellationRate, null);
  });
});

describe('assessConfidence', () => {
  test('refuses to grade below the minimum sample', () => {
    const result = assessConfidence(10, CONFIG);
    assert.equal(result.level, 'insufficient');
    assert.equal(result.scorable, false);
  });

  test('separates a large sample from a small one at the same rate', () => {
    // The spec's case: 90% delivery from 10 orders must not read like 3,000.
    assert.equal(assessConfidence(10, CONFIG).scorable, false);
    assert.equal(assessConfidence(3000, CONFIG).level, 'high');
  });

  test('grades the middle bands', () => {
    assert.equal(assessConfidence(25, CONFIG).level, 'low');
    assert.equal(assessConfidence(60, CONFIG).level, 'medium');
  });

  test('honours a stricter per-call minimum for regions', () => {
    const result = assessConfidence(16, CONFIG, CONFIG.confidence.minimumRegionSample);
    assert.equal(result.scorable, true);
  });
});

describe('computeGrowth', () => {
  test('computes period-over-period change', () => {
    const result = computeGrowth(138, 100, 90, CONFIG);
    assert.ok(Math.abs((result.growth ?? 0) - 0.38) < 1e-9);
    assert.equal(result.trend, 'growing');
  });

  test('labels a large jump as rapid growth', () => {
    assert.equal(computeGrowth(200, 100, 90, CONFIG).trend, 'rapid_growth');
  });

  test('labels a drop as declining', () => {
    assert.equal(computeGrowth(50, 100, 90, CONFIG).trend, 'declining');
  });

  test('labels a flat period as stable', () => {
    assert.equal(computeGrowth(102, 100, 90, CONFIG).trend, 'stable');
  });

  test('refuses to report growth from a near-zero base', () => {
    // 1 order after 0 is noise, not infinite growth.
    const result = computeGrowth(1, 0, 90, CONFIG);
    assert.equal(result.growth, null);
    assert.equal(result.trend, 'unknown');
  });

  test('labels a young product new rather than untrended', () => {
    assert.equal(computeGrowth(5, 0, 3, CONFIG).trend, 'new');
  });
});

describe('bucketProductAge', () => {
  test('buckets by listing age', () => {
    assert.equal(bucketProductAge(1), 'new');
    assert.equal(bucketProductAge(5), 'last_7_days');
    assert.equal(bucketProductAge(20), 'last_30_days');
    assert.equal(bucketProductAge(200), 'older');
  });
});

describe('benchmark scoring', () => {
  test('scoreAbove saturates at the benchmark', () => {
    assert.equal(scoreAbove(0.9, 0.75), 1);
    assert.equal(scoreAbove(0, 0.75), 0);
  });

  test('scoreBelow rewards staying under the benchmark', () => {
    assert.equal(scoreBelow(0.03, 0.05, 0.2), 1);
    assert.equal(scoreBelow(0.25, 0.05, 0.2), 0);
  });

  test('scoreBelow interpolates between benchmark and ceiling', () => {
    const mid = scoreBelow(0.125, 0.05, 0.2);
    assert.ok(Math.abs((mid ?? 0) - 0.5) < 1e-9);
  });

  test('passes null through rather than scoring absent data as zero', () => {
    assert.equal(scoreAbove(null, 0.75), null);
    assert.equal(scoreBelow(null, 0.05, 0.2), null);
  });
});

describe('order status normalization', () => {
  test('maps platform labels', () => {
    assert.equal(normalizeOrderStatus('DELIVERED').status, 'delivered');
    assert.equal(normalizeOrderStatus('out for delivery').status, 'out_for_delivery');
    assert.equal(normalizeOrderStatus('Canceled').status, 'cancelled');
  });

  test('maps Arabic labels', () => {
    assert.equal(normalizeOrderStatus('تم التوصيل').status, 'delivered');
    assert.equal(normalizeOrderStatus('مرتجع').status, 'returned');
  });

  test('reports unknown labels instead of guessing a bucket', () => {
    const result = normalizeOrderStatus('quantum_superposition');
    assert.equal(result.status, null);
    assert.equal(result.unmapped, true);
  });

  test('treats missing status as unmapped', () => {
    assert.equal(normalizeOrderStatus(null).unmapped, true);
    assert.equal(normalizeOrderStatus('').unmapped, true);
  });

  test('lets a carrier override a shared label', () => {
    registerCarrierStatusMap('testcourier', { 'on hold': 'pending' });
    assert.equal(normalizeOrderStatus('on hold', 'testcourier').status, 'pending');
    // Other carriers are unaffected and still report it unmapped.
    assert.equal(normalizeOrderStatus('on hold', 'othercourier').status, null);
  });

  test('classifies lifecycle membership', () => {
    assert.equal(isConfirmed('delivered'), true);
    assert.equal(isConfirmed('pending'), false);
    assert.equal(isTerminal('delivered'), true);
    assert.equal(isTerminal('shipped'), false);
  });
});

describe('stock intelligence', () => {
  test('estimates days of cover from recent velocity', () => {
    const stock = computeStockIntelligence(
      { available: 300, reserved: 20, soldInWindow: 300, windowDays: 30 },
      CONFIG,
    );
    assert.equal(stock.averageDailySales, 10);
    assert.equal(stock.daysOfCover, 30);
    assert.equal(stock.status, 'healthy');
  });

  test('marks thin cover as critical', () => {
    const stock = computeStockIntelligence(
      { available: 20, reserved: 0, soldInWindow: 300, windowDays: 30 },
      CONFIG,
    );
    assert.equal(stock.daysOfCover, 2);
    assert.equal(stock.status, 'critical');
  });

  test('treats zero stock as out of stock', () => {
    const stock = computeStockIntelligence(
      { available: 0, reserved: 0, soldInWindow: 100, windowDays: 30 },
      CONFIG,
    );
    assert.equal(stock.status, 'out_of_stock');
    assert.equal(stock.healthScore, 0);
  });

  test('reports cover as unknowable without sales, not infinite', () => {
    const stock = computeStockIntelligence(
      { available: 500, reserved: 0, soldInWindow: 0, windowDays: 30 },
      CONFIG,
    );
    assert.equal(stock.daysOfCover, null);
    assert.equal(stock.estimatedFromUnitsOnly, true);
  });

  test('warns when demand climbs while cover shrinks', () => {
    const tight = computeStockIntelligence(
      { available: 30, reserved: 0, soldInWindow: 300, windowDays: 30 },
      CONFIG,
    );
    assert.equal(shouldWarnLowStock(tight, 0.4, CONFIG), true);
    // Same stock, flat demand: routine, not a warning.
    assert.equal(shouldWarnLowStock(tight, 0, CONFIG), false);
  });
});

describe('saturation', () => {
  const adoption = (activeMarketers: number, newMarketers = 0, share: number | null = null) => ({
    activeMarketers,
    newMarketers,
    topMarketerOrderShare: share,
  });

  test('grades competition by marketer count', () => {
    assert.equal(computeSaturation(adoption(2), CONFIG).level, 'low');
    assert.equal(computeSaturation(adoption(8), CONFIG).level, 'moderate');
    assert.equal(computeSaturation(adoption(20), CONFIG).level, 'competitive');
    assert.equal(computeSaturation(adoption(60), CONFIG).level, 'saturated');
  });

  test('treats a dominated product as one band more open', () => {
    assert.equal(computeSaturation(adoption(20, 0, 0.8), CONFIG).level, 'moderate');
  });

  test('reads an unsold product as fully open', () => {
    const result = computeSaturation(adoption(0), CONFIG);
    assert.equal(result.level, 'low');
    assert.equal(result.opennessScore, 1);
  });

  test('openness falls as marketers pile in', () => {
    const few = computeSaturation(adoption(2), CONFIG).opennessScore ?? 0;
    const many = computeSaturation(adoption(30), CONFIG).opennessScore ?? 0;
    assert.ok(few > many);
  });

  test('computes adoption momentum as the newcomer share', () => {
    assert.equal(computeSaturation(adoption(10, 4), CONFIG).adoptionMomentum, 0.4);
  });
});

describe('analytics config', () => {
  test('default weights are valid', () => {
    assert.deepEqual(validateConfig(CONFIG), []);
  });

  test('catches weights that do not sum to 1', () => {
    const broken = resolveConfig({
      productScoreWeights: { delivery: 0.9, cancellation: 0.9 },
    });
    assert.ok(validateConfig(broken).some((e) => e.includes('must sum to 1')));
  });

  test('catches inverted thresholds', () => {
    const broken = resolveConfig({ bands: { excellent: 10, strong: 80 } });
    assert.ok(validateConfig(broken).some((e) => e.includes('score bands')));
  });

  test('merges an override without dropping sibling keys', () => {
    const merged = resolveConfig({ benchmarks: { deliveryRate: 0.8 } });
    assert.equal(merged.benchmarks.deliveryRate, 0.8);
    assert.equal(merged.benchmarks.returnRate, CONFIG.benchmarks.returnRate);
  });

  test('returns defaults untouched when no override is given', () => {
    assert.equal(resolveConfig(), CONFIG);
  });
});

describe('confirmed-status membership', () => {
  test('a failed delivery still counts as confirmed', () => {
    // It was accepted by the customer and entered fulfilment; excluding it
    // would drop every failed attempt out of the delivery-rate denominator
    // and overstate delivery performance.
    assert.equal(isConfirmed('failed_delivery'), true);
  });

  test('cancelled and pending orders are not confirmed', () => {
    assert.equal(isConfirmed('cancelled'), false);
    assert.equal(isConfirmed('pending'), false);
  });

  test('delivery rate counts failed attempts against the product', () => {
    // 60 delivered of 100 confirmed, where 20 of those failed to arrive.
    const rates = computeRates({
      total: 120,
      confirmed: 100,
      delivered: 60,
      cancelled: 20,
      returned: 5,
      failedDelivery: 20,
    });
    assert.equal(rates.deliveryRate, 0.6);
  });
});

describe('growth comparability', () => {
  test('refuses to compare when the product predates the previous window', () => {
    // 20-day-old product, 30-day window: the "previous 30 days" is mostly
    // time before the product existed, so any ratio is meaningless.
    const result = computeGrowth(200, 3, 20, CONFIG, 30);
    assert.equal(result.growth, null);
    assert.equal(result.trend, 'new');
  });

  test('compares normally once two full windows have elapsed', () => {
    const result = computeGrowth(150, 100, 90, CONFIG, 30);
    assert.ok(Math.abs((result.growth ?? 0) - 0.5) < 1e-9);
    assert.equal(result.trend, 'rapid_growth');
  });

  test('omitting the window keeps the previous behaviour', () => {
    const result = computeGrowth(150, 100, 20, CONFIG);
    assert.ok(result.growth !== null);
  });
});
