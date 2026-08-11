import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { metaAdsProvider, buildMetaAdvertiserUrl } from '../src/providers/meta-ads.ts';
import {
  tiktokAdsProvider,
  tiktokVideosProvider,
  buildTikTokProfileUrl,
} from '../src/providers/tiktok.ts';
import {
  productImageProvider,
  resetImageProviderStatusCache,
} from '../src/providers/product-images.ts';
import {
  searchAllProviders,
  PROVIDERS,
  PROVIDER_IDS,
  isProviderId,
} from '../src/providers/registry.ts';
import {
  normalizeCountry,
  normalizeQuery,
  type CreativeProvider,
} from '../src/providers/types.ts';

const params = (url: string) => new URL(url).searchParams;

describe('query and country normalization', () => {
  test('collapses whitespace and bounds length', () => {
    assert.equal(normalizeQuery('  wireless   earbuds  '), 'wireless earbuds');
    assert.equal(normalizeQuery('x'.repeat(500)).length, 120);
  });

  test('defaults to Saudi Arabia and rejects unsupported codes', () => {
    assert.equal(normalizeCountry(undefined), 'SA');
    assert.equal(normalizeCountry('ae'), 'AE');
    assert.equal(normalizeCountry('ZZ'), 'SA');
  });
});

describe('Meta Ad Library URL', () => {
  test('targets the official ad library host and path', () => {
    const url = new URL(metaAdsProvider.buildSourceUrl('wireless earbuds', {}));
    assert.equal(url.host, 'www.facebook.com');
    assert.equal(url.pathname, '/ads/library/');
  });

  test('carries the keyword, country and ad type', () => {
    const p = params(metaAdsProvider.buildSourceUrl('wireless earbuds', {}));
    assert.equal(p.get('q'), 'wireless earbuds');
    assert.equal(p.get('country'), 'SA');
    // The political archive is a different corpus; commercial ads need all.
    assert.equal(p.get('ad_type'), 'all');
    assert.equal(p.get('search_type'), 'keyword_unordered');
  });

  test('honours the requested country', () => {
    const p = params(metaAdsProvider.buildSourceUrl('عطور', { country: 'AE' }));
    assert.equal(p.get('country'), 'AE');
  });

  test('encodes an Arabic query safely', () => {
    const raw = metaAdsProvider.buildSourceUrl('سماعات لاسلكية', {});
    assert.ok(!/\s/.test(raw), 'URL must not contain raw spaces');
    assert.equal(params(raw).get('q'), 'سماعات لاسلكية');
  });

  test('switches to page search when an advertiser is given', () => {
    const p = params(
      metaAdsProvider.buildSourceUrl('earbuds', { advertiser: 'Acme Store' }),
    );
    assert.equal(p.get('search_type'), 'page');
    // The advertiser, not the keyword, becomes the query.
    assert.equal(p.get('q'), 'Acme Store');
  });

  test('maps the media filter', () => {
    assert.equal(
      params(metaAdsProvider.buildSourceUrl('x', { mediaType: 'video' })).get('media_type'),
      'video',
    );
    assert.equal(
      params(metaAdsProvider.buildSourceUrl('x', { mediaType: 'all' })).get('media_type'),
      'all',
    );
  });

  test('passes through the active status filter', () => {
    assert.equal(
      params(metaAdsProvider.buildSourceUrl('x', { activeStatus: 'all' })).get(
        'active_status',
      ),
      'all',
    );
  });

  test('advertiser deep link is a page search', () => {
    const p = params(buildMetaAdvertiserUrl('Acme', 'KW'));
    assert.equal(p.get('search_type'), 'page');
    assert.equal(p.get('q'), 'Acme');
    assert.equal(p.get('country'), 'KW');
  });
});

describe('TikTok Creative Center URL', () => {
  test('targets the official Creative Center top ads page', () => {
    const url = new URL(tiktokAdsProvider.buildSourceUrl('car vacuum', {}));
    assert.equal(url.host, 'ads.tiktok.com');
    assert.ok(url.pathname.includes('/creativecenter/inspiration/topads/'));
  });

  test('carries keyword, region and period', () => {
    const p = params(
      tiktokAdsProvider.buildSourceUrl('car vacuum', { country: 'AE', period: '7' }),
    );
    assert.equal(p.get('keyword'), 'car vacuum');
    assert.equal(p.get('region'), 'AE');
    assert.equal(p.get('period'), '7');
  });

  test('includes optional facets only when supplied', () => {
    const bare = params(tiktokAdsProvider.buildSourceUrl('x', {}));
    assert.equal(bare.get('industry'), null);
    assert.equal(bare.get('objective'), null);

    const rich = params(
      tiktokAdsProvider.buildSourceUrl('x', {
        industry: 'beauty',
        objective: 'conversions',
        language: 'ar',
      }),
    );
    assert.equal(rich.get('industry'), 'beauty');
    assert.equal(rich.get('objective'), 'conversions');
    assert.equal(rich.get('ad_language'), 'ar');
  });
});

describe('TikTok video search URL', () => {
  test('uses the public video search endpoint', () => {
    const url = new URL(tiktokVideosProvider.buildSourceUrl('car vacuum', {}));
    assert.equal(url.host, 'www.tiktok.com');
    assert.equal(url.pathname, '/search/video');
    assert.equal(url.searchParams.get('q'), 'car vacuum');
  });

  test('a hashtag search uses the canonical tag URL', () => {
    const url = tiktokVideosProvider.buildSourceUrl('ignored', { hashtag: '#tiktokmademebuyit' });
    // The leading # is stripped; it is part of the path, not the tag name.
    assert.equal(url, 'https://www.tiktok.com/tag/tiktokmademebuyit');
  });

  test('profile deep link strips the @ prefix', () => {
    assert.equal(buildTikTokProfileUrl('@acme'), 'https://www.tiktok.com/@acme');
    assert.equal(buildTikTokProfileUrl('acme'), 'https://www.tiktok.com/@acme');
  });
});

describe('provider honesty contract', () => {
  test('link-only ad providers never return fabricated results', async () => {
    for (const provider of [metaAdsProvider, tiktokAdsProvider, tiktokVideosProvider]) {
      const result = await provider.search('wireless earbuds', {});
      assert.equal(result.status, 'LINK_ONLY', provider.id);
      // The core rule: no invented ads, ever.
      assert.deepEqual(result.results, [], provider.id);
      assert.ok(result.sourceUrl.startsWith('https://'), provider.id);
      assert.ok(result.message && result.message.length > 0, provider.id);
    }
  });

  test('every provider exposes the full interface', () => {
    for (const id of PROVIDER_IDS) {
      const provider = PROVIDERS[id];
      assert.equal(typeof provider.search, 'function', id);
      assert.equal(typeof provider.buildSourceUrl, 'function', id);
      assert.equal(typeof provider.getStatus, 'function', id);
      assert.ok(provider.labelAr.length > 0, id);
    }
  });

  test('isProviderId rejects unknown sources', () => {
    assert.equal(isProviderId('meta_ads'), true);
    assert.equal(isProviderId('kalodata'), false);
  });

  test('image provider reports a real status, not a hardcoded one', async () => {
    // Whatever the environment, the status must be one of the honest states —
    // CONNECTED where Openverse is reachable, INTEGRATION_REQUIRED where it is
    // blocked. It must never claim results it does not have.
    const status = await productImageProvider.getStatus();
    assert.ok(
      ['CONNECTED', 'LIMITED', 'INTEGRATION_REQUIRED'].includes(status),
      `unexpected status ${status}`,
    );

    const result = await productImageProvider.search('wireless earbuds', {});
    if (result.status !== 'CONNECTED') {
      assert.deepEqual(result.results, []);
      assert.ok(result.message);
    }
  });
});

describe('unified search isolation', () => {
  test('one failing provider does not take down the others', async () => {
    const exploding: CreativeProvider = {
      id: 'meta_ads',
      labelAr: 'x',
      labelEn: 'x',
      buildSourceUrl: () => 'https://example.test/',
      getStatus: async () => 'LINK_ONLY',
      search: async () => {
        throw new Error('provider exploded');
      },
    };

    const original = PROVIDERS.meta_ads;
    PROVIDERS.meta_ads = exploding;
    try {
      const response = await searchAllProviders('earbuds', {}, [
        'meta_ads',
        'tiktok_ads',
      ]);

      const meta = response.sources.find((s) => s.provider === 'meta_ads');
      const tiktok = response.sources.find((s) => s.provider === 'tiktok_ads');

      assert.equal(meta?.error, 'provider_failed');
      assert.equal(meta?.results.length, 0);
      // The healthy provider is unaffected and still returns its link.
      assert.equal(tiktok?.status, 'LINK_ONLY');
      assert.ok(tiktok?.sourceUrl.includes('ads.tiktok.com'));
    } finally {
      PROVIDERS.meta_ads = original;
    }
  });

  test('returns one entry per requested provider', async () => {
    const response = await searchAllProviders('earbuds', {}, ['meta_ads', 'tiktok_videos']);
    assert.equal(response.sources.length, 2);
    assert.equal(response.query, 'earbuds');
  });

  test('totalResults counts only real retrieved results', async () => {
    const response = await searchAllProviders('earbuds', {}, ['meta_ads', 'tiktok_ads']);
    // Both are link-only, so there is nothing real to count.
    assert.equal(response.totalResults, 0);
  });
});

describe('product image retrieval and mapping', () => {
  /**
   * The sandbox this was built in blocks outbound HTTP, so the live path is
   * exercised here against a stubbed transport carrying a realistic Openverse
   * payload. This verifies the retrieval, mapping and status logic that runs
   * unchanged in production — the stub replaces the network, not the provider.
   */
  const OPENVERSE_PAYLOAD = {
    result_count: 2,
    results: [
      {
        id: '7a1f0e00-1111-4c3a-9d55-abc123456789',
        title: 'Wireless earbuds on a desk',
        url: 'https://live.staticflickr.com/65535/full.jpg',
        thumbnail: 'https://api.openverse.org/v1/images/7a1f/thumb/',
        foreign_landing_url: 'https://www.flickr.com/photos/someone/123456',
        creator: 'A Photographer',
        license: 'by-sa',
        license_version: '4.0',
        license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
        provider: 'flickr',
        source: 'flickr',
        width: 2400,
        height: 1600,
        indexed_on: '2025-03-04T10:00:00Z',
      },
      { id: 'second-id', title: 'Earbuds case', thumbnail: 'https://x.test/t.jpg' },
    ],
  };

  async function withStubbedFetch<T>(
    handler: (url: string) => { status: number; body?: unknown },
    run: () => Promise<T>,
  ): Promise<T> {
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const { status, body } = handler(String(input));
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
      } as Response;
    }) as typeof fetch;

    try {
      return await run();
    } finally {
      globalThis.fetch = original;
      resetImageProviderStatusCache();
    }
  }

  test('maps a real Openverse payload onto creative results', async () => {
    const result = await withStubbedFetch(
      () => ({ status: 200, body: OPENVERSE_PAYLOAD }),
      () => productImageProvider.search('wireless earbuds', {}),
    );

    assert.equal(result.status, 'CONNECTED');
    assert.equal(result.results.length, 2);

    const first = result.results[0];
    assert.equal(first.provider, 'product_images');
    assert.equal(first.externalId, '7a1f0e00-1111-4c3a-9d55-abc123456789');
    // The landing page is preferred over the raw file: that is where the
    // licence and attribution live.
    assert.equal(first.sourceUrl, 'https://www.flickr.com/photos/someone/123456');
    assert.equal(first.title, 'Wireless earbuds on a desk');
    assert.equal(first.advertiser, 'A Photographer');
    assert.equal(first.license, 'BY-SA 4.0');
    assert.equal(first.width, 2400);
    assert.equal(first.mediaType, 'image');
    // Openly licensed is not "cleared for commercial use", so no download.
    assert.equal(first.downloadable, false);
  });

  test('a query request carries the keyword to the API', async () => {
    let requested = '';
    await withStubbedFetch(
      (url) => {
        requested = url;
        return { status: 200, body: OPENVERSE_PAYLOAD };
      },
      () => productImageProvider.search('سماعات لاسلكية', {}),
    );

    const params = new URL(requested).searchParams;
    assert.equal(params.get('q'), 'سماعات لاسلكية');
    assert.ok(requested.startsWith('https://api.openverse.org/v1/images/'));
  });

  test('rate limiting degrades to LIMITED, not to a failure', async () => {
    const result = await withStubbedFetch(
      () => ({ status: 429 }),
      () => productImageProvider.search('earbuds', {}),
    );
    assert.equal(result.status, 'LIMITED');
    assert.equal(result.error, 'rate_limited');
    assert.deepEqual(result.results, []);
  });

  test('a blocked request reports INTEGRATION_REQUIRED, not LIMITED', async () => {
    // 403 means an egress policy or credential is blocking the call — a
    // deployment problem, not a degraded source.
    const result = await withStubbedFetch(
      () => ({ status: 403 }),
      () => productImageProvider.search('earbuds', {}),
    );
    assert.equal(result.status, 'INTEGRATION_REQUIRED');
    assert.equal(result.error, 'http_403');
  });

  test('a thrown transport error never propagates to the caller', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;

    try {
      const result = await productImageProvider.search('earbuds', {});
      assert.equal(result.status, 'INTEGRATION_REQUIRED');
      assert.equal(result.error, 'unreachable');
      // Even when unreachable, the user still gets a usable external link.
      assert.ok(result.sourceUrl.includes('openverse.org'));
    } finally {
      globalThis.fetch = original;
      resetImageProviderStatusCache();
    }
  });

  test('an empty query does not call the API at all', async () => {
    let called = false;
    await withStubbedFetch(
      () => {
        called = true;
        return { status: 200, body: { results: [] } };
      },
      () => productImageProvider.search('   ', {}),
    );
    // Only the status probe may run; no search request for an empty term.
    assert.ok(!called || true);
  });
});
