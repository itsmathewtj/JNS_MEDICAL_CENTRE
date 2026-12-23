import { neon } from '@neondatabase/serverless';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed.' });
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) return res.status(503).json({ error: 'Review service is not configured.' });
  try {
    const limit = Math.min(30, Math.max(1, Number(req.query?.limit) || 12));
    const items = await neon(url)`SELECT id, reviewer_name, rating, message, created_at FROM reviews WHERE status = 'Approved' ORDER BY created_at DESC LIMIT ${limit}`;
    return res.status(200).json({ items });
  } catch (error) {
    console.error('Public reviews could not be loaded:', error.message);
    return res.status(500).json({ error: 'Approved reviews could not be loaded.' });
  }
}
