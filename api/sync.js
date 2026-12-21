/* GET /api/sync   -> { data, updatedAt }
   PUT /api/sync   <- { data }   stores the whole vault JSON in Neon (Postgres).
   Personal use: one shared SYNC_TOKEN (Bearer) guards it. Set DATABASE_URL and SYNC_TOKEN in Vercel. */
'use strict';
const { neon } = require('@neondatabase/serverless');
const { LIMITS, tokenOk, originAllowed, siteOf } = require('./lib.js');

let sqlPromise = null;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('Server is missing DATABASE_URL.');
  if (!sqlPromise) {
    const sql = neon(process.env.DATABASE_URL);
    sqlPromise = sql`create table if not exists vault_state (id text primary key, data jsonb not null, updated_at timestamptz not null default now())`
      .then(() => sql);
  }
  return sqlPromise;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // Same-site GETs often carry no Origin header. If one is present it must be allowed; the token is always required.
  const site = siteOf(req);
  if (req.headers.origin && !originAllowed(req.headers.origin, site.host, site.proto, process.env.ALLOWED_ORIGINS)) return res.status(403).json({ error: 'Request must come from this site.' });
  if (!tokenOk(req.headers.authorization, process.env.SYNC_TOKEN)) return res.status(401).json({ error: 'Unauthorized.' });
  try {
    const sql = await db();
    if (req.method === 'GET') {
      const rows = await sql`select data, updated_at from vault_state where id = 'default'`;
      if (!rows.length) return res.status(200).json({ data: null, updatedAt: null });
      return res.status(200).json({ data: rows[0].data, updatedAt: rows[0].updated_at });
    }
    if (req.method === 'PUT') {
      const body = JSON.stringify(req.body || {});
      if (body.length > LIMITS.sync) return res.status(413).json({ error: 'Vault is too large for one sync.' });
      if (!req.body || !req.body.data || typeof req.body.data !== 'object') return res.status(400).json({ error: 'Send { data: {...} }.' });
      await sql`insert into vault_state (id, data, updated_at) values ('default', ${JSON.stringify(req.body.data)}::jsonb, now())
        on conflict (id) do update set data = excluded.data, updated_at = now()`;
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Use GET or PUT.' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
