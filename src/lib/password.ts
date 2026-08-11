/**
 * Password hashing, isolated from the session layer so scripts (seed, CLI
 * tools) can use it without importing Next.js request internals.
 *
 * scrypt is a Node built-in and memory-hard — no external dependency needed.
 */

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(password: string, salt?: string): string {
  const useSalt = salt ?? randomBytes(16).toString('hex');
  const derived = scryptSync(password, useSalt, 32).toString('hex');
  return `scrypt$${useSalt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expected] = parts;

  const actual = scryptSync(password, salt, 32).toString('hex');
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expected, 'hex');
  // Compare lengths first: timingSafeEqual throws when they differ.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
