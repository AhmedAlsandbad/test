/**
 * Loads the analytics configuration, preferring an admin-saved override in the
 * database over the code defaults.
 *
 * Cached in module scope: the config changes rarely but is read by every
 * scored request, so re-querying it per request would be pure overhead.
 */

import { sql } from '../db/client.ts';
import {
  DEFAULT_ANALYTICS_CONFIG,
  resolveConfig,
  validateConfig,
  type AnalyticsConfig,
  type AnalyticsConfigOverride,
} from '../config/analytics-config.ts';

let cached: { config: AnalyticsConfig; loadedAt: number } | null = null;
const CACHE_TTL_MS = 60_000;

export async function loadConfig(): Promise<AnalyticsConfig> {
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached.config;
  }

  try {
    const rows = await sql`
      SELECT config FROM analytics_config ORDER BY updated_at DESC LIMIT 1`;

    let config = DEFAULT_ANALYTICS_CONFIG;
    if (rows.length > 0) {
      const candidate = resolveConfig(rows[0].config as AnalyticsConfigOverride);
      const errors = validateConfig(candidate);
      if (errors.length === 0) {
        config = candidate;
      } else {
        // A saved config that fails validation must not silently skew every
        // score; fall back to the defaults and make the problem visible.
        console.error('Stored analytics config is invalid, using defaults:', errors);
      }
    }

    cached = { config, loadedAt: Date.now() };
    return config;
  } catch (error) {
    console.error('Failed to load analytics config, using defaults:', error);
    return DEFAULT_ANALYTICS_CONFIG;
  }
}

export async function saveConfig(
  override: AnalyticsConfigOverride,
  updatedBy: number,
): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const candidate = resolveConfig(override);
  const errors = validateConfig(candidate);
  if (errors.length > 0) return { ok: false, errors };

  await sql`
    INSERT INTO analytics_config (config, updated_by)
    VALUES (${JSON.stringify(override)}::jsonb, ${updatedBy})`;
  cached = null;
  return { ok: true };
}

export function invalidateConfigCache(): void {
  cached = null;
}
