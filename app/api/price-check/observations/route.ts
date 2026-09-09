import { requireUser } from '../../../../src/lib/auth.ts';
import {
  handleApiError,
  jsonOk,
  parseJsonBody,
  ValidationError,
} from '../../../../src/lib/api.ts';
import {
  deleteObservation,
  getProductPriceSummary,
  listObservations,
  recordObservation,
} from '../../../../src/lib/price-research.ts';
import { parseTargetUrl } from '../../../../src/providers/price/structured-data.ts';
import { RETAILER_IDS } from '../../../../src/providers/price/retailers.ts';

/**
 * Recorded competitor prices.
 *
 * Rows are always scoped to the session user; the marketer id is taken from the
 * session and never from the request body.
 */

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const params = new URL(request.url).searchParams;

    const rawProductId = params.get('productId');
    if (rawProductId) {
      const productId = Number(rawProductId);
      if (!Number.isInteger(productId) || productId <= 0) {
        throw new ValidationError('معرّف المنتج غير صالح.');
      }

      const summary = await getProductPriceSummary(user.id, productId);
      if (!summary) throw new ValidationError('المنتج غير موجود.');
      return jsonOk(summary);
    }

    return jsonOk({ observations: await listObservations(user.id) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody<{
      productId?: number | null;
      retailer?: string;
      url?: string;
      title?: string;
      price?: number;
      priceMax?: number;
      currency?: string;
      availability?: string;
      source?: string;
      notes?: string;
    }>(request);

    const target = parseTargetUrl(body.url ?? '');
    if (!target) throw new ValidationError('رابط المنتج غير صالح.');

    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) {
      throw new ValidationError('السعر غير صالح.');
    }

    const priceMax =
      body.priceMax === undefined || body.priceMax === null ? null : Number(body.priceMax);
    if (priceMax !== null && (!Number.isFinite(priceMax) || priceMax < price)) {
      throw new ValidationError('أعلى سعر يجب أن يكون أكبر من السعر.');
    }

    let productId: number | null = null;
    if (body.productId !== undefined && body.productId !== null) {
      productId = Number(body.productId);
      if (!Number.isInteger(productId) || productId <= 0) {
        throw new ValidationError('معرّف المنتج غير صالح.');
      }
    }

    // Only the two provenances the schema knows about are accepted; anything
    // else would let a typed figure be stored as if a retailer published it.
    const source = body.source === 'structured_data' ? 'structured_data' : 'manual';

    const retailer =
      body.retailer && RETAILER_IDS.includes(body.retailer) ? body.retailer : null;

    const saved = await recordObservation({
      userId: user.id,
      productId,
      retailer,
      productUrl: target.toString(),
      title: (body.title ?? '').slice(0, 300) || null,
      price,
      priceMax,
      currency: (body.currency ?? 'SAR').slice(0, 8).toUpperCase(),
      availability: (body.availability ?? '').slice(0, 40) || null,
      source,
      notes: (body.notes ?? '').slice(0, 500) || null,
    });

    return jsonOk({ observation: saved });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser();
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError('معرّف غير صالح.');
    }

    return jsonOk({ deleted: await deleteObservation(user.id, id) });
  } catch (error) {
    return handleApiError(error);
  }
}
