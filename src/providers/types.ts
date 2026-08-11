/**
 * Creative research provider contract.
 *
 * Rules every provider must obey:
 *
 *  - Never invent results. A provider that cannot retrieve real data returns
 *    zero results and a status explaining why — it never emits plausible-looking
 *    placeholder ads.
 *  - Only populate fields the source actually returned. An absent metric is
 *    `undefined`, never a guess and never a zero.
 *  - Never bypass access controls: no authenticated scraping, no private or
 *    reverse-engineered endpoints, no CAPTCHA or anti-bot circumvention. Where
 *    a source offers no legitimate free programmatic access, the provider
 *    degrades to LINK_ONLY and hands the user a correct deep link instead.
 */

export type ProviderId =
  | 'meta_ads'
  | 'tiktok_ads'
  | 'tiktok_videos'
  | 'product_images';

/**
 * What a provider can currently do.
 *
 * CONNECTED           Real structured results are being retrieved.
 * LIMITED             Retrieval works but is degraded (partial fields, rate
 *                     limited, or a narrower corpus than the source offers).
 * LINK_ONLY           No legitimate free programmatic access exists; the
 *                     provider produces a correct deep link to the official
 *                     search tool instead of results.
 * INTEGRATION_REQUIRED Retrieval is implemented but unavailable in this
 *                     deployment (blocked network, missing credential). Fix the
 *                     environment and it becomes CONNECTED.
 */
export type ProviderStatus =
  | 'CONNECTED'
  | 'LIMITED'
  | 'LINK_ONLY'
  | 'INTEGRATION_REQUIRED';

export type MediaType = 'image' | 'video' | 'text';

/** Public engagement figures, included only when the source returns them. */
export interface CreativeMetrics {
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
}

/**
 * One creative research result.
 *
 * Deliberately has no revenue, spend, ROAS or order fields — this tool shows
 * what a source publishes and nothing inferred on top of it.
 */
export interface CreativeResult {
  provider: ProviderId;
  externalId: string;
  /** Canonical URL on the original source. Always present. */
  sourceUrl: string;
  title?: string;
  advertiser?: string;
  caption?: string;
  thumbnailUrl?: string;
  mediaType: MediaType;
  width?: number;
  height?: number;
  publishedAt?: string;
  hashtags?: string[];
  metrics?: CreativeMetrics;
  /** Licence string as published by the source, when it publishes one. */
  license?: string;
  licenseUrl?: string;
  /** Attribution/source name, e.g. the upstream gallery for an image. */
  sourceName?: string;
  /**
   * True only when the source itself publishes a downloadable asset under
   * terms allowing it. Drives whether a Download action is offered at all.
   */
  downloadable?: boolean;
}

export interface SearchFilters {
  /** ISO-3166 alpha-2, uppercase. Defaults to SA. */
  country?: string;
  mediaType?: MediaType | 'all';
  /** Meta: restrict to a named advertiser/page. */
  advertiser?: string;
  /** Meta: active/inactive/all. */
  activeStatus?: 'active' | 'inactive' | 'all';
  /** TikTok Ads: Creative Center facets. */
  industry?: string;
  objective?: string;
  language?: string;
  period?: '7' | '30' | '90' | '180';
  /** TikTok videos: search a hashtag rather than free text. */
  hashtag?: string;
  limit?: number;
}

export interface ProviderSearchResult {
  provider: ProviderId;
  status: ProviderStatus;
  /** Real retrieved results. Empty for LINK_ONLY providers, by definition. */
  results: CreativeResult[];
  /** Deep link to the official search tool for this query. */
  sourceUrl: string;
  /** Human-readable, Arabic, shown when there are no structured results. */
  message?: string;
  /** Set when retrieval was attempted and failed, so the UI can offer retry. */
  error?: string;
}

export interface CreativeProvider {
  id: ProviderId;
  /** Arabic display label. */
  labelAr: string;
  labelEn: string;
  /**
   * Retrieves real results where possible. Must never throw: a provider
   * failure has to stay isolated so the rest of the page keeps working.
   */
  search(query: string, filters: SearchFilters): Promise<ProviderSearchResult>;
  /** Builds the official deep link for a query. Pure and synchronously testable. */
  buildSourceUrl(query: string, filters: SearchFilters): string;
  /** Reports current capability, probing the network where that is meaningful. */
  getStatus(): Promise<ProviderStatus>;
}

/** Markets this tool targets, Gulf-first. */
export const SUPPORTED_COUNTRIES: Array<{ code: string; ar: string }> = [
  { code: 'SA', ar: 'السعودية' },
  { code: 'AE', ar: 'الإمارات' },
  { code: 'EG', ar: 'مصر' },
  { code: 'KW', ar: 'الكويت' },
  { code: 'QA', ar: 'قطر' },
  { code: 'BH', ar: 'البحرين' },
  { code: 'OM', ar: 'عُمان' },
];

export const DEFAULT_COUNTRY = 'SA';

export function normalizeCountry(country: string | undefined): string {
  if (!country) return DEFAULT_COUNTRY;
  const upper = country.trim().toUpperCase();
  return SUPPORTED_COUNTRIES.some((c) => c.code === upper) ? upper : DEFAULT_COUNTRY;
}

/** Trims and bounds a user query before it reaches any provider or URL. */
export function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ').slice(0, 120);
}
