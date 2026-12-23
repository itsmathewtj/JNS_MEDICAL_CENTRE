import { neon } from '@neondatabase/serverless';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

const COOKIE = 'jns_admin_session';
const SESSION_MS = 8 * 60 * 60 * 1000;
const sql = () => {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error('DATABASE_URL is not configured');
  return neon(url);
};
const safeEqual = (a, b) => {
  const left = Buffer.from(String(a || '').toLowerCase());
  const right = Buffer.from(String(b || '').toLowerCase());
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};
const sameOrigin = (req) => {
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
};
const parseBody = (req) => {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
};
const cookieValue = (req, name) => {
  const raw = req.headers.cookie || '';
  const found = raw.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : '';
};
const setCookie = (res, value, maxAge) => {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`);
};
const respond = (res, status, data) => res.status(status).json(data);
const logActivity = async (db, actor, action, entity, id, metadata = {}) => {
  try { await db`INSERT INTO activity_logs (actor_type, action, entity_type, entity_id, metadata) VALUES (${actor}, ${action}, ${entity}, ${id}, ${JSON.stringify(metadata)}::jsonb)`; }
  catch (error) { console.error('Admin audit event could not be recorded:', error.message); }
};
async function requireAdmin(req, res, db) {
  const token = cookieValue(req, COOKIE);
  if (!token) { respond(res, 401, { error: 'Authentication required.' }); return null; }
  const digest = crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update(token).digest('hex');
  const rows = await db`SELECT admin_email FROM admin_sessions WHERE token_hash = ${digest} AND expires_at > NOW() LIMIT 1`;
  if (!rows.length) { setCookie(res, '', 0); respond(res, 401, { error: 'Session expired. Sign in again.' }); return null; }
  return rows[0].admin_email;
}
const cleanQuery = (value, max = 120) => String(value || '').trim().slice(0, max);
const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
const csvCell = (value) => {
  let safe = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(safe)) safe = `'${safe}`;
  return `"${safe.replaceAll('"', '""')}"`;
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!databaseUrl || databaseUrl.includes('<PASSWORD>')) return respond(res, 503, { error: 'Database connection is not configured. Add a valid DATABASE_URL to the server environment.' });
    const db = sql();
    const parts = Array.isArray(req.query.path) ? req.query.path : String(req.query.path || '').split('/').filter(Boolean);
    const route = parts.join('/');
    if (['POST','PATCH','DELETE'].includes(req.method) && route !== 'auth/login' && (!sameOrigin(req) || req.headers['x-jns-request'] !== '1')) return respond(res, 403, { error: 'Cross-origin request blocked.' });
    if (req.method === 'POST' && route === 'auth/login' && !sameOrigin(req)) return respond(res, 403, { error: 'Cross-origin request blocked.' });
    if (req.method === 'POST' && route === 'auth/login') {
      const body = parseBody(req);
      const expectedEmail = process.env.ADMIN_EMAIL || '';
      const hash = process.env.ADMIN_PASSWORD_HASH || '';
      const validConfig = expectedEmail && hash && process.env.SESSION_SECRET;
      if (!validConfig) return respond(res, 503, { error: 'Admin sign-in is not configured on the server. Set ADMIN_EMAIL, ADMIN_PASSWORD_HASH, and SESSION_SECRET.' });
      const email = cleanQuery(body.email, 254).toLowerCase();
      const password = typeof body.password === 'string' ? body.password.slice(0, 256) : '';
      const attemptKey = crypto.createHash('sha256').update(`${req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown'}:${process.env.SESSION_SECRET || 'unconfigured'}`).digest('hex');
      const attemptRows = await db`SELECT failed_count, blocked_until FROM admin_login_attempts WHERE attempt_key = ${attemptKey} LIMIT 1`;
      if (attemptRows[0]?.blocked_until && new Date(attemptRows[0].blocked_until) > new Date()) return respond(res, 429, { error: 'Too many sign-in attempts. Try again later.' });
      let passwordOk = false;
      if (validConfig && /^\$2[aby]\$/.test(hash)) passwordOk = await bcrypt.compare(password, hash);
      const emailOk = safeEqual(email, expectedEmail);
      if (!emailOk || !passwordOk) {
        await db`INSERT INTO admin_login_attempts (attempt_key, failed_count, window_started_at, blocked_until) VALUES (${attemptKey}, 1, NOW(), NULL) ON CONFLICT (attempt_key) DO UPDATE SET failed_count = CASE WHEN admin_login_attempts.window_started_at < NOW() - INTERVAL '15 minutes' THEN 1 ELSE admin_login_attempts.failed_count + 1 END, window_started_at = CASE WHEN admin_login_attempts.window_started_at < NOW() - INTERVAL '15 minutes' THEN NOW() ELSE admin_login_attempts.window_started_at END, blocked_until = CASE WHEN admin_login_attempts.failed_count >= 4 AND admin_login_attempts.window_started_at >= NOW() - INTERVAL '15 minutes' THEN NOW() + INTERVAL '15 minutes' ELSE NULL END`;
        return respond(res, 401, { error: 'Email or password is incorrect.' });
      }
      await db`DELETE FROM admin_login_attempts WHERE attempt_key = ${attemptKey}`;
      const token = crypto.randomBytes(32).toString('base64url');
      const digest = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(token).digest('hex');
      await db`INSERT INTO admin_sessions (token_hash, admin_email, expires_at) VALUES (${digest}, ${expectedEmail.toLowerCase()}, NOW() + INTERVAL '8 hours')`;
      setCookie(res, token, Math.floor(SESSION_MS / 1000));
      await logActivity(db, 'admin', 'login', 'session', null, {});
      return respond(res, 200, { ok: true });
    }
    if (req.method === 'GET' && route === 'auth/me') {
      const admin = await requireAdmin(req, res, db);
      return admin ? respond(res, 200, { authenticated: true, email: admin }) : undefined;
    }
    if (req.method === 'POST' && route === 'auth/logout') {
      if (!process.env.SESSION_SECRET) { setCookie(res, '', 0); return respond(res, 200, { ok: true }); }
      const token = cookieValue(req, COOKIE);
      if (token) {
        const digest = crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update(token).digest('hex');
        await db`DELETE FROM admin_sessions WHERE token_hash = ${digest}`;
        await logActivity(db, 'admin', 'logout', 'session', null, {});
      }
      setCookie(res, '', 0);
      return respond(res, 200, { ok: true });
    }
    const admin = await requireAdmin(req, res, db);
    if (!admin) return;
    const q = req.query || {};
    const search = `%${cleanQuery(q.search, 100).replace(/[\\%_]/g, '\\$&')}%`;
    const from = validDate(cleanQuery(q.from, 10));
    const to = validDate(cleanQuery(q.to, 10));
    const direction = q.sort === 'oldest' ? 'ASC' : 'DESC';
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 20));
    const offset = Math.min(1000000, Math.max(0, Number.parseInt(q.offset, 10) || 0));

    if (req.method === 'POST' && route === 'records') {
      const body = parseBody(req);
      const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {};
      const name = cleanQuery(body.full_name, 100);
      const email = cleanQuery(body.email, 254).toLowerCase();
      const phone = cleanQuery(body.phone, 30);
      if (name.length < 2 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || (phone && !/^[+()0-9 -]{7,30}$/.test(phone))) return respond(res, 400, { error: 'Enter a valid name, email, and phone number.' });
      const rows = await db`INSERT INTO form_submissions (form_type, full_name, email, phone, payload) VALUES ('record', ${name}, ${email || null}, ${phone || null}, ${JSON.stringify(payload)}::jsonb) RETURNING id, form_type, full_name, email, phone, payload, status, staff_note, created_at, updated_at`;
      await logActivity(db, 'admin', 'create', 'record', rows[0].id);
      return respond(res, 201, { item: rows[0] });
    }

    if (req.method === 'GET' && route === 'dashboard/stats') {
      const [counts, series, activities] = await Promise.all([
        db`SELECT (SELECT COUNT(*) FROM reviews) AS reviews, (SELECT COUNT(*) FROM form_submissions) AS submissions, (SELECT COUNT(*) FROM form_submissions WHERE created_at >= CURRENT_DATE AND created_at < CURRENT_DATE + INTERVAL '1 day') AS today, (SELECT COUNT(*) FROM form_submissions WHERE form_type IN ('contact','contact_page')) AS contacts, (SELECT COUNT(*) FROM form_submissions WHERE form_type IN ('contact','contact_page','appointment','home_care') AND (LOWER(COALESCE(payload->>'department','') || ' ' || COALESCE(payload->>'service','') || ' ' || COALESCE(payload->>'selectedService','')) LIKE '%home care%' OR LOWER(COALESCE(payload->>'department','') || ' ' || COALESCE(payload->>'service','') || ' ' || COALESCE(payload->>'selectedService','')) LIKE '%homecare%')) AS homecare`,
        db`SELECT days.day::date AS day, COUNT(s.id)::int AS total FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') days(day) LEFT JOIN form_submissions s ON s.created_at >= days.day AND s.created_at < days.day + INTERVAL '1 day' GROUP BY days.day ORDER BY days.day`,
        db`SELECT id, actor_type, action, entity_type, entity_id, metadata, created_at FROM activity_logs ORDER BY created_at DESC LIMIT 8`
      ]);
      return respond(res, 200, { counts: counts[0], submissionsByDay: series, recentActivity: activities });
    }
    if (route === 'reviews' && req.method === 'GET') {
      const rows = await db`SELECT id, reviewer_name, email, rating, message, status, created_at FROM reviews WHERE (reviewer_name ILIKE ${search} OR COALESCE(email,'') ILIKE ${search} OR message ILIKE ${search}) AND (${from} = '' OR created_at::date >= NULLIF(${from}, '')::date) AND (${to} = '' OR created_at::date <= NULLIF(${to}, '')::date) ORDER BY CASE WHEN ${direction} = 'ASC' THEN created_at END ASC, CASE WHEN ${direction} = 'DESC' THEN created_at END DESC LIMIT ${limit} OFFSET ${offset}`;
      const total = await db`SELECT COUNT(*)::int AS total FROM reviews WHERE (reviewer_name ILIKE ${search} OR COALESCE(email,'') ILIKE ${search} OR message ILIKE ${search}) AND (${from} = '' OR created_at::date >= NULLIF(${from}, '')::date) AND (${to} = '' OR created_at::date <= NULLIF(${to}, '')::date)`;
      return respond(res, 200, { items: rows, total: total[0].total, limit, offset });
    }
    if (parts[0] === 'reviews' && parts.length === 2 && req.method === 'DELETE') {
      const id = Number(parts[1]);
      if (!Number.isSafeInteger(id)) return respond(res, 400, { error: 'Invalid review id.' });
      const removed = await db`DELETE FROM reviews WHERE id = ${id} RETURNING id`;
      if (removed.length) await logActivity(db, 'admin', 'delete', 'review', id);
      return respond(res, removed.length ? 200 : 404, { ok: Boolean(removed.length) });
    }
    if (parts[0] === 'reviews' && parts.length === 2 && req.method === 'PATCH') {
      const id = Number(parts[1]); const body = parseBody(req);
      const status = ['Received', 'Approved', 'Hidden'].includes(body.status) ? body.status : null;
      const name = typeof body.reviewer_name === 'string' ? body.reviewer_name.trim().slice(0, 100) : null;
      const email = typeof body.email === 'string' ? body.email.trim().slice(0, 254).toLowerCase() : null;
      const rating = Number.isInteger(Number(body.rating)) && Number(body.rating) >= 1 && Number(body.rating) <= 5 ? Number(body.rating) : null;
      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 400) : null;
      if (!Number.isSafeInteger(id) || (!status && name === null && email === null && rating === null && message === null)) return respond(res, 400, { error: 'A valid review update is required.' });
      if (name !== null && name.length < 2) return respond(res, 400, { error: 'Enter a valid reviewer name.' });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respond(res, 400, { error: 'Enter a valid email address.' });
      if (message !== null && message.length < 5) return respond(res, 400, { error: 'Enter a review message.' });
      const rows = await db`UPDATE reviews SET reviewer_name = COALESCE(${name}, reviewer_name), email = COALESCE(${email}, email), rating = COALESCE(${rating}, rating), message = COALESCE(${message}, message), status = COALESCE(${status}, status) WHERE id = ${id} RETURNING id, reviewer_name, email, rating, message, status, created_at`;
      if (rows.length) await logActivity(db, 'admin', 'update', 'review', id, { status: rows[0].status });
      return rows.length ? respond(res, 200, rows[0]) : respond(res, 404, { error: 'Review not found.' });
    }
    if (parts[0] === 'reviews' && parts.length === 2 && req.method === 'GET') {
      const id = Number(parts[1]);
      if (!Number.isSafeInteger(id)) return respond(res, 400, { error: 'Invalid review id.' });
      const rows = await db`SELECT id, reviewer_name, email, rating, message, status, created_at FROM reviews WHERE id = ${id} LIMIT 1`;
      return rows.length ? respond(res, 200, rows[0]) : respond(res, 404, { error: 'Review not found.' });
    }
    if (route === 'submissions/export' && req.method === 'GET') {
      const type = cleanQuery(q.type, 80);
      const rows = await db`SELECT id, form_type, full_name, email, phone, payload, status, staff_note, created_at FROM form_submissions WHERE (${type} = '' OR form_type = ${type}) AND (${from} = '' OR created_at::date >= NULLIF(${from}, '')::date) AND (${to} = '' OR created_at::date <= NULLIF(${to}, '')::date) ORDER BY created_at DESC`;
      const header = ['id','form_type','full_name','email','phone','payload','status','staff_note','created_at'];
      const lines = [header.map(csvCell).join(','), ...rows.map((row) => header.map((key) => csvCell(typeof row[key] === 'object' ? JSON.stringify(row[key]) : row[key])).join(','))];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="jns-submissions.csv"');
      return res.status(200).send(lines.join('\r\n'));
    }
    if (route === 'submissions' && req.method === 'GET') {
      const type = cleanQuery(q.type, 80);
      const category = cleanQuery(q.category, 40).toLowerCase();
      if (type && !['contact','appointment','record'].includes(type)) return respond(res, 400, { error: 'Unsupported form type.' });
      if (category && category !== 'homecare') return respond(res, 400, { error: 'Unsupported submission category.' });
      const typeFilter = type === '' || category === 'homecare' ? '' : type;
      const homeCareOnly = category === 'homecare';
      const rows = await db`SELECT id, form_type, full_name, email, phone, payload, status, staff_note, created_at, updated_at FROM form_submissions WHERE (${typeFilter} = '' OR (${typeFilter} = 'contact' AND form_type IN ('contact','contact_page')) OR (${typeFilter} = 'appointment' AND form_type IN ('appointment','home_care')) OR (${typeFilter} = 'record' AND form_type IN ('record','patient'))) AND (NOT ${homeCareOnly} OR (form_type IN ('contact','contact_page','appointment','home_care') AND (LOWER(COALESCE(payload->>'department','') || ' ' || COALESCE(payload->>'service','') || ' ' || COALESCE(payload->>'selectedService','')) LIKE '%home care%' OR LOWER(COALESCE(payload->>'department','') || ' ' || COALESCE(payload->>'service','') || ' ' || COALESCE(payload->>'selectedService','')) LIKE '%homecare%'))) AND (full_name ILIKE ${search} OR COALESCE(email,'') ILIKE ${search} OR COALESCE(phone,'') ILIKE ${search} OR payload::text ILIKE ${search}) AND (${from} = '' OR created_at::date >= NULLIF(${from}, '')::date) AND (${to} = '' OR created_at::date <= NULLIF(${to}, '')::date) ORDER BY CASE WHEN ${direction} = 'ASC' THEN created_at END ASC, CASE WHEN ${direction} = 'DESC' THEN created_at END DESC LIMIT ${limit} OFFSET ${offset}`;
      const total = await db`SELECT COUNT(*)::int AS total FROM form_submissions WHERE (${typeFilter} = '' OR (${typeFilter} = 'contact' AND form_type IN ('contact','contact_page')) OR (${typeFilter} = 'appointment' AND form_type IN ('appointment','home_care')) OR (${typeFilter} = 'record' AND form_type IN ('record','patient'))) AND (NOT ${homeCareOnly} OR (form_type IN ('contact','contact_page','appointment','home_care') AND (LOWER(COALESCE(payload->>'department','') || ' ' || COALESCE(payload->>'service','') || ' ' || COALESCE(payload->>'selectedService','')) LIKE '%home care%' OR LOWER(COALESCE(payload->>'department','') || ' ' || COALESCE(payload->>'service','') || ' ' || COALESCE(payload->>'selectedService','')) LIKE '%homecare%'))) AND (full_name ILIKE ${search} OR COALESCE(email,'') ILIKE ${search} OR COALESCE(phone,'') ILIKE ${search} OR payload::text ILIKE ${search}) AND (${from} = '' OR created_at::date >= NULLIF(${from}, '')::date) AND (${to} = '' OR created_at::date <= NULLIF(${to}, '')::date)`;
      return respond(res, 200, { items: rows, total: total[0].total, limit, offset });
    }
    if (parts[0] === 'submissions' && parts.length === 2 && req.method === 'GET') {
      const id = Number(parts[1]);
      if (!Number.isSafeInteger(id)) return respond(res, 400, { error: 'Invalid submission id.' });
      const rows = await db`SELECT * FROM form_submissions WHERE id = ${id} LIMIT 1`;
      return rows.length ? respond(res, 200, rows[0]) : respond(res, 404, { error: 'Submission not found.' });
    }
    if (parts[0] === 'submissions' && parts.length === 2 && req.method === 'PATCH') {
      const id = Number(parts[1]);
      const body = parseBody(req);
      const status = ['Pending','Reviewed','Completed'].includes(body.status) ? body.status : null;
      const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {};
      const hasPayload = Object.keys(payload).length > 0;
      const note = typeof body.staff_note === 'string' ? body.staff_note.trim().slice(0, 4000) : null;
      const fullName = typeof body.full_name === 'string' ? body.full_name.trim().slice(0, 100) : null;
      const email = typeof body.email === 'string' ? body.email.trim().slice(0, 254).toLowerCase() : null;
      const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 30) : null;
      if (!Number.isSafeInteger(id) || (!status && note === null && !hasPayload && fullName === null && email === null && phone === null)) return respond(res, 400, { error: 'A valid update is required.' });
      if (fullName !== null && fullName.length < 2) return respond(res, 400, { error: 'Enter a valid name.' });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respond(res, 400, { error: 'Enter a valid email address.' });
      if (phone && !/^[+()0-9 -]{7,30}$/.test(phone)) return respond(res, 400, { error: 'Enter a valid phone number.' });
      const rows = await db`UPDATE form_submissions SET status = COALESCE(${status}, status), staff_note = COALESCE(${note}, staff_note), full_name = COALESCE(${fullName}, full_name), email = COALESCE(${email}, email), phone = COALESCE(${phone}, phone), payload = payload || ${JSON.stringify(payload)}::jsonb, updated_at = NOW() WHERE id = ${id} RETURNING *`;
      if (rows.length) await logActivity(db, 'admin', 'update', 'submission', id, { status });
      return rows.length ? respond(res, 200, rows[0]) : respond(res, 404, { error: 'Submission not found.' });
    }
    if (parts[0] === 'submissions' && parts.length === 2 && req.method === 'DELETE') {
      const id = Number(parts[1]);
      if (!Number.isSafeInteger(id)) return respond(res, 400, { error: 'Invalid submission id.' });
      const removed = await db`DELETE FROM form_submissions WHERE id = ${id} RETURNING id`;
      if (removed.length) await logActivity(db, 'admin', 'delete', 'submission', id);
      return respond(res, removed.length ? 200 : 404, { ok: Boolean(removed.length) });
    }
    if (route === 'activity' && req.method === 'GET') {
      const rows = await db`SELECT id, actor_type, action, entity_type, entity_id, metadata, created_at FROM activity_logs ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`;
      return respond(res, 200, { items: rows, limit, offset });
    }
    if (route === 'settings' && req.method === 'GET') {
      return respond(res, 200, { databaseConfigured: Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL), adminConfigured: Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD_HASH && process.env.SESSION_SECRET), sessionHours: 8 });
    }
    return respond(res, 404, { error: 'Admin API route not found.' });
  } catch (error) {
    console.error('Admin API error:', error.message);
    return respond(res, 500, { error: 'The request could not be completed.' });
  }
};
