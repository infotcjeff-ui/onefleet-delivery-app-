import { identity, sessionSecret } from './users-server';
import { createHmac, timingSafeEqual } from 'node:crypto';

export async function verifySession(token: string): Promise<{ account: string; role: string; exp: number } | null> {
  const separator = token.lastIndexOf('.');
  if (separator < 1) return null;
  const payload = token.slice(0, separator);
  const supplied = Buffer.from(token.slice(separator + 1));
  const secret = sessionSecret();
  const expected = Buffer.from(createHmac('sha256', secret).update(payload).digest('base64url'));
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const user = await identity(session.account);
    return user && user.role === session.role && user.version === session.version && session.exp > Date.now() ? session : null;
  } catch { return null; }
}
