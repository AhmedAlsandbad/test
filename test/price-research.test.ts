import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  RETAILERS,
  buildSearchLinks,
  getRetailer,
  retailerForUrl,
} from '../src/providers/price/retailers.ts';
import {
  extractJsonLdBlocks,
  extractOffer,
  parsePriceValue,
  parseTargetUrl,
} from '../src/providers/price/structured-data.ts';
import { comparePriceToOurs } from '../src/lib/price-research.ts';

describe('Saudi retailer search links', () => {
  test('every retailer builds an absolute https URL carrying the query', () => {
    for (const retailer of RETAILERS) {
      const url = new URL(retailer.buildSearchUrl('wireless earbuds'));
      assert.equal(url.protocol, 'https:', retailer.id);
      assert.ok(
        decodeURIComponent(url.href).includes('wireless earbuds'),
        `${retailer.id} lost the query`,
      );
      assert.ok(!/\s/.test(url.href), `${retailer.id} left a raw space in the URL`);
    }
  });

  test('links point at the expected Saudi storefronts', () => {
    const byId = Object.fromEntries(RETAILERS.map((r) => [r.id, r]));
    assert.equal(new URL(byId.amazon_sa.buildSearchUrl('x')).host, 'www.amazon.sa');
    assert.equal(new URL(byId.noon.buildSearchUrl('x')).host, 'www.noon.com');
    assert.equal(new URL(byId.jarir.buildSearchUrl('x')).host, 'www.jarir.com');
    assert.equal(new URL(byId.extra.buildSearchUrl('x')).host, 'www.extra.com');
  });

  test('Noon and Jarir use their Saudi Arabic storefronts', () => {
    const byId = Object.fromEntries(RETAILERS.map((r) => [r.id, r]));
    assert.ok(byId.noon.buildSearchUrl('x').includes('/saudi-ar/'));
    assert.ok(byId.jarir.buildSearchUrl('x').includes('/sa-ar/'));
  });

  test('Google Shopping is scoped to the Saudi market', () => {
    const url = new URL(getRetailer('google_shopping').buildSearchUrl('عطر'));
    assert.equal(url.searchParams.get('tbm'), 'shop');
    assert.equal(url.searchParams.get('gl'), 'sa');
    assert.equal(url.searchParams.get('q'), 'عطر');
  });

  test('an Arabic query survives encoding', () => {
    const url = new URL(getRetailer('amazon_sa').buildSearchUrl('سماعات لاسلكية'));
    assert.equal(url.searchParams.get('k'), 'سماعات لاسلكية');
  });

  test('an empty query produces no links rather than empty searches', () => {
    assert.deepEqual(buildSearchLinks('   '), []);
  });

  test('buildSearchLinks covers every retailer', () => {
    assert.equal(buildSearchLinks('earbuds').length, RETAILERS.length);
  });

  test('a product URL is attributed to its retailer', () => {
    assert.equal(retailerForUrl('https://www.noon.com/saudi-ar/p/N123/')?.id, 'noon');
    assert.equal(retailerForUrl('https://amazon.sa/dp/B0ABC')?.id, 'amazon_sa');
    assert.equal(retailerForUrl('https://unknown-shop.test/p/1'), undefined);
    assert.equal(retailerForUrl('not a url'), undefined);
  });
});

describe('target URL safety', () => {
  test('accepts a public https product URL', () => {
    assert.ok(parseTargetUrl('https://www.noon.com/saudi-ar/p/N123/'));
  });

  test('rejects non-http schemes', () => {
    for (const raw of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x']) {
      assert.equal(parseTargetUrl(raw), null, raw);
    }
  });

  test('refuses internal and loopback addresses', () => {
    // A user-supplied URL must never become a way to probe our own network.
    for (const raw of [
      'http://localhost:3000/api/explorer',
      'http://127.0.0.1/admin',
      'http://10.0.0.5/',
      'http://192.168.1.1/',
      'http://172.16.0.9/',
      'http://169.254.169.254/latest/meta-data/',
      'http://db.internal/',
    ]) {
      assert.equal(parseTargetUrl(raw), null, raw);
    }
  });

  test('rejects junk', () => {
    assert.equal(parseTargetUrl('nonsense'), null);
    assert.equal(parseTargetUrl(''), null);
  });
});

describe('price value parsing', () => {
  test('reads plain and formatted numbers', () => {
    assert.equal(parsePriceValue(129), 129);
    assert.equal(parsePriceValue('129.00'), 129);
    assert.equal(parsePriceValue('1,299.00'), 1299);
    assert.equal(parsePriceValue('SAR 249.50'), 249.5);
  });

  test('reads Arabic-Indic digits', () => {
    assert.equal(parsePriceValue('١٢٩'), 129);
  });

  test('rejects values that are not usable prices', () => {
    for (const raw of [0, -5, '0', 'free', '', null, undefined, {}]) {
      assert.equal(parsePriceValue(raw), undefined, String(raw));
    }
  });
});

describe('structured data extraction', () => {
  const wrap = (json) =>
    `<html><head><script type="application/ld+json">${JSON.stringify(json)}</script></head><body></body></html>`;

  test('reads a Product with a single Offer', () => {
    const html = wrap({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'سماعات بلوتوث',
      offers: {
        '@type': 'Offer',
        price: '199.00',
        priceCurrency: 'SAR',
        availability: 'https://schema.org/InStock',
      },
    });

    const offer = extractOffer(extractJsonLdBlocks(html));
    assert.equal(offer.price, 199);
    assert.equal(offer.currency, 'SAR');
    assert.equal(offer.title, 'سماعات بلوتوث');
    assert.equal(offer.availability, 'InStock');
  });

  test('reads an AggregateOffer range', () => {
    const html = wrap({
      '@type': 'Product',
      name: 'Air Fryer',
      offers: {
        '@type': 'AggregateOffer',
        lowPrice: '349',
        highPrice: '429',
        priceCurrency: 'SAR',
      },
    });

    const offer = extractOffer(extractJsonLdBlocks(html));
    assert.equal(offer.price, 349);
    assert.equal(offer.priceMax, 429);
  });

  test('reads a Product nested in an @graph', () => {
    const html = wrap({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Shop' },
        {
          '@type': 'Product',
          name: 'Yoga Mat',
          offers: { '@type': 'Offer', price: 89, priceCurrency: 'SAR' },
        },
      ],
    });

    const offer = extractOffer(extractJsonLdBlocks(html));
    assert.equal(offer.price, 89);
    assert.equal(offer.title, 'Yoga Mat');
  });

  test('reads the first of several offers', () => {
    const html = wrap({
      '@type': 'Product',
      name: 'Charger',
      offers: [
        { '@type': 'Offer', price: '59', priceCurrency: 'SAR' },
        { '@type': 'Offer', price: '69', priceCurrency: 'SAR' },
      ],
    });
    assert.equal(extractOffer(extractJsonLdBlocks(html)).price, 59);
  });

  test('skips a malformed block instead of failing the whole read', () => {
    const html =
      '<script type="application/ld+json">{ broken json </script>' +
      wrap({ '@type': 'Product', name: 'OK', offers: { '@type': 'Offer', price: 10 } });

    assert.equal(extractOffer(extractJsonLdBlocks(html)).price, 10);
  });

  test('returns null when the page publishes no price', () => {
    // The critical case: no price must never become a guessed price.
    const noOffer = wrap({ '@type': 'Product', name: 'Mystery item' });
    assert.equal(extractOffer(extractJsonLdBlocks(noOffer)), null);

    const notAProduct = wrap({ '@type': 'Article', headline: 'Review' });
    assert.equal(extractOffer(extractJsonLdBlocks(notAProduct)), null);

    assert.equal(extractOffer(extractJsonLdBlocks('<html></html>')), null);
  });

  test('does not scrape a price out of visible HTML', () => {
    // A page showing "199 ر.س" in markup but publishing no structured data
    // yields nothing. Reading the rendered page is out of scope by design.
    const html = '<html><body><span class="price">199 ر.س</span></body></html>';
    assert.equal(extractOffer(extractJsonLdBlocks(html)), null);
  });
});

describe('comparing a market price to ours', () => {
  test('reports how our recommended price sits against the market', () => {
    const result = comparePriceToOurs({
      basePrice: 79,
      recommendedSellingPrice: 139,
      observedPrices: [199, 179, 210],
    });

    assert.equal(result.marketMin, 179);
    assert.equal(result.marketMax, 210);
    assert.equal(result.marketMedian, 199);
    assert.equal(result.sampleSize, 3);
    // We are cheaper than the cheapest competitor observed.
    assert.equal(result.position, 'below_market');
  });

  test('flags when our price sits above the market', () => {
    const result = comparePriceToOurs({
      basePrice: 79,
      recommendedSellingPrice: 260,
      observedPrices: [199, 210],
    });
    assert.equal(result.position, 'above_market');
  });

  test('reports a price inside the observed range', () => {
    const result = comparePriceToOurs({
      basePrice: 79,
      recommendedSellingPrice: 195,
      observedPrices: [179, 210],
    });
    assert.equal(result.position, 'within_market');
  });

  test('refuses to compare with no observations', () => {
    const result = comparePriceToOurs({
      basePrice: 79,
      recommendedSellingPrice: 139,
      observedPrices: [],
    });
    assert.equal(result.position, 'no_data');
    assert.equal(result.marketMedian, null);
    assert.equal(result.headroom, null);
  });

  test('headroom is the gap between our price and the cheapest competitor', () => {
    const result = comparePriceToOurs({
      basePrice: 79,
      recommendedSellingPrice: 139,
      observedPrices: [199],
    });
    assert.equal(result.headroom, 60);
  });

  test('ignores unusable observations rather than skewing the median', () => {
    const result = comparePriceToOurs({
      basePrice: 79,
      recommendedSellingPrice: 139,
      observedPrices: [199, 0, -5, Number.NaN, 201],
    });
    assert.equal(result.sampleSize, 2);
    assert.equal(result.marketMedian, 200);
  });
});
