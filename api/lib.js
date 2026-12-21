/* Shared server helpers for OPTIMUS API routes. Pure: no network, no secrets. */
'use strict';
const crypto = require('crypto');

const LIMITS = { prompt: 2000, context: 12000, sync: 4 * 1024 * 1024 };

// Validate the body of an /api/ai request.
function validateAsk(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Send a JSON body with "prompt".' };
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const context = typeof body.context === 'string' ? body.context : '';
  if (!prompt) return { ok: false, error: 'prompt is required.' };
  if (prompt.length > LIMITS.prompt) return { ok: false, error: `prompt must be ${LIMITS.prompt} characters or fewer.` };
  if (context.length > LIMITS.context) return { ok: false, error: `context must be ${LIMITS.context} characters or fewer.` };
  return { ok: true, prompt, context };
}

const SYSTEM = 'You are the assistant inside OPTIMUS, a Markdown knowledge app. Give short, specific, actionable answers about the vault summary the user provides. Never invent note titles that are not in the summary. If the summary does not contain the answer, say so.';

// Build the Gemini generateContent request body.
function buildGeminiBody({ prompt, context }) {
  const userText = context ? `Vault summary:\n${context}\n\nQuestion: ${prompt}` : prompt;
  return {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: userText }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 800 },
  };
}

// Pull the text out of a Gemini response. Throws if the response has no text.
function parseGeminiResponse(json) {
  const parts = json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts;
  const text = Array.isArray(parts) ? parts.map((p) => p.text || '').join('').trim() : '';
  if (!text) {
    const reason = json && json.promptFeedback && json.promptFeedback.blockReason;
    throw new Error(reason ? `Gemini blocked the request (${reason}).` : 'Gemini returned no text.');
  }
  return text;
}

// Constant-time check of a bearer token.
function tokenOk(header, expected) {
  if (!expected || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Origin allow-list from ALLOWED_ORIGINS (comma-separated). A missing Origin header is refused.
function originAllowed(origin, allowedList) {
  if (typeof origin !== 'string' || !origin) return false;
  const list = (allowedList || '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.includes(origin);
}

// Fixed-window rate limiter. Pass a Map as the store. Serverless instances do not share memory,
// so for a hard limit across all instances use a shared store (for example Upstash Redis).
function rateLimit(store, key, { max = 20, windowMs = 60000, now = Date.now() } = {}) {
  const w = store.get(key);
  if (!w || now - w.start >= windowMs) { store.set(key, { start: now, count: 1 }); return { ok: true, remaining: max - 1 }; }
  w.count++;
  return { ok: w.count <= max, remaining: Math.max(0, max - w.count) };
}

module.exports = { originAllowed, rateLimit, validateAsk, buildGeminiBody, parseGeminiResponse, tokenOk, SYSTEM };
