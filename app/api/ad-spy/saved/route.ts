import { requireUser } from '../../../../src/lib/auth.ts';
import {
  handleApiError,
  jsonOk,
  parseJsonBody,
  ValidationError,
} from '../../../../src/lib/api.ts';
import { sql } from '../../../../src/db/client.ts';
import { isProviderId } from '../../../../src/providers/registry.ts';

/**
 * Saved creatives.
 *
 * Only metadata and the source URL are stored — external media binaries are
 * never copied onto this platform. Rows are always scoped to the session user.
 */

interface SaveBody {
  provider?: string;
  externalId?: string;
  sourceUrl?: string;
  title?: string;
  advertiser?: string;
  caption?: string;
  thumbnailUrl?: string;
  mediaType?: string;
  metrics?: Record<string, number>;
  license?: string;
  collectionId?: number;
}

const MEDIA_TYPES = ['image', 'video', 'text'];

/** Only http(s) URLs are accepted, to keep javascript: and data: URIs out. */
function safeUrl(raw: string | undefined, field: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new ValidationError(`رابط غير صالح: ${field}`);
    }
    return url.toString();
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError(`رابط غير صالح: ${field}`);
  }
}

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const collectionId = Number(url.searchParams.get('collectionId'));

    const rows =
      Number.isInteger(collectionId) && collectionId > 0
        ? await sql`
            SELECT s.* FROM saved_creatives s
            JOIN creative_collection_items i ON i.saved_creative_id = s.id
            JOIN creative_collections c ON c.id = i.collection_id
            WHERE s.user_id = ${user.id} AND c.user_id = ${user.id}
              AND c.id = ${collectionId}
            ORDER BY i.added_at DESC`
        : await sql`
            SELECT * FROM saved_creatives
            WHERE user_id = ${user.id}
            ORDER BY saved_at DESC LIMIT 200`;

    return jsonOk({ items: rows.map(mapSaved) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody<SaveBody>(request);

    const provider = (body.provider ?? '').trim();
    if (!isProviderId(provider)) {
      throw new ValidationError('مصدر غير معروف.');
    }

    const externalId = (body.externalId ?? '').trim().slice(0, 200);
    if (!externalId) throw new ValidationError('معرّف العنصر مفقود.');

    const sourceUrl = safeUrl(body.sourceUrl, 'رابط المصدر');
    if (!sourceUrl) throw new ValidationError('رابط المصدر مطلوب.');

    const mediaType = MEDIA_TYPES.includes(body.mediaType ?? '')
      ? (body.mediaType as string)
      : 'image';

    const [saved] = await sql`
      INSERT INTO saved_creatives (
        user_id, provider, external_id, source_url, title, advertiser,
        caption, thumbnail_url, media_type, metrics, license
      ) VALUES (
        ${user.id}, ${provider}, ${externalId}, ${sourceUrl},
        ${(body.title ?? '').slice(0, 300) || null},
        ${(body.advertiser ?? '').slice(0, 200) || null},
        ${(body.caption ?? '').slice(0, 2000) || null},
        ${safeUrl(body.thumbnailUrl, 'رابط الصورة')},
        ${mediaType},
        ${body.metrics ? JSON.stringify(body.metrics) : null}::jsonb,
        ${(body.license ?? '').slice(0, 80) || null}
      )
      ON CONFLICT (user_id, provider, external_id)
      DO UPDATE SET saved_at = NOW()
      RETURNING *`;

    // Optionally file it into a collection in the same call. The collection is
    // re-checked against the session user so an id from another account fails.
    if (body.collectionId) {
      const collectionId = Number(body.collectionId);
      if (Number.isInteger(collectionId) && collectionId > 0) {
        const [owned] = await sql`
          SELECT id FROM creative_collections
          WHERE id = ${collectionId} AND user_id = ${user.id}`;
        if (!owned) throw new ValidationError('المجموعة غير موجودة.');

        await sql`
          INSERT INTO creative_collection_items (collection_id, saved_creative_id)
          VALUES (${collectionId}, ${saved.id})
          ON CONFLICT DO NOTHING`;
      }
    }

    return jsonOk({ saved: mapSaved(saved) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const id = Number(url.searchParams.get('id'));

    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError('معرّف غير صالح.');
    }

    // Scoped delete: another user's row simply matches nothing. The real
    // affected-row count is returned so the response cannot claim a deletion
    // that did not happen. This leaks nothing — a missing id and someone
    // else's id both match zero rows.
    const result = await sql`
      DELETE FROM saved_creatives WHERE id = ${id} AND user_id = ${user.id}`;
    return jsonOk({ deleted: result.count > 0 });
  } catch (error) {
    return handleApiError(error);
  }
}

function mapSaved(row: Record<string, unknown>) {
  return {
    id: row.id as number,
    provider: row.provider as string,
    externalId: row.external_id as string,
    sourceUrl: row.source_url as string,
    title: (row.title as string) ?? null,
    advertiser: (row.advertiser as string) ?? null,
    caption: (row.caption as string) ?? null,
    thumbnailUrl: (row.thumbnail_url as string) ?? null,
    mediaType: row.media_type as string,
    metrics: (row.metrics as Record<string, number>) ?? null,
    license: (row.license as string) ?? null,
    savedAt: new Date(row.saved_at as string).toISOString(),
  };
}
