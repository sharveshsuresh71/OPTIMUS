const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const L = require('../api/lib.js');
const A = require('../src/auth.js');

// ---- headers (vercel.json)
const cfg = JSON.parse(read('vercel.json'));
const h = Object.fromEntries(cfg.headers[0].headers.map((x) => [x.key, x.value]));
assert.ok(/max-age=(\d+)/.test(h['Strict-Transport-Security']) && +h['Strict-Transport-Security'].match(/max-age=(\d+)/)[1] >= 31536000, 'HSTS max-age at least one year');
assert.ok(h['Strict-Transport-Security'].includes('includeSubDomains'), 'HSTS includeSubDomains');
const csp = h['Content-Security-Policy'];
const directive = (name) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name + ' ')) || '');
assert.ok(directive('script-src') === "script-src 'self'", 'scripts only from this origin');
assert.ok(!csp.includes('unsafe-eval'), 'no eval');
assert.ok(directive('object-src').includes("'none'"), 'no plugins/objects');
assert.ok(csp.includes("frame-ancestors 'none'"), 'frame-ancestors set');
assert.ok(csp.includes("base-uri 'self'") && csp.includes("form-action 'self'"), 'base-uri and form-action restricted');
assert.strictEqual(h['X-Content-Type-Options'], 'nosniff');
assert.ok(h['Permissions-Policy'].includes('camera=()') && h['Permissions-Policy'].includes('microphone=()'));
assert.ok(h['Referrer-Policy']);

// ---- no inline script or inline event handlers in the page (strict CSP would block them)
const html = read('index.html');
const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)];
assert.strictEqual(inlineScripts.length, 0, 'no inline <script> blocks');
assert.ok(!/\son[a-z]+\s*=\s*["']/i.test(html), 'no inline on* handlers in HTML');
// every script/style referenced exists locally (no third-party script origins)
for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) assert.ok(!/^https?:/.test(m[1]) && fs.existsSync(path.join(root, m[1])), 'local script ' + m[1]);

// ---- API origin and rate limits
assert.strictEqual(L.originAllowed('https://app.vercel.app', 'app.vercel.app', 'https'), true, 'own site allowed by default');
assert.strictEqual(L.originAllowed('https://evil.example', 'app.vercel.app', 'https'), false, 'other site refused');
assert.strictEqual(L.originAllowed(undefined, 'app.vercel.app', 'https'), false, 'missing origin refused');
assert.strictEqual(L.originAllowed('http://app.vercel.app', 'app.vercel.app', 'https'), false, 'protocol must match');
assert.strictEqual(L.originAllowed('https://friend.example', 'app.vercel.app', 'https', 'https://friend.example'), true, 'optional extra origin');
const store = new Map();
const first = L.rateLimit(store, '1.2.3.4', { max: 2, windowMs: 1000, now: 0 });
assert.strictEqual(first.ok, true);
assert.strictEqual(L.rateLimit(store, '1.2.3.4', { max: 2, windowMs: 1000, now: 1 }).ok, true);
assert.strictEqual(L.rateLimit(store, '1.2.3.4', { max: 2, windowMs: 1000, now: 2 }).ok, false, 'third call in window refused');
assert.strictEqual(L.rateLimit(store, '1.2.3.4', { max: 2, windowMs: 1000, now: 1500 }).ok, true, 'window resets');

// ---- sign-in throttle (fake clock)
const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };
(async () => {
  const s = mem();
  await A.createAccount('Boss', 'secret1', s);
  let t = 0;
  for (let i = 0; i < 5; i++) await assert.rejects(A.signIn('nope-nope', s, t), /Wrong passcode/);
  await assert.rejects(A.signIn('secret1', s, t + 1000), /Too many attempts/, 'correct passcode still blocked during back-off');
  assert.strictEqual(A.lockState(s, t).fails, 5);
  const ok = await A.signIn('secret1', s, t + 31000);
  assert.strictEqual(ok.name, 'Boss', 'correct passcode works after back-off');
  assert.strictEqual(A.lockState(s, t + 31000).fails, 0, 'success clears failures');
  const f = A.recordFailure(mem(), 0);
  assert.strictEqual(f.waitMs, 0, 'first failures are free');
  console.log('security tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
