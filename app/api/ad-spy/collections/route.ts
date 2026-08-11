import { requireUser } from '../../../../src/lib/auth.ts';
import {
  handleApiError,
  jsonOk,
  parseJsonBody,
  ValidationError,
} from '../../../../src/lib/api.ts';
import { sql } from '../../../../src/db/client.ts';

/**
 * Creative collections.
 *
 * Every read and write is filtered by the session user id, so a collection id
 * belonging to another account can neither be listed nor mutated.
 */

export async function GET() {
  try {
    const user = await requireUser();

    const rows = await sql`
      SELECT c.id, c.name, c.created_at,
             COUNT(i.id)::int AS item_count
      FROM creative_collections c
      LEFT JOIN creative_collection_items i ON i.collection_id = c.id
      WHERE c.user_id = ${user.id}
      GROUP BY c.id, c.name, c.created_at
      ORDER BY c.created_at DESC`;

    return jsonOk({
      collections: rows.map((r) => ({
        id: r.id as number,
        name: r.name as string,
        itemCount: Number(r.item_count),
        createdAt: new Date(r.created_at as string).toISOString(),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody<{ name?: string }>(request);

    const name = (body.name ?? '').trim().slice(0, 80);
    if (!name) throw new ValidationError('اسم المجموعة مطلوب.');

    const [existing] = await sql`
      SELECT id FROM creative_collections
      WHERE user_id = ${user.id} AND lower(name) = lower(${name})`;
    if (existing) throw new ValidationError('توجد مجموعة بهذا الاسم بالفعل.');

    const [created] = await sql`
      INSERT INTO creative_collections (user_id, name)
      VALUES (${user.id}, ${name})
      RETURNING id, name, created_at`;

    return jsonOk({
      collection: {
        id: created.id as number,
        name: created.name as string,
        itemCount: 0,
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
    const url = new URL(request.url);
    const id = Number(url.searchParams.get('id'));

    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError('معرّف غير صالح.');
    }

    // Items cascade; the saved creatives themselves are left alone so
    // deleting a collection never destroys the user's saved research.
    // Scoped to the session user, and the true row count is reported.
    const result = await sql`
      DELETE FROM creative_collections WHERE id = ${id} AND user_id = ${user.id}`;
    return jsonOk({ deleted: result.count > 0 });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Adds, moves or removes a saved creative within collections. */
export async function PATCH(request: Request) {
  try {
    const user = await requireUser();
    const body = await parseJsonBody<{
      savedCreativeId?: number;
      collectionId?: number;
      fromCollectionId?: number;
      action?: 'add' | 'remove' | 'move';
    }>(request);

    const savedCreativeId = Number(body.savedCreativeId);
    if (!Number.isInteger(savedCreativeId) || savedCreativeId <= 0) {
      throw new ValidationError('معرّف العنصر غير صالح.');
    }

    // Ownership of the creative is verified before any collection change.
    const [creative] = await sql`
      SELECT id FROM saved_creatives
      WHERE id = ${savedCreativeId} AND user_id = ${user.id}`;
    if (!creative) throw new ValidationError('العنصر غير موجود.');

    const action = body.action ?? 'add';

    const requireOwnedCollection = async (id: unknown) => {
      const collectionId = Number(id);
      if (!Number.isInteger(collectionId) || collectionId <= 0) {
        throw new ValidationError('معرّف المجموعة غير صالح.');
      }
      const [owned] = await sql`
        SELECT id FROM creative_collections
        WHERE id = ${collectionId} AND user_id = ${user.id}`;
      if (!owned) throw new ValidationError('المجموعة غير موجودة.');
      return collectionId;
    };

    if (action === 'remove') {
      const collectionId = await requireOwnedCollection(body.collectionId);
      await sql`
        DELETE FROM creative_collection_items
        WHERE collection_id = ${collectionId} AND saved_creative_id = ${savedCreativeId}`;
      return jsonOk({ moved: false, removed: true });
    }

    if (action === 'move') {
      const from = await requireOwnedCollection(body.fromCollectionId);
      const to = await requireOwnedCollection(body.collectionId);
      await sql`
        DELETE FROM creative_collection_items
        WHERE collection_id = ${from} AND saved_creative_id = ${savedCreativeId}`;
      await sql`
        INSERT INTO creative_collection_items (collection_id, saved_creative_id)
        VALUES (${to}, ${savedCreativeId}) ON CONFLICT DO NOTHING`;
      return jsonOk({ moved: true });
    }

    const collectionId = await requireOwnedCollection(body.collectionId);
    await sql`
      INSERT INTO creative_collection_items (collection_id, saved_creative_id)
      VALUES (${collectionId}, ${savedCreativeId}) ON CONFLICT DO NOTHING`;

    return jsonOk({ added: true });
  } catch (error) {
    return handleApiError(error);
  }
}
