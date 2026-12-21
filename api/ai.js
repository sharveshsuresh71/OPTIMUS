/* POST /api/ai  { prompt, context? }  ->  { text }
   Calls Gemini with the key from the GEMINI_API_KEY environment variable. The key never reaches the browser. */
'use strict';
const { validateAsk, buildGeminiBody, parseGeminiResponse, originAllowed, siteOf, rateLimit } = require('./lib.js');

const limits = new Map();

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const site = siteOf(req);
  if (!originAllowed(req.headers.origin, site.host, site.proto, process.env.ALLOWED_ORIGINS)) return res.status(403).json({ error: 'Request must come from this site.' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const rl = rateLimit(limits, ip, { max: 20, windowMs: 60000 });
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
  if (!rl.ok) return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'Server is missing GEMINI_API_KEY.' });

  const v = validateAsk(req.body);
  if (!v.ok) return res.status(400).json({ error: v.error });

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(buildGeminiBody(v)),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      return res.status(502).json({ error: `Gemini error ${r.status}: ${(json.error && json.error.message) || 'unknown'}` });
    }
    return res.status(200).json({ text: parseGeminiResponse(json), model: MODEL });
  } catch (e) {
    return res.status(502).json({ error: e.message || 'Could not reach Gemini.' });
  }
};
