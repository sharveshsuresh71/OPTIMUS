/* Browser client for OPTIMUS API routes (Vercel). Works only when the site is served over http(s). */
(function (root) {
  'use strict';
  const TOKEN_KEY = 'optimus.syncToken';
  const online = () => location.protocol.startsWith('http');

  async function call(path, opts = {}) {
    if (!online()) throw new Error('Cloud features need the site served from Vercel (not opened as a file).');
    const r = await fetch(path, opts);
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(json.error || `Request failed (${r.status})`);
    return json;
  }

  function token() { return localStorage.getItem(TOKEN_KEY) || ''; }
  function setToken(t) { localStorage.setItem(TOKEN_KEY, t.trim()); }

  const ask = (prompt, context) => call('/api/ai', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, context }),
  });

  const auth = () => ({ Authorization: 'Bearer ' + token() });

  const pull = () => call('/api/sync', { headers: auth() });
  const push = (data) => call('/api/sync', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', ...auth() },
    body: JSON.stringify({ data }),
  });

  root.OptimusCloud = { online, ask, pull, push, token, setToken };
})(typeof window !== 'undefined' ? window : globalThis);
