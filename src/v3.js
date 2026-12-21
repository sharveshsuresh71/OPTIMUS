/* OPTIMUS v3 logic: typed properties, attachments/embeds, search index, version history. Pure, testable. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OptimusV3 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Default property types, taken from kepano-obsidian .obsidian/types.json.
  const TYPE_DEFAULTS = {
    aliases: 'aliases', cssclasses: 'multitext', tags: 'tags', categories: 'multitext',
    created: 'date', genre: 'multitext', director: 'multitext', last: 'date', date: 'date',
    topics: 'multitext', rating: 'number', year: 'number', coordinates: 'multitext',
    model: 'text', lotsqft: 'number', isbn13: 'number', isbn: 'number', ingredients: 'multitext',
    imdbId: 'text', system: 'text', sqft: 'number', speaker: 'multitext', season: 'number',
  };
  const PROPERTY_TYPES = ['text', 'number', 'date', 'checkbox', 'multitext', 'aliases', 'tags'];

  function typeFor(key, types) {
    return (types && types[key]) || TYPE_DEFAULTS[key] || 'text';
  }

  // Turn a raw frontmatter value into a typed value. Returns { value, ok }.
  function parseTyped(raw, type) {
    switch (type) {
      case 'number': {
        if (raw === '' || raw == null) return { value: '', ok: true };
        const n = Number(Array.isArray(raw) ? raw[0] : raw);
        return Number.isFinite(n) ? { value: n, ok: true } : { value: raw, ok: false };
      }
      case 'date': {
        const s = String(Array.isArray(raw) ? raw[0] || '' : raw);
        return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { value: s, ok: true } : { value: s, ok: s === '' };
      }
      case 'checkbox': {
        const s = String(Array.isArray(raw) ? raw[0] || '' : raw).toLowerCase();
        return { value: s === 'true' || s === 'yes' || s === '1', ok: true };
      }
      case 'multitext': case 'aliases': case 'tags':
        return { value: Array.isArray(raw) ? raw : raw ? [String(raw)] : [], ok: true };
      default:
        return { value: Array.isArray(raw) ? raw.join(', ') : String(raw ?? ''), ok: true };
    }
  }

  // Format a typed value back to frontmatter text.
  function formatTyped(value, type) {
    if (type === 'checkbox') return value ? 'true' : 'false';
    if (Array.isArray(value)) return value.join(', ');
    return value === undefined || value === null ? '' : String(value);
  }

  // Set one property in a note's raw content, keeping its body. Returns the new content.
  function setProperty(content, key, value, type, parse) {
    const { data, body } = parse(content);
    data[key] = type === 'checkbox' || type === 'number' || type === 'date' || type === 'text' ? formatTyped(value, type)
      : Array.isArray(value) ? value : formatTyped(value, type);
    return stringifyFm(data) + body;
  }

  function stringifyFm(data) {
    const keys = Object.keys(data || {});
    if (!keys.length) return '';
    const lines = ['---'];
    for (const k of keys) {
      const v = data[k];
      lines.push(Array.isArray(v) ? `${k}: [${v.join(', ')}]` : `${k}: ${v}`);
    }
    lines.push('---', '');
    return lines.join('\n');
  }

  /* ---------- Attachments and embeds ---------- */
  const EXT_KIND = {
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', bmp: 'image',
    mp3: 'audio', m4a: 'audio', wav: 'audio', ogg: 'audio', flac: 'audio', aac: 'audio',
    mp4: 'video', mov: 'video', webm: 'video',
    pdf: 'pdf',
  };
  const MIME = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac',
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', pdf: 'application/pdf',
  };

  function extOf(name) { const m = /\.([A-Za-z0-9]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }
  function attachmentKind(name) { return EXT_KIND[extOf(name)] || null; }
  function mimeOf(name) { return MIME[extOf(name)] || 'application/octet-stream'; }

  // Find ![[target]] embeds in a body. Returns [{ target, kind: 'note'|'image'|'audio'|'video'|'pdf'|'file' }].
  function parseEmbeds(body) {
    const out = [];
    const re = /!\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;
    let m;
    while ((m = re.exec(body))) {
      const t = m[1].trim();
      out.push({ target: t, kind: attachmentKind(t) || 'note' });
    }
    return out;
  }

  /* ---------- Search index: inverted index, prefix + fuzzy match, ranking ---------- */
  function tokenize(s) {
    return (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((t) => t.length >= 2);
  }

  function levenshtein(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = cur[0];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        best = Math.min(best, cur[j]);
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  // index: buildIndex() output. modified: { id: epochMs }. Returns a search structure.
  function buildSearchIndex(index, modified = {}) {
    const postings = {};   // term -> { id: weight }
    const docs = {};       // id -> { title, backlinks, modified, body }
    for (const n of Object.values(index)) {
      const weights = {};
      const add = (text, w) => { for (const t of tokenize(text)) weights[t] = (weights[t] || 0) + w; };
      add(n.title, 3);
      add(n.tags.join(' '), 2);
      add(n.body, 1);
      for (const [t, w] of Object.entries(weights)) (postings[t] = postings[t] || {})[n.id] = w;
      docs[n.id] = { title: n.title, backlinks: n.backlinks.length, modified: modified[n.id] || 0, body: n.body };
    }
    return { postings, docs, N: Object.keys(docs).length };
  }

  // Score each doc. Exact term 1.0, prefix 0.8, fuzzy (edit distance 1, term length >= 5) 0.6.
  function searchIndex(sidx, query, { limit = 30, now = Date.now() } = {}) {
    const qterms = tokenize(query);
    if (!qterms.length) return [];
    const scores = {};
    const matchedTerms = {};
    for (const q of qterms) {
      const candidates = [];
      for (const term of Object.keys(sidx.postings)) {
        if (term === q) candidates.push([term, 1.0]);
        else if (term.startsWith(q)) candidates.push([term, 0.8]);
        else if (q.length >= 5 && levenshtein(q, term, 1) <= 1) candidates.push([term, 0.6]);
      }
      for (const [term, factor] of candidates) {
        const post = sidx.postings[term];
        const idf = Math.log(1 + sidx.N / Object.keys(post).length);
        for (const [id, w] of Object.entries(post)) {
          scores[id] = (scores[id] || 0) + factor * w * idf;
          (matchedTerms[id] = matchedTerms[id] || new Set()).add(q);
        }
      }
    }
    const day = 86400000;
    const results = [];
    for (const [id, base] of Object.entries(scores)) {
      // Only keep docs that match every query term (exactly or fuzzily).
      if (matchedTerms[id].size < new Set(qterms).size) continue;
      const d = sidx.docs[id];
      const linkBoost = 1 + 0.15 * Math.min(d.backlinks, 10);
      const ageDays = d.modified ? Math.max(0, (now - d.modified) / day) : 365;
      const recency = 0.7 + 0.3 / (1 + ageDays / 30);
      results.push({ id, title: d.title, score: +(base * linkBoost * recency).toFixed(3), snippet: snippetFor(d.body, qterms) });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  function snippetFor(body, qterms) {
    const lower = body.toLowerCase();
    let pos = -1;
    for (const q of qterms) { pos = lower.indexOf(q); if (pos >= 0) break; }
    if (pos < 0) return body.replace(/\s+/g, ' ').slice(0, 120);
    const s = Math.max(0, pos - 40);
    return (s ? '…' : '') + body.slice(s, pos + 100).replace(/\s+/g, ' ').trim() + '…';
  }

  /* ---------- Version history ---------- */
  // Call with the content being REPLACED. Keeps a snapshot at most every `gap` ms, capped at `max`.
  function pushSnapshot(list, oldContent, now, { gap = 30000, max = 50 } = {}) {
    const out = (list || []).slice();
    if (oldContent == null || oldContent === '') return out;
    const last = out[out.length - 1];
    if (last && last.content === oldContent) return out;
    if (last && now - last.at < gap) return out;
    out.push({ at: now, content: oldContent });
    return out.slice(-max);
  }

  return {
    TYPE_DEFAULTS, PROPERTY_TYPES, typeFor, parseTyped, formatTyped, setProperty, stringifyFm,
    attachmentKind, mimeOf, parseEmbeds, tokenize, levenshtein, buildSearchIndex, searchIndex, pushSnapshot,
  };
});
