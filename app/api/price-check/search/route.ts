import { requireUser } from '../../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../../src/lib/api.ts';
import { buildSearchLinks } from '../../../../src/providers/price/retailers.ts';
import { normalizeQuery } from '../../../../src/providers/types.ts';

/**
 * Saudi retailer price search.
 *
 * Returns prepared deep links, never prices: no Saudi retailer offers a free
 * lawful feed, so this hands the marketer a correct results page instead of
 * inventing figures.
 */
export async function GET(request: Request) {
  try {
    await requireUser();
    const query = normalizeQuery(new URL(request.url).searchParams.get('q') ?? '');

    return jsonOk({
      query,
      links: buildSearchLinks(query),
      // Stated plainly so the client never has to decide what these are.
      status: 'LINK_ONLY',
      message:
        'لا توفّر المتاجر السعودية واجهة مجانية للأسعار. هذه روابط بحث مُجهّزة بكلماتك تفتح نتائج المتجر مباشرة.',
    });
  } catch (error) {
    return handleApiError(error);
  }
}
