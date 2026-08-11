import { requireUser } from '../../../src/lib/auth.ts';
import {
  handleApiError,
  jsonOk,
  parseJsonBody,
  ValidationError,
} from '../../../src/lib/api.ts';
import { loadConfig } from '../../../src/lib/config-store.ts';
import { calculateProfit, type ProfitInput } from '../../../src/core/profit-calculator.ts';

/**
 * Profit calculator.
 *
 * Runs the same shared engine the scoring pipeline uses, so a margin shown on
 * a card and a margin computed here can never disagree.
 */

function requireNumber(value: unknown, field: string, { min = 0, max = 1e9 } = {}): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new ValidationError(`قيمة غير صالحة: ${field}`);
  }
  if (num < min || num > max) {
    throw new ValidationError(`القيمة خارج النطاق المسموح: ${field}`);
  }
  return num;
}

export async function POST(request: Request) {
  try {
    await requireUser();
    const config = await loadConfig();
    const body = await parseJsonBody<Record<string, unknown>>(request);

    const input: ProfitInput = {
      basePrice: requireNumber(body.basePrice, 'سعر التكلفة'),
      sellingPrice: requireNumber(body.sellingPrice, 'سعر البيع'),
      adSpend: requireNumber(body.adSpend, 'مصروف الإعلان'),
      orders: requireNumber(body.orders, 'الطلبات', { max: 1e7 }),
      confirmedOrders: requireNumber(body.confirmedOrders, 'الطلبات المؤكدة', { max: 1e7 }),
      deliveredOrders: requireNumber(body.deliveredOrders, 'الطلبات الموصلة', { max: 1e7 }),
      shippingCostPerDeliveredOrder:
        body.shippingCostPerDeliveredOrder === undefined
          ? undefined
          : requireNumber(body.shippingCostPerDeliveredOrder, 'تكلفة الشحن'),
      fixedCosts:
        body.fixedCosts === undefined
          ? undefined
          : requireNumber(body.fixedCosts, 'تكاليف ثابتة'),
      unitsPerOrder:
        body.unitsPerOrder === undefined
          ? undefined
          : requireNumber(body.unitsPerOrder, 'القطع لكل طلب', { min: 1, max: 1000 }),
    };

    return jsonOk(calculateProfit(input, config));
  } catch (error) {
    return handleApiError(error);
  }
}
