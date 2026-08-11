import { requireUser } from '../../../../src/lib/auth.ts';
import {
  handleApiError,
  jsonOk,
  parseJsonBody,
  ValidationError,
} from '../../../../src/lib/api.ts';
import { sql } from '../../../../src/db/client.ts';
import { buildMetaAdvertiserUrl } from '../../../../src/providers/meta-ads.ts';
import { buildTikTokProfileUrl } from '../../../../src/providers/tiktok.ts';

/**
 * Competitor watchlist.
 *
 * Stores who to watch and where to look. Deliberately carries no revenue or
 * performance estimates — this platform has no basis for such figures about a
 * third party, so it does not publish any.
 */

function optionalUrl(raw: string | undefined, field: string): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new ValidationError(`رابط غير صالح: ${field}`);
    }
    return url.toString();
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError(`رابط غير صالح: ${field}`);
  }
}

export async function GET() {
  try {
    const user = await requireUser();
    const rows = await sql`
      SELECT c.*, COUNT(s.id)::int AS saved_count
      FROM competitor_watchlist c
      LEFT JOIN saved_creatives s
        ON s.user_id = c.user_id AND lower(s.advertiser) = lower(c.name)
      WHERE c.user_id = ${user.id}
      GROUP BY c.id
      ORDER BY c.created_at DESC`;

    return jsonOk({
      competitors: rows.map((r) => {
        const name = r.name as string;
        const tiktok = (r.tiktok_profile_url as string) ?? null;
        return {
          id: r.id as number,
          name,
          notes: (r.notes as string) ?? null,
          savedCount: Number(r.saved_count),
          // A stored URL wins; otherwise a correct deep link is derived from
          // the name so every competitor is actionable immediately.
          metaUrl: (r.meta_page_url as string) ?? buildMetaAdvertiserUrl(name),
          tiktokUrl: tiktok,
          createdAt: new Date(r.created_at as string).toISOString(),
        };
      }),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody<{
      name?: string;
      metaPageUrl?: string;
      tiktokProfile?: string;
      notes?: string;
    }>(request);

    const name = (body.name ?? '').trim().slice(0, 120);
    if (!name) throw new ValidationError('اسم المنافس مطلوب.');

    const [existing] = await sql`
      SELECT id FROM competitor_watchlist
      WHERE user_id = ${user.id} AND lower(name) = lower(${name})`;
    if (existing) throw new ValidationError('هذا المنافس مضاف بالفعل.');

    // A TikTok handle is accepted either as a full URL or as a bare @handle.
    const handle = (body.tiktokProfile ?? '').trim();
    const tiktokUrl = handle
      ? handle.startsWith('http')
        ? optionalUrl(handle, 'رابط TikTok')
        : buildTikTokProfileUrl(handle)
      : null;

    const [created] = await sql`
      INSERT INTO competitor_watchlist (user_id, name, meta_page_url, tiktok_profile_url, notes)
      VALUES (
        ${user.id}, ${name},
        ${optionalUrl(body.metaPageUrl, 'رابط Meta')},
        ${tiktokUrl},
        ${(body.notes ?? '').slice(0, 500) || null}
      )
      RETURNING *`;

    return jsonOk({
      competitor: {
        id: created.id as number,
        name: created.name as string,
        notes: (created.notes as string) ?? null,
        savedCount: 0,
        metaUrl: (created.meta_page_url as string) ?? buildMetaAdvertiserUrl(name),
        tiktokUrl: (created.tiktok_profile_url as string) ?? null,
        createdAt: new Date(created.created_at as string).toISOString(),
      },
    });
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
    const result = await sql`
      DELETE FROM competitor_watchlist WHERE id = ${id} AND user_id = ${user.id}`;
    return jsonOk({ deleted: result.count > 0 });
  } catch (error) {
    return handleApiError(error);
  }
}
