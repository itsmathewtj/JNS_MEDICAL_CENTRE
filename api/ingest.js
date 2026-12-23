import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

const db = () => {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error('Database is not configured');
  return neon(url);
};
const bodyOf = (req) => {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
};
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const emailValid = (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const recordActivity = async (database, action, entityId, metadata = {}) => {
  try { await database`INSERT INTO activity_logs (actor_type, action, entity_type, entity_id, metadata) VALUES ('visitor', ${action}, ${action === 'review_submitted' ? 'review' : 'submission'}, ${entityId}, ${JSON.stringify(metadata)}::jsonb)`; }
  catch (error) { console.error('Submission audit event could not be recorded:', error.message); }
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  try {
    const body = bodyOf(req);
    const kind = text(body.kind, 20);
    if (!['review', 'contact', 'appointment', 'home', 'home-care'].includes(kind)) return res.status(400).json({ error: 'Unknown form type.' });
    const values = body.values && typeof body.values === 'object' && !Array.isArray(body.values) ? body.values : {};
    const clean = Object.fromEntries(Object.entries(values).slice(0, 40).map(([key, value]) => [text(key, 80), text(String(value ?? ''), 4000)]));
    const email = text(clean.email, 254).toLowerCase();
    if (!emailValid(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    const database = db();
    const requester = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown').split(',')[0].trim();
    const rateKey = crypto.createHash('sha256').update(`${requester}:${kind}`).digest('hex');
    const rateRows = await database`INSERT INTO public_rate_limits (request_key, request_count, window_started_at) VALUES (${rateKey}, 1, NOW()) ON CONFLICT (request_key) DO UPDATE SET request_count = CASE WHEN public_rate_limits.window_started_at < NOW() - INTERVAL '10 minutes' THEN 1 ELSE public_rate_limits.request_count + 1 END, window_started_at = CASE WHEN public_rate_limits.window_started_at < NOW() - INTERVAL '10 minutes' THEN NOW() ELSE public_rate_limits.window_started_at END RETURNING request_count`;
    if (Number(rateRows[0].request_count) > 12) return res.status(429).json({ error: 'Too many submissions. Please wait a few minutes or call the clinic.' });
    if (kind === 'review') {
      const name = text(clean.name, 100);
      const message = text(clean.review, 3000);
      const rating = Number(clean.rating);
      if (name.length < 2 || message.split(/\s+/).filter(Boolean).length < 30 || !Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Please provide your name, a review of at least 30 words, and a valid rating.' });
      const rows = await database`INSERT INTO reviews (reviewer_name, email, rating, message) VALUES (${name}, ${email || null}, ${rating}, ${message}) RETURNING id, reviewer_name, email, rating, message, created_at`;
      await recordActivity(database, 'review_submitted', rows[0].id);
      return res.status(201).json({ ok: true, item: rows[0], message: 'Thank you. Your review was sent to the clinic team for review.' });
    }
    const formTypes = { contact: 'contact', appointment: 'appointment', home: 'appointment', 'home-care': 'appointment' };
    const formType = formTypes[kind];
    if (!formType) return res.status(400).json({ error: 'Unknown form type.' });
    const fullName = text(clean.name, 100);
    const phone = text(clean.phone, 30);
    if (fullName.length < 2) return res.status(400).json({ error: 'A valid name is required.' });
    if (email && !emailValid(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (phone && !/^[+()0-9 -]{7,30}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number.' });
    const rows = await database`INSERT INTO form_submissions (form_type, full_name, email, phone, payload) VALUES (${formType}, ${fullName}, ${email || null}, ${phone || null}, ${JSON.stringify(clean)}::jsonb) RETURNING id, created_at`;
    await recordActivity(database, 'form_submitted', rows[0].id, { form_type: formType });
    return res.status(201).json({ ok: true, id: rows[0].id, message: 'Your enquiry was sent to the clinic team.' });
  } catch (error) {
    console.error('Submission ingestion error:', error.message);
    return res.status(500).json({ error: 'Your submission could not be saved. Please try again or call the clinic.' });
  }
};
