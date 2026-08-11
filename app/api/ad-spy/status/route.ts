import { requireUser } from '../../../../src/lib/auth.ts';
import { handleApiError, jsonOk } from '../../../../src/lib/api.ts';
import { getProviderStatuses } from '../../../../src/providers/registry.ts';

/**
 * Live provider capability. Statuses are probed rather than hardcoded, so this
 * reports what the deployment can actually do right now.
 */
export async function GET() {
  try {
    await requireUser();
    return jsonOk({ providers: await getProviderStatuses() });
  } catch (error) {
    return handleApiError(error);
  }
}
