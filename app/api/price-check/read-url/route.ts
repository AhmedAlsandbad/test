import { requireUser } from '../../../../src/lib/auth.ts';
import {
  handleApiError,
  jsonOk,
  parseJsonBody,
  ValidationError,
} from '../../../../src/lib/api.ts';
import { readPriceFromUrl } from '../../../../src/providers/price/structured-data.ts';
import { retailerForUrl } from '../../../../src/providers/price/retailers.ts';

/**
 * Reads the published price for one product URL the marketer pasted.
 *
 * One user-initiated request for one page, honouring robots.txt and reading
 * only the schema.org data the page publishes for machines. A refusal by the
 * retailer is reported, never worked around.
 */
export async function POST(request: Request) {
  try {
    await requireUser();
    const body = await parseJsonBody<{ url?: string }>(request);

    const url = (body.url ?? '').trim();
    if (!url) throw new ValidationError('الرابط مطلوب.');
    if (url.length > 2000) throw new ValidationError('الرابط طويل جداً.');

    const result = await readPriceFromUrl(url);

    return jsonOk({
      ...result,
      retailer: retailerForUrl(result.url)?.id ?? null,
      retailerNameAr: retailerForUrl(result.url)?.nameAr ?? null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
