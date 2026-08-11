import { sql } from '../../../src/db/client.ts';
import { requireUser } from '../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../src/lib/api.ts';

export async function GET() {
  try {
    await requireUser();
    const rows = await sql`
      SELECT id, name_ar, name_en, parent_id FROM categories ORDER BY parent_id NULLS FIRST, id`;
    return jsonOk(
      rows.map((r) => ({
        id: r.id as number,
        nameAr: r.name_ar as string,
        nameEn: r.name_en as string,
        parentId: (r.parent_id as number) ?? null,
      })),
    );
  } catch (error) {
    return handleApiError(error);
  }
}
