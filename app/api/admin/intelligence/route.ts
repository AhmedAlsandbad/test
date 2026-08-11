import { requireAdmin } from '../../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../../src/lib/api.ts';
import { getAdminIntelligence } from '../../../../src/lib/admin-intelligence.ts';

export async function GET() {
  try {
    await requireAdmin();
    return jsonOk(await getAdminIntelligence());
  } catch (error) {
    return handleApiError(error);
  }
}
