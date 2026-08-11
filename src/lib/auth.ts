/**
 * Session authentication and authorization.
 *
 * Authorization is enforced here, server-side, on every protected request.
 * Hidden buttons and client-side role checks are presentation only and are
 * never the security boundary.
 *
 * Password hashing uses Node's built-in scrypt — no external dependency, and
 * memory-hard rather than a bare digest.
 */

import { randomBytes, createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { sql } from '../db/client.ts';
import { hashPassword, verifyPassword } from './password.ts';

export { hashPassword, verifyPassword };

export const SESSION_COOKIE = 'mkz_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type Role = 'marketer' | 'admin';

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString('hex');
  // Only the hash is stored, so a database leak does not hand over live
  // sessions.
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await sql`
    INSERT INTO sessions (token, user_id, expires_at)
    VALUES (${tokenHash}, ${userId}, ${expiresAt.toISOString()})`;

  return token;
}

export async function destroySession(token: string): Promise<void> {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  await sql`DELETE FROM sessions WHERE token = ${tokenHash}`;
}

/** Resolves the current user from the session cookie, or null. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (!token) return null;

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const rows = await sql`
      SELECT u.id, u.email, u.name, u.role
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ${tokenHash} AND s.expires_at > NOW()
      LIMIT 1`;

    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: row.id as number,
      email: row.email as string,
      name: row.name as string,
      role: row.role as Role,
    };
  } catch {
    return null;
  }
}

/** Thrown by the guards below and mapped to 401/403 by the API error handler. */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

/** Requires any authenticated user. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError('Authentication required', 401);
  return user;
}

/** Requires an admin. Used by every admin-only route and query. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== 'admin') {
    throw new AuthError('Admin access required', 403);
  }
  return user;
}

/**
 * Guards a marketer-scoped resource: a marketer may only ever act on their own
 * id, while an admin may act across marketers.
 */
export async function requireOwnMarketerScope(
  marketerId: number,
): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role === 'admin') return user;
  if (user.id !== marketerId) {
    throw new AuthError('You may only access your own data', 403);
  }
  return user;
}

export async function cleanupExpiredSessions(): Promise<void> {
  await sql`DELETE FROM sessions WHERE expires_at < NOW()`;
}
