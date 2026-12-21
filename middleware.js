import { neon } from '@neondatabase/serverless';
import { next } from '@vercel/functions';

const cookieName = 'jns_admin_session';
async function hashToken(token, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function middleware(request) {
  const tokenPair = (request.headers.get('cookie') || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`));
  const token = tokenPair ? decodeURIComponent(tokenPair.slice(cookieName.length + 1)) : '';
  const secret = process.env.SESSION_SECRET;
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (token && secret && databaseUrl) {
    try {
      const digest = await hashToken(token, secret);
      const db = neon(databaseUrl);
      const rows = await db`SELECT 1 FROM admin_sessions WHERE token_hash = ${digest} AND expires_at > NOW() LIMIT 1`;
      if (rows.length) return next();
    } catch (error) {
      console.error('Admin page session check failed:', error.message);
    }
  }
  const login = new URL('/admin/login.html', request.url);
  login.searchParams.set('returnTo', '/admin/dashboard.html');
  return Response.redirect(login, 303);
}
export const config = { matcher: ['/admin/dashboard.html'], runtime: 'nodejs' };
