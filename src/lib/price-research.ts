/**
 * Price research service.
 *
 * Turns one-off lookups into tracked data, and answers the question a marketer
 * actually has: is our recommended price competitive in the Saudi market?
 *
 * Every stored figure carries its provenance — whether a retailer published it
 * or a person typed it — so a hand-entered guess is never mistaken for a read
 * price, and a stale observation is never mistaken for today's.
 */

import { sql } from '../db/client.ts';
import { retailerForUrl } from '../providers/price/retailers.ts';

export type PricePosition =
  | 'below_market'
  | 'within_market'
  | 'above_market'
  | 'no_data';

export interface PriceComparison {
  ourPrice: number;
  basePrice: number;
  marketMin: number | null;
  marketMax: number | null;
  marketMedian: number | null;
  sampleSize: number;
  position: PricePosition;
  /** SAR between our price and the cheapest competitor; null without data. */
  headroom: number | null;
}

/**
 * Compares our recommended price against observed market prices.
 *
 * Uses the median rather than the mean: a single mispriced listing or an
 * import-cost reference would drag an average around, and this is usually
 * computed over a handful of observations.
 */
export function comparePriceToOurs({
  basePrice,
  recommendedSellingPrice,
  observedPrices,
}: {
  basePrice: number;
  recommendedSellingPrice: number;
  observedPrices: number[];
}): PriceComparison {
  const usable = observedPrices
    .filter((price) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);

  if (usable.length === 0) {
    return {
      ourPrice: recommendedSellingPrice,
      basePrice,
      marketMin: null,
      marketMax: null,
      marketMedian: null,
      sampleSize: 0,
      position: 'no_data',
      headroom: null,
    };
  }

  const middle = Math.floor(usable.length / 2);
  const median =
    usable.length % 2 === 1 ? usable[middle] : (usable[middle - 1] + usable[middle]) / 2;

  const marketMin = usable[0];
  const marketMax = usable[usable.length - 1];

  const position: PricePosition =
    recommendedSellingPrice < marketMin
      ? 'below_market'
      : recommendedSellingPrice > marketMax
        ? 'above_market'
        : 'within_market';

  return {
    ourPrice: recommendedSellingPrice,
    basePrice,
    marketMin,
    marketMax,
    marketMedian: median,
    sampleSize: usable.length,
    position,
    headroom: marketMin - recommendedSellingPrice,
  };
}

export interface PriceObservation {
  id: number;
  productId: number | null;
  productNameAr: string | null;
  retailer: string;
  productUrl: string;
  title: string | null;
  price: number;
  priceMax: number | null;
  currency: string;
  availability: string | null;
  source: 'manual' | 'structured_data';
  notes: string | null;
  observedAt: string;
}

function mapObservation(row: Record<string, unknown>): PriceObservation {
  return {
    id: row.id as number,
    productId: (row.product_id as number) ?? null,
    productNameAr: (row.product_name_ar as string) ?? null,
    retailer: row.retailer as string,
    productUrl: row.product_url as string,
    title: (row.title as string) ?? null,
    price: Number(row.price),
    priceMax: row.price_max === null ? null : Number(row.price_max),
    currency: row.currency as string,
    availability: (row.availability as string) ?? null,
    source: row.source as 'manual' | 'structured_data',
    notes: (row.notes as string) ?? null,
    observedAt: new Date(row.observed_at as string).toISOString(),
  };
}

export async function listObservations(
  userId: number,
  productId?: number,
): Promise<PriceObservation[]> {
  const rows =
    productId !== undefined
      ? await sql`
          SELECT o.*, p.name_ar AS product_name_ar
          FROM price_observations o
          LEFT JOIN products p ON p.id = o.product_id
          WHERE o.user_id = ${userId} AND o.product_id = ${productId}
          ORDER BY o.observed_at DESC LIMIT 200`
      : await sql`
          SELECT o.*, p.name_ar AS product_name_ar
          FROM price_observations o
          LEFT JOIN products p ON p.id = o.product_id
          WHERE o.user_id = ${userId}
          ORDER BY o.observed_at DESC LIMIT 200`;

  return rows.map(mapObservation);
}

export interface RecordObservationInput {
  userId: number;
  productId?: number | null;
  retailer?: string | null;
  productUrl: string;
  title?: string | null;
  price: number;
  priceMax?: number | null;
  currency?: string;
  availability?: string | null;
  source: 'manual' | 'structured_data';
  notes?: string | null;
}

export async function recordObservation(
  input: RecordObservationInput,
): Promise<PriceObservation> {
  // Attribute the retailer from the URL when the caller did not name one, so
  // rows stay groupable without asking the marketer to categorise by hand.
  const retailer = input.retailer ?? retailerForUrl(input.productUrl)?.id ?? 'other';

  const [row] = await sql`
    INSERT INTO price_observations (
      user_id, product_id, retailer, product_url, title,
      price, price_max, currency, availability, source, notes
    ) VALUES (
      ${input.userId},
      ${input.productId ?? null},
      ${retailer},
      ${input.productUrl},
      ${input.title ?? null},
      ${input.price},
      ${input.priceMax ?? null},
      ${input.currency ?? 'SAR'},
      ${input.availability ?? null},
      ${input.source},
      ${input.notes ?? null}
    )
    RETURNING *`;

  return mapObservation(row);
}

export async function deleteObservation(userId: number, id: number): Promise<boolean> {
  const result = await sql`
    DELETE FROM price_observations WHERE id = ${id} AND user_id = ${userId}`;
  return result.count > 0;
}

export interface ProductPriceSummary {
  productId: number;
  nameAr: string;
  sku: string;
  comparison: PriceComparison;
  observations: PriceObservation[];
}

/** Our price against the market for one product, from this user's records. */
export async function getProductPriceSummary(
  userId: number,
  productId: number,
): Promise<ProductPriceSummary | null> {
  const [product] = await sql`
    SELECT id, name_ar, sku, base_price, recommended_selling_price
    FROM products WHERE id = ${productId}`;
  if (!product) return null;

  const observations = await listObservations(userId, productId);

  return {
    productId: product.id as number,
    nameAr: product.name_ar as string,
    sku: product.sku as string,
    comparison: comparePriceToOurs({
      basePrice: Number(product.base_price),
      recommendedSellingPrice: Number(product.recommended_selling_price),
      observedPrices: observations.map((o) => o.price),
    }),
    observations,
  };
}
