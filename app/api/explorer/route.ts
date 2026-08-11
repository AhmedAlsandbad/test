import { requireUser } from '../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../src/lib/api.ts';
import { parseFilters, queryExplorer } from '../../../src/lib/explorer-query.ts';

/**
 * Explorer search endpoint.
 *
 * Requires authentication: product intelligence is a member benefit, not
 * public data. Results are platform-level and anonymized — no marketer
 * identity is ever included in the payload.
 */
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const filters = parseFilters(url.searchParams);
    const result = await queryExplorer(filters, user.id);

    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
