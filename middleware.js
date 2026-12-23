import { next } from '@vercel/functions';

// The admin API now authenticates with a Bearer JWT owned by the browser session.
// Static dashboard access is guarded by admin/js/api.js; API responses remain authoritative.
export function middleware() {
  return next();
}

export const config = { matcher: ['/admin/dashboard.html'], runtime: 'nodejs' };
