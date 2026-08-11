import { requireUser } from '../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../src/lib/api.ts';
import { getMarketerDashboard } from '../../../src/lib/marketer-dashboard.ts';

export async function GET() {
  try {
    // Scope comes from the session, never from a query parameter, so a
    // marketer cannot request another marketer's dashboard.
    const user = await requireUser();
    return jsonOk(await getMarketerDashboard(user.id));
  } catch (error) {
    return handleApiError(error);
  }
}
