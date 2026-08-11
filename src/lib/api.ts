/**
 * Shared API helpers.
 *
 * Every route funnels errors through `handleApiError` so clients always get a
 * readable message and never a stack trace.
 */

import { NextResponse } from 'next/server';
import { AuthError } from './auth.ts';

export class ValidationError extends Error {
  constructor(
    message: string,
    readonly details?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function jsonOk<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

export function jsonError(message: string, status: number, details?: unknown) {
  return NextResponse.json({ ok: false, error: message, details }, { status });
}

/**
 * Maps thrown errors onto responses. Unexpected errors are logged server-side
 * and reported to the client as a generic message — internal details never
 * cross the boundary.
 */
export function handleApiError(error: unknown) {
  if (error instanceof AuthError) {
    return jsonError(error.message, error.status);
  }
  if (error instanceof ValidationError) {
    return jsonError(error.message, 400, error.details);
  }

  console.error('[api] unhandled error:', error);
  return jsonError('حدث خطأ غير متوقع. حاول مرة أخرى.', 500);
}

/** Parses and validates a positive integer route/query parameter. */
export function parseId(raw: string | null | undefined, field = 'id'): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError(`معرّف غير صالح: ${field}`);
  }
  return value;
}

export async function parseJsonBody<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ValidationError('صيغة الطلب غير صالحة.');
  }
}
