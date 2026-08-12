/**
 * Product image discovery, backed by Openverse.
 *
 * Openverse (openverse.org, run by WordPress.org) indexes openly-licensed and
 * public-domain media from sources like Flickr, Wikimedia Commons and museum
 * collections. It offers a documented public REST API that needs no API key,
 * no account and no payment, and it is explicitly intended for programmatic
 * use — so unlike the ad sources, this provider retrieves *real structured
 * results* rather than falling back to a link.
 *
 * Licensing honesty: every result carries the licence the source published.
 * Openly licensed is not the same as free to use commercially, and most
 * licences still require attribution, so the UI states that usage rights must
 * be checked and never implies these images are cleared for ads.
 */

import {
  normalizeQuery,
  type CreativeProvider,
  type CreativeResult,
  type ProviderSearchResult,
  type ProviderStatus,
  type SearchFilters,
} from './types.ts';

/**
 * Overridable so a self-hosted Openverse instance can be used, and so the
 * retrieval path can be exercised end-to-end against a local stub without
 * touching the public API.
 */
const OPENVERSE_API =
  process.env.OPENVERSE_API_BASE ?? 'https://api.openverse.org/v1/images/';
const OPENVERSE_SITE = 'https://openverse.org/search/image';
const REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_LIMIT = 24;

/**
 * Openverse asks API consumers to identify themselves; anonymous traffic is
 * accepted but more tightly rate limited.
 */
const USER_AGENT = 'MakhazenAljomlaAdSpy/1.0 (product research; +https://makhazen.sa)';

interface OpenverseImage {
  id: string;
  title?: string;
  url?: string;
  thumbnail?: string;
  foreign_landing_url?: string;
  creator?: string;
  license?: string;
  license_version?: string;
  license_url?: string;
  provider?: string;
  source?: string;
  width?: number;
  height?: number;
  indexed_on?: string;
}

/** Renders "cc-by 4.0" as "CC-BY 4.0". */
function formatLicense(image: OpenverseImage): string | undefined {
  if (!image.license) return undefined;
  const name = image.license.toUpperCase();
  return image.license_version ? `${name} ${image.license_version}` : name;
}

function mapResult(image: OpenverseImage): CreativeResult {
  return {
    provider: 'product_images',
    externalId: image.id,
    // Prefer the landing page on the original source over the raw file: it is
    // where the licence and attribution actually live.
    sourceUrl: image.foreign_landing_url ?? image.url ?? OPENVERSE_SITE,
    title: image.title,
    advertiser: image.creator,
    thumbnailUrl: image.thumbnail ?? image.url,
    mediaType: 'image',
    width: image.width,
    height: image.height,
    publishedAt: image.indexed_on,
    license: formatLicense(image),
    licenseUrl: image.license_url,
    sourceName: image.source ?? image.provider,
    // Openverse indexes openly licensed media, but "open" still carries
    // conditions, so the UI surfaces the licence rather than a download button.
    downloadable: false,
  };
}

/** Fetch with a hard timeout so one slow source cannot stall the page. */
async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json', 'user-agent': USER_AGENT },
      // Results change rarely; let the platform cache briefly to stay well
      // inside Openverse's anonymous rate limits.
      next: { revalidate: 300 },
    } as RequestInit);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Status is probed against the live API rather than hardcoded, so the app
 * reports the truth for the environment it is actually running in: CONNECTED
 * where Openverse is reachable, INTEGRATION_REQUIRED where egress is blocked.
 * Cached briefly so a status check per request does not become its own load.
 */
let statusCache: { status: ProviderStatus; checkedAt: number } | null = null;
const STATUS_TTL_MS = 60_000;

async function probeStatus(): Promise<ProviderStatus> {
  if (statusCache && Date.now() - statusCache.checkedAt < STATUS_TTL_MS) {
    return statusCache.status;
  }

  let status: ProviderStatus = 'INTEGRATION_REQUIRED';
  try {
    const response = await fetchWithTimeout(`${OPENVERSE_API}?q=test&page_size=1`);
    if (response.ok) {
      status = 'CONNECTED';
    } else if (response.status === 429) {
      // Reachable but throttled: degraded, not unavailable.
      status = 'LIMITED';
    }
    // 401/403 and anything else fall through to INTEGRATION_REQUIRED: the
    // source is not usable from here until the environment is fixed.
  } catch {
    status = 'INTEGRATION_REQUIRED';
  }

  statusCache = { status, checkedAt: Date.now() };
  return status;
}

/** Exposed for tests and for forcing a re-probe after a network change. */
export function resetImageProviderStatusCache(): void {
  statusCache = null;
}

export const productImageProvider: CreativeProvider = {
  id: 'product_images',
  labelAr: 'صور المنتجات',
  labelEn: 'Product Images',

  buildSourceUrl(query: string): string {
    const url = new URL(OPENVERSE_SITE);
    url.searchParams.set('q', normalizeQuery(query));
    return url.toString();
  },

  async getStatus(): Promise<ProviderStatus> {
    return probeStatus();
  },

  async search(query: string, filters: SearchFilters): Promise<ProviderSearchResult> {
    const keyword = normalizeQuery(query);
    const sourceUrl = this.buildSourceUrl(keyword, filters);

    if (!keyword) {
      return {
        provider: 'product_images',
        status: await probeStatus(),
        results: [],
        sourceUrl,
        message: 'أدخل كلمة بحث لعرض الصور.',
      };
    }

    const limit = Math.min(50, Math.max(1, filters.limit ?? DEFAULT_LIMIT));
    const api = new URL(OPENVERSE_API);
    api.searchParams.set('q', keyword);
    api.searchParams.set('page_size', String(limit));

    try {
      const response = await fetchWithTimeout(api.toString());

      if (response.status === 429) {
        statusCache = { status: 'LIMITED', checkedAt: Date.now() };
        return {
          provider: 'product_images',
          status: 'LIMITED',
          results: [],
          sourceUrl,
          message: 'تم تجاوز حد الطلبات مؤقتاً. حاول مرة أخرى بعد قليل.',
          error: 'rate_limited',
        };
      }

      if (!response.ok) {
        // 401/403 means the request never reached the source on its own terms:
        // an egress policy or missing credential is blocking it. That is a
        // deployment problem to fix, not a degraded source, so it must not be
        // reported as LIMITED.
        const blocked = response.status === 401 || response.status === 403;
        const status = blocked ? 'INTEGRATION_REQUIRED' : 'LIMITED';
        statusCache = { status, checkedAt: Date.now() };

        return {
          provider: 'product_images',
          status,
          results: [],
          sourceUrl,
          message: blocked
            ? 'الوصول إلى مصدر الصور محجوب من هذا الخادم. يلزم السماح للنطاق في إعدادات الشبكة.'
            : 'تعذر جلب الصور من المصدر حالياً.',
          error: `http_${response.status}`,
        };
      }

      const body = (await response.json()) as { results?: OpenverseImage[] };
      const results = (body.results ?? []).filter((r) => r?.id).map(mapResult);

      statusCache = { status: 'CONNECTED', checkedAt: Date.now() };

      return {
        provider: 'product_images',
        status: 'CONNECTED',
        results,
        sourceUrl,
        message:
          results.length === 0 ? 'لا توجد صور مطابقة لهذه الكلمة.' : undefined,
      };
    } catch {
      // Network blocked or timed out. Report the environment as the cause
      // rather than pretending the source has no results.
      statusCache = { status: 'INTEGRATION_REQUIRED', checkedAt: Date.now() };
      return {
        provider: 'product_images',
        status: 'INTEGRATION_REQUIRED',
        results: [],
        sourceUrl,
        message:
          'لا يمكن الوصول إلى مصدر الصور من هذا الخادم. تحقق من إعدادات الشبكة الخارجية.',
        error: 'unreachable',
      };
    }
  },
};
