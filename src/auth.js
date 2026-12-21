/* OPTIMUS local sign-in. Keeps a name and a passcode on this device only (PBKDF2-SHA256 hash).
   This is NOT cloud accounts: anyone with access to this browser profile can reach the stored hash. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OptimusAuth = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const KEY = 'optimus.account';
  const ITER = 210000;
  const enc = new TextEncoder();
  const subtle = () => (typeof crypto !== 'undefined' && crypto.subtle) || null;

  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function derive(passcode, salt) {
    const key = await subtle().importKey('raw', enc.encode(passcode), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle().deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256);
    return new Uint8Array(bits);
  }

  function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  }

  // Create the account on this device. Returns the stored record (without the passcode).
  async function createAccount(name, passcode, storage) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Enter a name');
    if (String(passcode || '').length < 6) throw new Error('Passcode must be at least 6 characters');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derive(passcode, salt);
    const record = { name: cleanName, salt: b64(salt), hash: b64(hash), iter: ITER, created: Date.now() };
    storage.setItem(KEY, JSON.stringify(record));
    return { name: record.name, created: record.created };
  }

  function account(storage) {
    try { const r = JSON.parse(storage.getItem(KEY)); return r && r.hash ? r : null; } catch (_) { return null; }
  }

  // Back-off after repeated wrong passcodes: 5 free tries, then 30 s, doubling, capped at 15 min.
  const ATTEMPTS_KEY = 'optimus.attempts';
  const FREE_TRIES = 5;
  function lockState(storage, now = Date.now()) {
    let a = { fails: 0, until: 0 };
    try { a = { ...a, ...JSON.parse(storage.getItem(ATTEMPTS_KEY)) }; } catch (_) {}
    return { locked: now < a.until, waitMs: Math.max(0, a.until - now), fails: a.fails };
  }
  function recordFailure(storage, now = Date.now()) {
    const { fails } = lockState(storage, now);
    const n = fails + 1;
    const wait = n < FREE_TRIES ? 0 : Math.min(15 * 60000, 30000 * 2 ** (n - FREE_TRIES));
    storage.setItem(ATTEMPTS_KEY, JSON.stringify({ fails: n, until: now + wait }));
    return { fails: n, waitMs: wait };
  }
  function clearFailures(storage) { storage.removeItem(ATTEMPTS_KEY); }

  async function signIn(passcode, storage, now = Date.now()) {
    const rec = account(storage);
    if (!rec) throw new Error('No account on this device yet');
    const gate = lockState(storage, now);
    if (gate.locked) throw new Error(`Too many attempts. Try again in ${Math.ceil(gate.waitMs / 1000)} s`);
    const hash = await derive(passcode, unb64(rec.salt));
    if (!constantTimeEqual(hash, unb64(rec.hash))) {
      recordFailure(storage, now);
      throw new Error('Wrong passcode');
    }
    clearFailures(storage);
    storage.setItem('optimus.session', JSON.stringify({ name: rec.name, at: now }));
    return { name: rec.name };
  }

  function session(storage) {
    try { const s = JSON.parse(storage.getItem('optimus.session')); return s && s.name ? s : null; } catch (_) { return null; }
  }

  function signOut(storage) { storage.removeItem('optimus.session'); }

  return { createAccount, account, signIn, session, signOut, constantTimeEqual, lockState, recordFailure, clearFailures };
});
