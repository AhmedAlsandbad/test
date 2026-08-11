import { NextResponse } from 'next/server';
import { sql } from '../../../../src/db/client.ts';
import { createSession, verifyPassword, SESSION_COOKIE } from '../../../../src/lib/auth.ts';
import { handleApiError, jsonError, parseJsonBody, ValidationError } from '../../../../src/lib/api.ts';

interface LoginBody {
  email?: string;
  password?: string;
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody<LoginBody>(request);
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';

    if (!email || !password) {
      throw new ValidationError('البريد الإلكتروني وكلمة المرور مطلوبان.');
    }

    const rows = await sql`
      SELECT id, email, name, role, password_hash FROM users
      WHERE lower(email) = ${email} LIMIT 1`;

    // The same message is returned whether the account is missing or the
    // password is wrong, so the endpoint cannot be used to enumerate accounts.
    const invalid = () => jsonError('بيانات الدخول غير صحيحة.', 401);
    if (rows.length === 0) return invalid();

    const user = rows[0];
    if (!verifyPassword(password, user.password_hash as string)) return invalid();

    const token = await createSession(user.id as number);
    await sql`UPDATE users SET last_active_at = NOW() WHERE id = ${user.id}`;

    const response = NextResponse.json({
      ok: true,
      data: { id: user.id, name: user.name, role: user.role },
    });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
