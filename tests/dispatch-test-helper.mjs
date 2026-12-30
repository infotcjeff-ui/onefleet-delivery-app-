import { createHmac } from 'node:crypto';

export function signSession(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', process.env.AUTH_SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}
