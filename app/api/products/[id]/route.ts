import { requireUser } from '../../../../src/lib/auth.ts';
import { handleApiError, jsonOk, jsonError, parseId } from '../../../../src/lib/api.ts';
import { getProductDetail } from '../../../../src/lib/product-detail.ts';
import { PERIOD_OPTIONS } from '../../../../src/lib/explorer-query.ts';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const productId = parseId(id, 'product');

    const url = new URL(request.url);
    const rawPeriod = Number(url.searchParams.get('period'));
    const periodDays = (PERIOD_OPTIONS as readonly number[]).includes(rawPeriod)
      ? rawPeriod
      : 30;

    const detail = await getProductDetail(productId, periodDays, user.id);
    if (!detail) return jsonError('المنتج غير موجود.', 404);

    return jsonOk(detail);
  } catch (error) {
    return handleApiError(error);
  }
}
