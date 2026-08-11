/**
 * Meta (Facebook/Instagram) Ad Library provider.
 *
 * Status: LINK_ONLY, and this is a deliberate, permanent choice for Gulf
 * commercial ads rather than a gap to fill later.
 *
 * Meta publishes an official Ad Library API, but its coverage is limited to
 * political and social-issue advertising worldwide, plus full coverage only for
 * EU-targeted ads under the DSA. General commercial ads targeting Saudi Arabia
 * and the other Gulf markets are simply not exposed by that API, and it
 * additionally requires an approved app plus identity verification.
 *
 * The remaining options for structured commercial data would all mean scraping
 * the Ad Library web UI behind its bot protections — which the brief forbids
 * and which would breach Meta's terms. So this provider does the honest thing:
 * it retrieves nothing, reports LINK_ONLY, and builds a correct deep link into
 * the official Ad Library with the user's query, country and filters applied.
 */

import {
  normalizeCountry,
  normalizeQuery,
  type CreativeProvider,
  type ProviderSearchResult,
  type ProviderStatus,
  type SearchFilters,
} from './types.ts';

const AD_LIBRARY_BASE = 'https://www.facebook.com/ads/library/';

/** Maps our media filter onto the Ad Library's `media_type` parameter. */
function mediaTypeParam(mediaType: SearchFilters['mediaType']): string {
  switch (mediaType) {
    case 'image':
      return 'image';
    case 'video':
      return 'video';
    default:
      return 'all';
  }
}

export const metaAdsProvider: CreativeProvider = {
  id: 'meta_ads',
  labelAr: 'إعلانات Meta',
  labelEn: 'Meta Ads',

  buildSourceUrl(query: string, filters: SearchFilters): string {
    const country = normalizeCountry(filters.country);
    const url = new URL(AD_LIBRARY_BASE);

    // `ad_type=all` covers commercial ads; the political archive is a
    // different corpus and would silently exclude most product advertising.
    url.searchParams.set('active_status', filters.activeStatus ?? 'active');
    url.searchParams.set('ad_type', 'all');
    url.searchParams.set('country', country);
    url.searchParams.set('media_type', mediaTypeParam(filters.mediaType));

    const advertiser = filters.advertiser?.trim();
    if (advertiser) {
      // Searching by advertiser name is a different search type from keyword
      // search; using the keyword type here would match ad copy instead of
      // the page itself.
      url.searchParams.set('q', advertiser);
      url.searchParams.set('search_type', 'page');
    } else {
      url.searchParams.set('q', normalizeQuery(query));
      url.searchParams.set('search_type', 'keyword_unordered');
    }

    return url.toString();
  },

  async getStatus(): Promise<ProviderStatus> {
    // Not a network probe: even with perfect connectivity there is no free,
    // lawful structured feed for Gulf commercial ads, so the status is a
    // property of the source, not of this deployment.
    return 'LINK_ONLY';
  },

  async search(query: string, filters: SearchFilters): Promise<ProviderSearchResult> {
    return {
      provider: 'meta_ads',
      status: 'LINK_ONLY',
      results: [],
      sourceUrl: this.buildSourceUrl(query, filters),
      message:
        'مكتبة إعلانات Meta لا توفر واجهة مجانية للإعلانات التجارية في هذه الأسواق. افتح المكتبة الرسمية لعرض الإعلانات الحقيقية بنفس معايير البحث.',
    };
  },
};

/**
 * Deep link to a specific advertiser's ads, used by the competitor watchlist.
 * Accepts either a page id or a page name.
 */
export function buildMetaAdvertiserUrl(
  advertiser: string,
  country = 'SA',
): string {
  const url = new URL(AD_LIBRARY_BASE);
  url.searchParams.set('active_status', 'active');
  url.searchParams.set('ad_type', 'all');
  url.searchParams.set('country', normalizeCountry(country));
  url.searchParams.set('q', advertiser.trim());
  url.searchParams.set('search_type', 'page');
  url.searchParams.set('media_type', 'all');
  return url.toString();
}
