/**
 * TikTok providers: paid ads (Creative Center) and organic videos (search).
 *
 * Both are LINK_ONLY, for the same reason and by the same reasoning as Meta.
 *
 * TikTok Creative Center has no public API. Its web UI is served by internal
 * endpoints that require signed requests and are protected against automation;
 * using them would mean reverse-engineering a private API, which the brief
 * forbids outright.
 *
 * For organic video, TikTok's Research API is restricted to approved academic
 * institutions, and the Display API only returns videos belonging to a user who
 * has authorised your app — neither can serve competitor research. Scraping
 * tiktok.com search would again mean defeating bot protection.
 *
 * So both providers retrieve nothing and hand back correct deep links. Paid
 * ads and organic videos are kept as separate providers because they answer
 * different research questions and live at different URLs.
 */

import {
  normalizeQuery,
  normalizeCountry,
  type CreativeProvider,
  type ProviderSearchResult,
  type ProviderStatus,
  type SearchFilters,
} from './types.ts';

const CREATIVE_CENTER_BASE =
  'https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en';
const TIKTOK_SEARCH_BASE = 'https://www.tiktok.com/search';
const TIKTOK_TAG_BASE = 'https://www.tiktok.com/tag';

/** Creative Center expects a region list parameter, even for one region. */
function regionParam(country: string): string {
  return normalizeCountry(country);
}

export const tiktokAdsProvider: CreativeProvider = {
  id: 'tiktok_ads',
  labelAr: 'إعلانات TikTok',
  labelEn: 'TikTok Ads',

  buildSourceUrl(query: string, filters: SearchFilters): string {
    const url = new URL(CREATIVE_CENTER_BASE);
    const keyword = normalizeQuery(query);

    if (keyword) url.searchParams.set('keyword', keyword);
    url.searchParams.set('region', regionParam(filters.country ?? 'SA'));
    // Creative Center's period facet accepts a day count.
    url.searchParams.set('period', filters.period ?? '30');
    if (filters.industry) url.searchParams.set('industry', filters.industry);
    if (filters.objective) url.searchParams.set('objective', filters.objective);
    if (filters.language) url.searchParams.set('ad_language', filters.language);
    // Ordering by likes surfaces the creatives worth studying first.
    url.searchParams.set('order_by', 'ctr');

    return url.toString();
  },

  async getStatus(): Promise<ProviderStatus> {
    return 'LINK_ONLY';
  },

  async search(query: string, filters: SearchFilters): Promise<ProviderSearchResult> {
    return {
      provider: 'tiktok_ads',
      status: 'LINK_ONLY',
      results: [],
      sourceUrl: this.buildSourceUrl(query, filters),
      message:
        'مركز TikTok الإبداعي لا يوفر واجهة برمجية عامة. افتح المركز الرسمي لعرض الإعلانات الحقيقية بنفس معايير البحث.',
    };
  },
};

export const tiktokVideosProvider: CreativeProvider = {
  id: 'tiktok_videos',
  labelAr: 'فيديوهات TikTok',
  labelEn: 'TikTok Videos',

  buildSourceUrl(query: string, filters: SearchFilters): string {
    // A hashtag search has its own canonical URL shape; sending it through
    // the generic search page would lose the tag semantics.
    const hashtag = filters.hashtag?.trim().replace(/^#/, '');
    if (hashtag) {
      return `${TIKTOK_TAG_BASE}/${encodeURIComponent(hashtag)}`;
    }

    const url = new URL(`${TIKTOK_SEARCH_BASE}/video`);
    url.searchParams.set('q', normalizeQuery(query));
    return url.toString();
  },

  async getStatus(): Promise<ProviderStatus> {
    return 'LINK_ONLY';
  },

  async search(query: string, filters: SearchFilters): Promise<ProviderSearchResult> {
    return {
      provider: 'tiktok_videos',
      status: 'LINK_ONLY',
      results: [],
      sourceUrl: this.buildSourceUrl(query, filters),
      message:
        'بحث فيديوهات TikTok غير متاح عبر واجهة عامة مجانية. افتح البحث الرسمي لمشاهدة الفيديوهات الحقيقية.',
    };
  },
};

/** Deep link to a competitor's TikTok profile, used by the watchlist. */
export function buildTikTokProfileUrl(handle: string): string {
  const clean = handle.trim().replace(/^@/, '');
  return `https://www.tiktok.com/@${encodeURIComponent(clean)}`;
}
