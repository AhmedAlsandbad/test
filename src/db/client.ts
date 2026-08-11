import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

const connectionString =
  process.env.DATABASE_URL ??
  'postgres://postgres@127.0.0.1:5432/makhazen';

/**
 * A single pooled client is reused across hot reloads in development; without
 * the global, every reload would open a new pool and exhaust connections.
 */
const globalForDb = globalThis as unknown as {
  __sql?: ReturnType<typeof postgres>;
};

const sql = globalForDb.__sql ?? postgres(connectionString, { max: 10 });
if (process.env.NODE_ENV !== 'production') globalForDb.__sql = sql;

export const db = drizzle(sql, { schema });
export { sql, schema };
