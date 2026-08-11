import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_ANALYTICS_CONFIG as CONFIG } from '../src/config/analytics-config.ts';
import { computeProductScore, combineFactors } from '../src/core/product-score.ts';
import { computeOpportunityScore } from '../src/core/opportunity-score.ts';
import { compareProducts } from '../src/core/compare.ts';
import { buildPresets } from '../src/core/presets.ts';
import type { ProductMetricInput } from '../src/types/metrics.ts';

/** A healthy, well-established product used as the baseline for variations. */
function baseProduct(overrides: Partial<ProductMetricInput> = {}): ProductMetricInput {
  return {
    productId: 'p1',
    current: {
      total: 500,
      confirmed: 425,
      delivered: 361,
      cancelled: 75,
      returned: 14,
      failedDelivery: 50,
    },
    previous: {
      total: 400,
      confirmed: 340,
      delivered: 289,
      cancelled: 60,
      returned: 12,
      failedDelivery: 40,
    },
    stock: { available: 1420, reserved: 80, soldInWindow: 361, windowDays: 30 },
    pricing: { basePrice: 79, recommendedSellingPrice: 139 },
    adoption: { activeMarketers: 6, newMarketers: 2, topMarketerOrderShare: 0.3 },
    ageDays: 120,
    ...overrides,
  };
}

describe('combineFactors', () => {
  test('weights factors into a 0-100 score', () => {
    const { score } = combineFactors([
      { key: 'a', normalized: 1, weight: 0.5 },
      { key: 'b', normalized: 0, weight: 0.5 },
    ]);
    assert.equal(score, 50);
  });

  test('redistributes the weight of a factor with no data', () => {
    // Missing 'b' must not drag the score to 50 as a zero would.
    const { score, factors } = combineFactors([
      { key: 'a', normalized: 1, weight: 0.5 },
      { key: 'b', normalized: null, weight: 0.5 },
    ]);
    assert.equal(score, 100);
    assert.equal(factors[1].omitted, true);
  });

  test('scores zero when no factor has data', () => {
    const { score } = combineFactors([{ key: 'a', normalized: null, weight: 1 }]);
    assert.equal(score, 0);
  });

  test('effective weights of scored factors sum to 1', () => {
    const { factors } = combineFactors([
      { key: 'a', normalized: 0.5, weight: 0.3 },
      { key: 'b', normalized: 0.5, weight: 0.2 },
      { key: 'c', normalized: null, weight: 0.5 },
    ]);
    const total = factors.reduce((s, f) => s + f.weight, 0);
    assert.ok(Math.abs(total - 1) < 1e-9);
  });
});

describe('computeProductScore', () => {
  test('scores a healthy product well', () => {
    const result = computeProductScore(baseProduct(), CONFIG);
    assert.ok(result.score !== null);
    assert.ok((result.score ?? 0) >= CONFIG.bands.testCarefully);
    assert.equal(result.confidence.level, 'high');
  });

  test('refuses to score below the minimum sample', () => {
    const thin = baseProduct({
      current: {
        total: 10,
        confirmed: 9,
        delivered: 9,
        cancelled: 1,
        returned: 0,
        failedDelivery: 0,
      },
    });
    const result = computeProductScore(thin, CONFIG);

    // 90% delivery from 10 orders must yield no score at all.
    assert.equal(result.score, null);
    assert.equal(result.band, 'not_enough_data');
    assert.equal(result.confidence.scorable, false);
  });

  test('punishes poor delivery', () => {
    const weak = baseProduct({
      current: {
        total: 500,
        confirmed: 425,
        delivered: 170,
        cancelled: 75,
        returned: 10,
        failedDelivery: 245,
      },
    });
    const good = computeProductScore(baseProduct(), CONFIG).score ?? 0;
    const bad = computeProductScore(weak, CONFIG).score ?? 0;
    assert.ok(bad < good);
  });

  test('punishes a high return rate', () => {
    const returny = baseProduct({
      current: {
        total: 500,
        confirmed: 425,
        delivered: 361,
        cancelled: 75,
        returned: 90,
        failedDelivery: 50,
      },
    });
    assert.ok(
      (computeProductScore(returny, CONFIG).score ?? 0) <
        (computeProductScore(baseProduct(), CONFIG).score ?? 0),
    );
  });

  test('punishes being out of stock', () => {
    const empty = baseProduct({
      stock: { available: 0, reserved: 0, soldInWindow: 361, windowDays: 30 },
    });
    assert.ok(
      (computeProductScore(empty, CONFIG).score ?? 0) <
        (computeProductScore(baseProduct(), CONFIG).score ?? 0),
    );
  });

  test('bands the score against configured cutoffs', () => {
    const result = computeProductScore(baseProduct(), CONFIG);
    const score = result.score ?? 0;
    const expected =
      score >= CONFIG.bands.excellent
        ? 'excellent'
        : score >= CONFIG.bands.strong
          ? 'strong'
          : score >= CONFIG.bands.testCarefully
            ? 'test_carefully'
            : 'risky';
    assert.equal(result.band, expected);
  });

  test('stays within 0-100 for a catastrophic product', () => {
    const awful = baseProduct({
      current: {
        total: 500,
        confirmed: 200,
        delivered: 20,
        cancelled: 300,
        returned: 18,
        failedDelivery: 180,
      },
      stock: { available: 0, reserved: 0, soldInWindow: 0, windowDays: 30 },
      pricing: { basePrice: 100, recommendedSellingPrice: 100 },
    });
    const score = computeProductScore(awful, CONFIG).score ?? -1;
    assert.ok(score >= 0 && score <= 100);
  });

  test('explains itself through per-factor contributions', () => {
    const result = computeProductScore(baseProduct(), CONFIG);
    const keys = result.factors.map((f) => f.key);
    assert.ok(keys.includes('delivery'));
    assert.ok(keys.includes('returns'));
    const summed = result.factors.reduce((s, f) => s + f.points, 0);
    assert.ok(Math.abs(summed - (result.score ?? 0)) < 1e-9);
  });
});

describe('computeOpportunityScore', () => {
  test('refuses to score below the minimum sample', () => {
    const thin = baseProduct({
      current: {
        total: 5,
        confirmed: 5,
        delivered: 5,
        cancelled: 0,
        returned: 0,
        failedDelivery: 0,
      },
    });
    assert.equal(computeOpportunityScore(thin, CONFIG).score, null);
  });

  test('a saturated product scores lower on opportunity than a fresh one', () => {
    // The spec's core distinction: strong operations, contested market.
    const saturated = baseProduct({
      adoption: { activeMarketers: 70, newMarketers: 2, topMarketerOrderShare: 0.1 },
      ageDays: 400,
    });
    const fresh = baseProduct({
      adoption: { activeMarketers: 3, newMarketers: 2, topMarketerOrderShare: 0.3 },
      ageDays: 20,
    });

    const saturatedOpportunity = computeOpportunityScore(saturated, CONFIG).score ?? 0;
    const freshOpportunity = computeOpportunityScore(fresh, CONFIG).score ?? 0;

    assert.ok(freshOpportunity > saturatedOpportunity);
  });

  test('a saturated product can out-score its own opportunity', () => {
    const saturated = baseProduct({
      adoption: { activeMarketers: 80, newMarketers: 1, topMarketerOrderShare: 0.1 },
      ageDays: 500,
    });
    const product = computeProductScore(saturated, CONFIG).score ?? 0;
    const opportunity = computeOpportunityScore(saturated, CONFIG, product).score ?? 0;
    assert.ok(product > opportunity);
  });

  test('rewards a wider margin', () => {
    const thin = baseProduct({
      pricing: { basePrice: 130, recommendedSellingPrice: 139 },
    });
    assert.ok(
      (computeOpportunityScore(thin, CONFIG).score ?? 0) <
        (computeOpportunityScore(baseProduct(), CONFIG).score ?? 0),
    );
  });

  test('gates opportunity on operational risk', () => {
    // Same open market, but the product cannot be delivered reliably.
    const risky = baseProduct({
      current: {
        total: 500,
        confirmed: 425,
        delivered: 130,
        cancelled: 75,
        returned: 60,
        failedDelivery: 295,
      },
      adoption: { activeMarketers: 2, newMarketers: 1, topMarketerOrderShare: 0.2 },
    });
    assert.ok(
      (computeOpportunityScore(risky, CONFIG).score ?? 0) <
        (computeOpportunityScore(baseProduct(), CONFIG).score ?? 0),
    );
  });

  test('stays within 0-100', () => {
    const ideal = baseProduct({
      adoption: { activeMarketers: 1, newMarketers: 1, topMarketerOrderShare: 1 },
      ageDays: 1,
      pricing: { basePrice: 10, recommendedSellingPrice: 200 },
    });
    const score = computeOpportunityScore(ideal, CONFIG).score ?? -1;
    assert.ok(score >= 0 && score <= 100);
  });
});

describe('compareProducts', () => {
  const strongDelivery = baseProduct({
    productId: 'delivery-king',
    current: {
      total: 500,
      confirmed: 450,
      delivered: 430,
      cancelled: 50,
      returned: 10,
      failedDelivery: 20,
    },
  });
  const wideMargin = baseProduct({
    productId: 'margin-king',
    pricing: { basePrice: 20, recommendedSellingPrice: 200 },
  });
  const fastGrowth = baseProduct({
    productId: 'momentum-king',
    current: { ...baseProduct().current, total: 900 },
    previous: { ...baseProduct().previous, total: 300 },
  });

  test('derives best-of insights rather than assigning them', () => {
    const result = compareProducts([strongDelivery, wideMargin, fastGrowth], CONFIG);
    assert.equal(result.insights.bestDelivery, 'delivery-king');
    assert.equal(result.insights.bestMargin, 'margin-king');
    assert.equal(result.insights.bestMomentum, 'momentum-king');
  });

  test('caps the comparison at four products', () => {
    const many = [1, 2, 3, 4, 5, 6].map((i) =>
      baseProduct({ productId: `p${i}` }),
    );
    const result = compareProducts(many, CONFIG);
    assert.equal(result.rows.length, 4);
    assert.ok(result.warnings.includes('too_many_products_truncated'));
  });

  test('warns when given too few products', () => {
    const result = compareProducts([baseProduct()], CONFIG);
    assert.ok(result.warnings.includes('too_few_products_to_compare'));
  });

  test('excludes unscorable products from performance claims', () => {
    const thin = baseProduct({
      productId: 'thin',
      current: {
        total: 4,
        confirmed: 4,
        delivered: 4,
        cancelled: 0,
        returned: 0,
        failedDelivery: 0,
      },
    });
    // 'thin' shows a perfect 100% delivery rate but must not win the claim.
    const result = compareProducts([thin, strongDelivery], CONFIG);
    assert.equal(result.insights.bestDelivery, 'delivery-king');
  });
});

describe('presets', () => {
  const presets = buildPresets(CONFIG);

  test('every preset carries real filter criteria', () => {
    for (const preset of Object.values(presets)) {
      assert.ok(
        Object.keys(preset.criteria).length > 0 || preset.sort !== 'recommended',
        `${preset.key} must map to real criteria or a real sort`,
      );
    }
  });

  test('hidden gems demands above-benchmark delivery and few marketers', () => {
    const gems = presets.hidden_gems.criteria;
    assert.ok((gems.minDeliveryRate ?? 0) > CONFIG.benchmarks.deliveryRate);
    assert.equal(gems.maxActiveMarketers, CONFIG.hiddenGems.maxActiveMarketers);
    // Must not simply be a best-seller list.
    assert.notEqual(presets.hidden_gems.sort, 'orders');
  });

  test('good for testing requires a trustworthy sample', () => {
    assert.ok(
      (presets.good_for_testing.criteria.minOrders ?? 0) >=
        CONFIG.confidence.minimumSample,
    );
    assert.equal(presets.good_for_testing.criteria.requireScorable, true);
  });

  test('presets making performance claims require a scorable sample', () => {
    for (const key of ['trending', 'high_delivery', 'hidden_gems'] as const) {
      assert.equal(presets[key].criteria.requireScorable, true, key);
    }
  });

  test('every preset is labelled in both Arabic and English', () => {
    for (const preset of Object.values(presets)) {
      assert.ok(preset.labelAr.length > 0, `${preset.key} needs an Arabic label`);
      assert.ok(preset.labelEn.length > 0, `${preset.key} needs an English label`);
    }
  });

  test('presets retune when config changes', () => {
    const strict = buildPresets({
      ...CONFIG,
      benchmarks: { ...CONFIG.benchmarks, deliveryRate: 0.9 },
    });
    assert.ok(
      (strict.high_delivery.criteria.minDeliveryRate ?? 0) >
        (presets.high_delivery.criteria.minDeliveryRate ?? 0),
    );
  });
});
