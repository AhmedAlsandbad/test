import { requireUser } from '../../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../../src/lib/api.ts';
import { sql } from '../../../../src/db/client.ts';
import { searchAllProviders, isProviderId } from '../../../../src/providers/registry.ts';
import {
  normalizeCountry,
  normalizeQuery,
  type ProviderId,
  type SearchFilters,
} from '../../../../src/providers/types.ts';

/**
 * Unified creative search.
 *
 * Providers run in parallel and are isolated from each other, so a blocked or
 * failing source degrades only its own tile. Nothing here fabricates results:
 * a source with no legitimate free feed returns an empty list plus a deep link.
 */
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);

    const query = normalizeQuery(url.searchParams.get('q') ?? '');

    const requested = (url.searchParams.get('providers') ?? '')
      .split(',')
      .map((p) => p.trim())
      .filter(isProviderId) as ProviderId[];

    const mediaTypeRaw = url.searchParams.get('mediaType');
    const activeRaw = url.searchParams.get('activeStatus');
    const periodRaw = url.searchParams.get('period');

    const filters: SearchFilters = {
      country: normalizeCountry(url.searchParams.get('country') ?? undefined),
      mediaType:
        mediaTypeRaw === 'image' || mediaTypeRaw === 'video' ? mediaTypeRaw : 'all',
      advertiser: (url.searchParams.get('advertiser') ?? '').trim().slice(0, 80) || undefined,
      activeStatus:
        activeRaw === 'all' || activeRaw === 'inactive' || activeRaw === 'active'
          ? activeRaw
          : 'active',
      industry: (url.searchParams.get('industry') ?? '').trim().slice(0, 40) || undefined,
      objective: (url.searchParams.get('objective') ?? '').trim().slice(0, 40) || undefined,
      language: (url.searchParams.get('language') ?? '').trim().slice(0, 10) || undefined,
      period:
        periodRaw === '7' || periodRaw === '30' || periodRaw === '90' || periodRaw === '180'
          ? periodRaw
          : '30',
      hashtag: (url.searchParams.get('hashtag') ?? '').trim().slice(0, 60) || undefined,
      limit: 24,
    };

    const response = await searchAllProviders(
      query,
      filters,
      requested.length > 0 ? requested : undefined,
    );

    // Record the search so it can be re-run from history. Repeating a query
    // refreshes its timestamp rather than piling up duplicates.
    if (query) {
      await sql`
        INSERT INTO creative_search_history (user_id, query, country)
        VALUES (${user.id}, ${query}, ${filters.country ?? null})
        ON CONFLICT (user_id, lower(query))
        DO UPDATE SET searched_at = NOW(), country = EXCLUDED.country`;
    }

    return jsonOk(response);
  } catch (error) {
    return handleApiError(error);
  }
}
