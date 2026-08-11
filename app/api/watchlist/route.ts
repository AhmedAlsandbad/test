import { sql } from '../../../src/db/client.ts';
import { requireUser } from '../../../src/lib/auth.ts';
import {
  handleApiError,
  jsonOk,
  parseJsonBody,
  ValidationError,
} from '../../../src/lib/api.ts';
import { mapProductRow } from '../../../src/lib/explorer-query.ts';

/**
 * Watchlist persistence.
 *
 * Rows are always scoped to the authenticated user's own id — the marketer id
 * is taken from the session, never from the request body, so one marketer can
 * neither read nor modify another's watchlist.
 */

const PERIOD = 30;

export async function GET() {
  try {
    const user = await requireUser();

    const [latest] = await sql`
      SELECT MAX(snapshot_date) AS snapshot_date
      FROM product_metric_snapshots WHERE period_days = ${PERIOD}`;
    const snapshotDate = latest?.snapshot_date;

    if (!snapshotDate) return jsonOk({ items: [] });

    const rows = await sql`
      SELECT
        p.id, p.sku, p.name_ar, p.name_en, p.brand, p.image_url,
        p.base_price, p.recommended_selling_price, p.listed_at,
        c.name_ar AS category_name_ar, c.name_en AS category_name_en,
        s.orders, s.delivered, s.delivery_rate, s.cancellation_rate, s.return_rate,
        s.growth, s.trend, s.available_stock, s.days_of_cover, s.stock_status,
        s.margin_rate, s.margin_per_unit, s.product_score, s.opportunity_score,
        s.score_band, s.confidence, s.scorable, s.competition, s.active_marketers,
        TRUE AS watched,
        w.created_at AS saved_at,
        w.snapshot_at_save
      FROM product_watchlists w
      JOIN products p ON p.id = w.product_id
      JOIN categories c ON c.id = p.category_id
      LEFT JOIN product_metric_snapshots s
        ON s.product_id = p.id AND s.period_days = ${PERIOD}
       AND s.snapshot_date = ${snapshotDate}
      WHERE w.marketer_id = ${user.id}
      ORDER BY w.created_at DESC`;

    const items = rows.map((row) => {
      const product = mapProductRow(row);
      const saved = (row.snapshot_at_save ?? null) as Record<string, number | null> | null;

      // Change detection compares live values against what was stored when the
      // product was saved. Null on either side means "no basis to compare".
      const delta = (now: number | null, key: string) => {
        if (!saved || saved[key] === null || saved[key] === undefined) return null;
        if (now === null) return null;
        return now - (saved[key] as number);
      };

      return {
        product,
        savedAt: new Date(row.saved_at as string).toISOString(),
        changes: {
          productScore: delta(product.productScore, 'productScore'),
          opportunityScore: delta(product.opportunityScore, 'opportunityScore'),
          growth: delta(product.growth, 'growth'),
          stock: delta(product.availableStock, 'availableStock'),
          price: delta(product.recommendedSellingPrice, 'recommendedSellingPrice'),
          competitionChanged:
            saved && saved.competition !== undefined
              ? String(saved.competition) !== product.competition
              : null,
        },
      };
    });

    return jsonOk({ items });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody<{ productId?: number }>(request);
    const productId = Number(body.productId);

    if (!Number.isInteger(productId) || productId <= 0) {
      throw new ValidationError('معرّف المنتج غير صالح.');
    }

    const [product] = await sql`SELECT id FROM products WHERE id = ${productId}`;
    if (!product) throw new ValidationError('المنتج غير موجود.');

    // Freeze the current metrics so later changes can be highlighted.
    const [snapshot] = await sql`
      SELECT product_score, opportunity_score, growth, available_stock, competition
      FROM product_metric_snapshots
      WHERE product_id = ${productId} AND period_days = ${PERIOD}
      ORDER BY snapshot_date DESC LIMIT 1`;

    const [{ recommended_selling_price: price }] = await sql`
      SELECT recommended_selling_price FROM products WHERE id = ${productId}`;

    const saved = {
      productScore: snapshot?.product_score === null || snapshot === undefined ? null : Number(snapshot.product_score),
      opportunityScore:
        snapshot?.opportunity_score === null || snapshot === undefined ? null : Number(snapshot.opportunity_score),
      growth: snapshot?.growth === null || snapshot === undefined ? null : Number(snapshot.growth),
      availableStock: snapshot === undefined ? null : Number(snapshot.available_stock),
      recommendedSellingPrice: Number(price),
      competition: snapshot?.competition ?? null,
    };

    await sql`
      INSERT INTO product_watchlists (marketer_id, product_id, snapshot_at_save)
      VALUES (${user.id}, ${productId}, ${JSON.stringify(saved)}::jsonb)
      ON CONFLICT (marketer_id, product_id) DO NOTHING`;

    return jsonOk({ watched: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const productId = Number(url.searchParams.get('productId'));

    if (!Number.isInteger(productId) || productId <= 0) {
      throw new ValidationError('معرّف المنتج غير صالح.');
    }

    await sql`
      DELETE FROM product_watchlists
      WHERE marketer_id = ${user.id} AND product_id = ${productId}`;

    return jsonOk({ watched: false });
  } catch (error) {
    return handleApiError(error);
  }
}
