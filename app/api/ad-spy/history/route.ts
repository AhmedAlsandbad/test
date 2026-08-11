import { requireUser } from '../../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../../src/lib/api.ts';
import { sql } from '../../../../src/db/client.ts';

/** Recent creative searches, most recent first. Scoped to the session user. */
export async function GET() {
  try {
    const user = await requireUser();
    const rows = await sql`
      SELECT id, query, country, searched_at
      FROM creative_search_history
      WHERE user_id = ${user.id}
      ORDER BY searched_at DESC LIMIT 12`;

    return jsonOk({
      searches: rows.map((r) => ({
        id: r.id as number,
        query: r.query as string,
        country: (r.country as string) ?? null,
        searchedAt: new Date(r.searched_at as string).toISOString(),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE() {
  try {
    const user = await requireUser();
    await sql`DELETE FROM creative_search_history WHERE user_id = ${user.id}`;
    return jsonOk({ cleared: true });
  } catch (error) {
    return handleApiError(error);
  }
}
