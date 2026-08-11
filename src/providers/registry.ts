/**
 * Provider registry and unified search.
 *
 * Providers are queried in parallel and failures are isolated: one provider
 * throwing or timing out must never take down the page, so every result is
 * settled independently and a rejection is converted into an honest
 * error state for that source alone.
 */

import { metaAdsProvider } from './meta-ads.ts';
import { tiktokAdsProvider, tiktokVideosProvider } from './tiktok.ts';
import { productImageProvider } from './product-images.ts';
import type {
  CreativeProvider,
  ProviderId,
  ProviderSearchResult,
  SearchFilters,
} from './types.ts';

export const PROVIDERS: Record<ProviderId, CreativeProvider> = {
  meta_ads: metaAdsProvider,
  tiktok_ads: tiktokAdsProvider,
  tiktok_videos: tiktokVideosProvider,
  product_images: productImageProvider,
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export function isProviderId(value: string): value is ProviderId {
  return PROVIDER_IDS.includes(value as ProviderId);
}

export interface UnifiedSearchResponse {
  query: string;
  filters: SearchFilters;
  sources: ProviderSearchResult[];
  /** Total real structured results across all providers. */
  totalResults: number;
}

/**
 * Runs one query across the requested providers.
 *
 * `Promise.allSettled` rather than `all`: a single failing provider must
 * degrade only its own tile.
 */
export async function searchAllProviders(
  query: string,
  filters: SearchFilters,
  providerIds: ProviderId[] = PROVIDER_IDS,
): Promise<UnifiedSearchResponse> {
  const settled = await Promise.allSettled(
    providerIds.map((id) => PROVIDERS[id].search(query, filters)),
  );

  const sources: ProviderSearchResult[] = settled.map((outcome, index) => {
    const id = providerIds[index];
    if (outcome.status === 'fulfilled') return outcome.value;

    const provider = PROVIDERS[id];
    // A provider that threw despite the contract still owes the user a usable
    // link and a truthful message.
    return {
      provider: id,
      status: 'INTEGRATION_REQUIRED',
      results: [],
      sourceUrl: safeSourceUrl(provider, query, filters),
      message: 'تعذر تشغيل هذا المصدر حالياً.',
      error: 'provider_failed',
    };
  });

  return {
    query,
    filters,
    sources,
    totalResults: sources.reduce((sum, s) => sum + s.results.length, 0),
  };
}

function safeSourceUrl(
  provider: CreativeProvider,
  query: string,
  filters: SearchFilters,
): string {
  try {
    return provider.buildSourceUrl(query, filters);
  } catch {
    return '';
  }
}

export interface ProviderStatusReport {
  provider: ProviderId;
  labelAr: string;
  labelEn: string;
  status: string;
}

export async function getProviderStatuses(): Promise<ProviderStatusReport[]> {
  const settled = await Promise.allSettled(
    PROVIDER_IDS.map(async (id) => ({
      provider: id,
      labelAr: PROVIDERS[id].labelAr,
      labelEn: PROVIDERS[id].labelEn,
      status: await PROVIDERS[id].getStatus(),
    })),
  );

  return settled.map((outcome, index) =>
    outcome.status === 'fulfilled'
      ? outcome.value
      : {
          provider: PROVIDER_IDS[index],
          labelAr: PROVIDERS[PROVIDER_IDS[index]].labelAr,
          labelEn: PROVIDERS[PROVIDER_IDS[index]].labelEn,
          status: 'INTEGRATION_REQUIRED',
        },
  );
}
