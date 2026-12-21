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

  async function signIn(passcode, storage) {
    const rec = account(storage);
    if (!rec) throw new Error('No account on this device yet');
    const hash = await derive(passcode, unb64(rec.salt));
    if (!constantTimeEqual(hash, unb64(rec.hash))) throw new Error('Wrong passcode');
    storage.setItem('optimus.session', JSON.stringify({ name: rec.name, at: Date.now() }));
    return { name: rec.name };
  }

  function session(storage) {
    try { const s = JSON.parse(storage.getItem('optimus.session')); return s && s.name ? s : null; } catch (_) { return null; }
  }

  function signOut(storage) { storage.removeItem('optimus.session'); }

  return { createAccount, account, signIn, session, signOut, constantTimeEqual };
});
