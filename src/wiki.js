/* OPTIMUS wiki maintenance, implemented from obsidian-wiki's skills:
   wiki-lint (health audit), wiki-dedup (identity scoring), tag-taxonomy (controlled tags). Pure logic. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OptimusWiki = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIFECYCLES = ['draft', 'reviewed', 'verified', 'disputed', 'archived'];
  const FRAMEWORK_REQUIRED = ['title', 'category', 'tags', 'sources', 'created', 'updated'];
  const STALE_DAYS = 90;
  const MAX_TAGS = 5;
  const SKIP_PREFIXES = ['_archives/', '_raw/', '_readouts/', '.obsidian/'];
  const SYSTEM_FILES = ['index', 'log', 'hot', '_insights'];

  const isSkipped = (id) => SKIP_PREFIXES.some((p) => id.startsWith(p));
  const isVisibility = (t) => t.startsWith('visibility/');
  const hasVal = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

  /* ---------- wiki-lint ---------- */
  function lint(index, { today = Date.now(), required = FRAMEWORK_REQUIRED } = {}) {
    const pages = Object.values(index).filter((n) => !isSkipped(n.id));
    const f = { orphans: [], broken: [], missingFrontmatter: [], untagged: [], overTagged: [], nonCanonicalTags: [],
      multipleVisibility: [], lifecycleInvalid: [], stale: [], notes: 0 };
    f.notes = pages.length;
    for (const n of pages) {
      const base = n.title.toLowerCase();
      if (!n.backlinks.length && !SYSTEM_FILES.includes(base)) f.orphans.push(n.id);
      for (const u of n.unresolved) f.broken.push({ from: n.id, target: u });

      const missing = required.filter((k) => {
        if (k === 'category') return !hasVal(n.data.category) && !n.folder;
        return !hasVal(n.data[k]);
      });
      if (missing.length) f.missingFrontmatter.push({ id: n.id, missing });

      const tags = n.tags.filter((t) => !isVisibility(t));
      if (!tags.length) f.untagged.push(n.id);
      if (tags.length > MAX_TAGS) f.overTagged.push({ id: n.id, count: tags.length });
      const bad = tags.filter((t) => normalizeTag(t) !== t);
      if (bad.length) f.nonCanonicalTags.push({ id: n.id, tags: bad });
      if (n.tags.filter(isVisibility).length > 1) f.multipleVisibility.push(n.id);

      const life = n.data.lifecycle;
      if (life !== undefined && !LIFECYCLES.includes(String(life))) f.lifecycleInvalid.push({ id: n.id, value: life });

      const updated = Date.parse(n.data.updated);
      if (Number.isFinite(updated)) {
        const days = Math.floor((today - updated) / 86400000);
        if (days > STALE_DAYS) f.stale.push({ id: n.id, days, lifecycle: life || null, louder: life === 'verified' });
      }
    }
    f.stale.sort((a, b) => Number(b.louder) - Number(a.louder) || b.days - a.days);
    return f;
  }

  function lintReport(f) {
    const lines = [`# Wiki lint`, '', `Pages checked: ${f.notes}`, ''];
    const section = (title, items, fmt) => {
      lines.push(`## ${title} (${items.length})`);
      items.slice(0, 50).forEach((x) => lines.push('- ' + fmt(x)));
      if (!items.length) lines.push('- none');
      lines.push('');
    };
    section('Orphaned pages', f.orphans, (id) => id);
    section('Broken wikilinks', f.broken, (b) => `${b.from} → [[${b.target}]]`);
    section('Missing frontmatter', f.missingFrontmatter, (m) => `${m.id}: ${m.missing.join(', ')}`);
    section('Untagged pages', f.untagged, (id) => id);
    section('Over the 5-tag limit', f.overTagged, (o) => `${o.id} (${o.count} tags)`);
    section('Tags not lowercase/hyphenated', f.nonCanonicalTags, (t) => `${t.id}: ${t.tags.join(', ')}`);
    section('Invalid lifecycle', f.lifecycleInvalid, (l) => `${l.id}: ${l.value}`);
    section('Stale (over 90 days)', f.stale, (s) => `${s.id}: ${s.days} days${s.louder ? ' ⚠ verified' : ''}`);
    return lines.join('\n');
  }

  /* ---------- wiki-dedup: identity scoring per the skill's signal table ---------- */
  function tokens(s) { return s.toLowerCase().split(/[\s\-_.,:;!?()/]+/).filter(Boolean); }

  function levenshtein(a, b) {
    const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let prev = dp[0]; dp[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = dp[j];
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return dp[b.length];
  }

  function pageTitle(n) { return String(n.data.title || n.title); }
  function pageAliases(n) { const a = n.data.aliases; return Array.isArray(a) ? a : a ? [a] : []; }

  // Composite title score (max 0.65 from text, + 0.65 alias bonus), then semantic points. Clamped to 1.
  function dedupScore(a, b) {
    const ta = pageTitle(a).toLowerCase(), tb = pageTitle(b).toLowerCase();
    const wa = new Set(tokens(ta)), wb = new Set(tokens(tb));
    let inter = 0; for (const w of wa) if (wb.has(w)) inter++;
    const union = wa.size + wb.size - inter;
    const jaccard = union ? inter / union : 0;
    const edit = 1 - levenshtein(ta, tb) / Math.max(ta.length, tb.length, 1);
    const substring = ta.length && tb.length && (ta.includes(tb) || tb.includes(ta)) ? 0.5 : 0;
    const textScore = Math.min(Math.max(jaccard * 0.65, edit * 0.40, substring), 0.65);
    const aliasHit = pageAliases(a).some((x) => x.toLowerCase() === tb) || pageAliases(b).some((x) => x.toLowerCase() === ta);
    const alias = aliasHit ? 0.65 : 0;

    let semantic = 0;
    if (a.folder && a.folder === b.folder) semantic += 0.10;
    const shared = a.tags.filter((t) => b.tags.includes(t)).length;
    if (shared >= 3) semantic += 0.15; else if (shared >= 2) semantic += 0.05;
    if (a.tags[0] && a.tags[0] === b.tags[0]) semantic += 0.05;

    return Math.min(1, textScore + alias + semantic);
  }

  function confidence(score) {
    if (score >= 0.90) return 'HIGH';
    if (score >= 0.75) return 'MEDIUM';
    return null;
  }

  // Audit mode only: returns candidate pairs. Never merges.
  function dedupCandidates(index) {
    const pages = Object.values(index).filter((n) => !isSkipped(n.id) && !SYSTEM_FILES.includes(n.title.toLowerCase()));
    if (pages.length < 10) return { skipped: 'vault too small to have meaningful duplicates', pairs: [] };
    const pairs = [];
    for (let i = 0; i < pages.length; i++) for (let j = i + 1; j < pages.length; j++) {
      const score = dedupScore(pages[i], pages[j]);
      const label = confidence(score);
      if (label) pairs.push({ a: pages[i].id, b: pages[j].id, score: +score.toFixed(2), confidence: label });
    }
    return { pairs: pairs.sort((x, y) => y.score - x.score) };
  }

  /* ---------- tag-taxonomy ---------- */
  function normalizeTag(t) {
    if (isVisibility(t)) return t;
    return t.trim().toLowerCase().replace(/[\s_]+/g, '-');
  }

  // Accepts lines like "nextjs -> react" (or →), and "canonical: a, b, c" to declare canonical tags.
  function parseTaxonomy(text) {
    const canonical = new Set(), aliases = {};
    for (const raw of text.split('\n')) {
      const line = raw.replace(/^[-*]\s*/, '').replace(/`/g, '').trim();
      let m = /^(.+?)\s*(?:->|→)\s*(.+)$/.exec(line);
      if (m) { aliases[normalizeTag(m[1])] = normalizeTag(m[2]); canonical.add(normalizeTag(m[2])); continue; }
      m = /^canonical\s*:\s*(.+)$/i.exec(line);
      if (m) m[1].split(',').map((s) => normalizeTag(s)).filter(Boolean).forEach((t) => canonical.add(t));
    }
    return { canonical: [...canonical], aliases };
  }

  function applyTaxonomy(tags, taxonomy) {
    const out = [], unknown = [];
    for (const raw of tags) {
      if (isVisibility(raw)) { out.push(raw); continue; }
      let t = normalizeTag(raw);
      t = taxonomy.aliases[t] || t;
      if (!out.includes(t)) out.push(t);
      if (taxonomy.canonical.length && !taxonomy.canonical.includes(t)) unknown.push(t);
    }
    const domain = out.filter((t) => !isVisibility(t));
    const vis = out.filter(isVisibility);
    const suggestDrop = domain.length > MAX_TAGS ? domain.slice(MAX_TAGS) : [];
    return { tags: [...domain.slice(0, MAX_TAGS), ...vis], unknown: [...new Set(unknown)], suggestDrop };
  }

  return { LIFECYCLES, FRAMEWORK_REQUIRED, STALE_DAYS, MAX_TAGS, lint, lintReport, dedupScore, confidence,
    dedupCandidates, normalizeTag, parseTaxonomy, applyTaxonomy, levenshtein };
});
