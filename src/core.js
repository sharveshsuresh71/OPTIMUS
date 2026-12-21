/* OPTIMUS core: pure logic (no DOM). Works in browser and Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OptimusCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const pad = (n) => String(n).padStart(2, '0');

  function baseName(id) {
    const parts = id.split('/');
    return parts[parts.length - 1];
  }

  function folderOf(id) {
    const i = id.lastIndexOf('/');
    return i === -1 ? '' : id.slice(0, i);
  }

  /* ---------- Frontmatter (YAML subset: scalars, [lists], "- item" lists) ---------- */
  function parseFrontmatter(text) {
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
    if (!m) return { data: {}, body: text };
    const data = {};
    let key = null;
    for (const raw of m[1].split(/\r?\n/)) {
      const list = /^\s*-\s+(.*)$/.exec(raw);
      if (list && key) {
        if (!Array.isArray(data[key])) data[key] = [];
        data[key].push(stripQuotes(list[1].trim()));
        continue;
      }
      const kv = /^([A-Za-z0-9_\- ]+):\s*(.*)$/.exec(raw);
      if (kv) {
        key = kv[1].trim();
        const v = kv[2].trim();
        if (v === '') data[key] = [];
        else if (v.startsWith('[') && v.endsWith(']')) {
          data[key] = v.slice(1, -1).split(',').map((s) => stripQuotes(s.trim())).filter(Boolean);
        } else data[key] = stripQuotes(v);
      }
    }
    return { data, body: text.slice(m[0].length) };
  }

  function stripQuotes(s) {
    return s.replace(/^(["'])(.*)\1$/, '$2');
  }

  function stringifyFrontmatter(data) {
    const keys = Object.keys(data || {});
    if (!keys.length) return '';
    const lines = ['---'];
    for (const k of keys) {
      const v = data[k];
      if (Array.isArray(v)) lines.push(`${k}: [${v.join(', ')}]`);
      else lines.push(`${k}: ${v}`);
    }
    lines.push('---', '');
    return lines.join('\n');
  }

  /* ---------- Link / tag extraction ---------- */
  function stripCode(body) {
    return body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  }

  function extractLinks(body) {
    const out = [];
    const re = /\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;
    let m;
    const text = stripCode(body);
    while ((m = re.exec(text))) {
      const t = m[1].trim();
      // Attachments (images, audio, PDF, video) are not note links.
      if (!/\.(png|jpe?g|gif|webp|svg|bmp|mp3|m4a|wav|ogg|flac|aac|mp4|mov|webm|pdf)$/i.test(t)) out.push(t);
    }
    return out;
  }

  function extractTags(body) {
    const tags = new Set();
    const re = /(^|[\s(])#([A-Za-z][\w\-/]*)/g;
    let m;
    const text = stripCode(body);
    while ((m = re.exec(text))) tags.add(m[2].toLowerCase());
    return [...tags];
  }

  /* ---------- Vault index ---------- */
  // notes: { [id]: { id, content, created, modified } }
  function resolveLink(target, notes) {
    const t = target.toLowerCase();
    if (notes[target]) return target;
    const ids = Object.keys(notes);
    const exactPath = ids.find((id) => id.toLowerCase() === t || id.toLowerCase() === t + '.md');
    if (exactPath) return exactPath;
    const byName = ids.filter((id) => baseName(id).toLowerCase() === baseName(t).toLowerCase());
    return byName.length ? byName.sort((a, b) => a.length - b.length)[0] : null;
  }

  function buildIndex(notes) {
    const index = {};
    for (const id of Object.keys(notes)) {
      const { data, body } = parseFrontmatter(notes[id].content);
      index[id] = {
        id,
        title: baseName(id),
        folder: folderOf(id),
        data,
        body,
        tags: extractTags(body).concat(toArr(data.tags).map((t) => t.replace(/^#/, '').toLowerCase())),
        outgoing: [],
        unresolved: [],
        backlinks: [],
      };
    }
    for (const id of Object.keys(index)) {
      const seen = new Set();
      for (const target of extractLinks(index[id].body)) {
        const r = resolveLink(target, notes);
        if (r && r !== id) {
          if (!seen.has(r)) { seen.add(r); index[id].outgoing.push(r); index[r].backlinks.push(id); }
        } else if (!r) index[id].unresolved.push(target);
      }
      index[id].tags = [...new Set(index[id].tags)];
    }
    return index;
  }

  function toArr(v) { return Array.isArray(v) ? v : v ? [v] : []; }

  function allTags(index) {
    const counts = {};
    for (const n of Object.values(index)) for (const t of n.tags) counts[t] = (counts[t] || 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  /* ---------- Templates ---------- */
  function applyTemplate(tpl, vars) {
    const now = vars.now || new Date();
    const map = {
      title: vars.title || '',
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      datetime: '',
    };
    map.datetime = `${map.date} ${map.time}`;
    return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (k in map ? map[k] : `{{${k}}}`));
  }

  /* ---------- Search ---------- */
  function search(index, query, limit = 30) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const terms = q.split(/\s+/);
    const results = [];
    for (const n of Object.values(index)) {
      const title = n.title.toLowerCase();
      const body = n.body.toLowerCase();
      let score = 0;
      for (const t of terms) {
        if (title.includes(t)) score += title === t ? 10 : 5;
        const hits = body.split(t).length - 1;
        score += Math.min(hits, 5);
        if (n.tags.includes(t.replace(/^#/, ''))) score += 4;
      }
      if (score > 0) {
        const pos = body.indexOf(terms[0]);
        results.push({ id: n.id, title: n.title, score, snippet: pos >= 0 ? snippetAt(n.body, pos) : '' });
      }
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  function snippetAt(text, pos) {
    const s = Math.max(0, pos - 50);
    return (s > 0 ? '…' : '') + text.slice(s, pos + 110).replace(/\s+/g, ' ').trim() + '…';
  }

  /* ---------- Link suggestions (cross-linker) ---------- */
  function suggestLinks(id, index) {
    const note = index[id];
    if (!note) return [];
    const body = stripCode(note.body).toLowerCase();
    const out = [];
    for (const other of Object.values(index)) {
      if (other.id === id || note.outgoing.includes(other.id)) continue;
      const t = other.title.toLowerCase();
      if (t.length < 3) continue;
      const re = new RegExp(`(^|[^\\w])${escapeRe(t)}([^\\w]|$)`);
      if (re.test(body)) out.push({ id: other.id, title: other.title });
    }
    return out;
  }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* ---------- Vault health (wiki-lint style) ---------- */
  function health(index) {
    const notes = Object.values(index);
    const orphans = notes.filter((n) => n.backlinks.length === 0 && n.outgoing.length === 0).map((n) => n.id);
    const unresolved = [];
    for (const n of notes) for (const u of n.unresolved) unresolved.push({ from: n.id, target: u });
    const noTags = notes.filter((n) => n.tags.length === 0).map((n) => n.id);
    const noTitleLead = notes.filter((n) => !n.data.created && !/^\s*#\s/m.test(n.body)).map((n) => n.id);
    const words = notes.reduce((s, n) => s + n.body.split(/\s+/).filter(Boolean).length, 0);
    const links = notes.reduce((s, n) => s + n.outgoing.length, 0);
    const density = notes.length ? +(links / notes.length).toFixed(2) : 0;
    const score = Math.max(0, 100 - orphans.length * 3 - unresolved.length * 4 - noTags.length * 1);
    return { count: notes.length, words, links, density, orphans, unresolved, noTags, noHeading: noTitleLead, score: Math.min(100, score) };
  }

  /* ---------- Graph ---------- */
  function graphData(index, tagFilter) {
    const ids = Object.keys(index).filter((id) => !tagFilter || index[id].tags.includes(tagFilter));
    const set = new Set(ids);
    const edges = [];
    for (const id of ids) for (const o of index[id].outgoing) if (set.has(o)) edges.push({ source: id, target: o });
    return { nodes: ids.map((id) => ({ id, label: index[id].title, degree: index[id].backlinks.length + index[id].outgoing.length, tag: index[id].tags[0] || '' })), edges };
  }

  /* ---------- Markdown (safe: escapes HTML first) ---------- */
  function escHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s.replace(/!\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g, (_, t) => {
      const name = t.trim();
      const kind = /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name) ? 'image'
        : /\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(name) ? 'audio'
        : /\.(mp4|mov|webm)$/i.test(name) ? 'video'
        : /\.pdf$/i.test(name) ? 'pdf' : 'note';
      return `\u0001EMBED${kind}\u0001${name}\u0001`;
    });
    s = s.replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, t, alias) =>
      `<a class="wikilink" data-note="${escHtml(t.trim())}">${escHtml((alias || t).trim())}</a>`);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => /^(https?:|data:image|\/)/.test(src) ? `<img alt="${alt}" src="${src}">` : '');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => /^(https?:|mailto:|#)/.test(href) ? `<a href="${href}" target="_blank" rel="noopener">${t}</a>` : t);
    s = s.replace(/\[\^([^\]\s]+)\]/g, (_, id) => `<sup><a id="fnref-${id}" href="#fn-${id}">${id}</a></sup>`);
    s = s.replace(/==([^=]+)==/g, '<mark>$1</mark>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(])\*([^*]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[\s(])#([A-Za-z][\w\-/]*)/g, '$1<span class="tag">#$2</span>');
    s = s.replace(/\u0001EMBED(\w+)\u0001([^\u0001]+)\u0001/g, (_, kind, name) =>
      `<span class="embed" data-embed="${name}" data-kind="${kind}"></span>`);
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escHtml(codes[+i])}</code>`);
    return s;
  }

  function renderMarkdown(src) {
    const { body } = parseFrontmatter(src);
    const rawLines = escHtml(body).split('\n');
    // Footnotes: "[^id]: text" definitions are collected and rendered at the end.
    const footDefs = [];
    const lines = [];
    for (const l of rawLines) {
      const d = /^\[\^([^\]]+)\]:\s*(.*)$/.exec(l);
      if (d) footDefs.push({ id: d[1], text: d[2] }); else lines.push(l);
    }
    // undo escaping for the "> " and "- " markers handled below; escaped text is safe to re-process
    const out = [];
    let inCode = false, codeBuf = [], para = [], list = null;
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
    const flushList = () => { if (list) { out.push(`<${list.type}>${list.items.join('')}</${list.type}>`); list = null; } };
    let tbl = [];
    const flushTable = () => {
      if (!tbl.length) return;
      const rows = tbl.filter((r) => !/^\|?\s*:?-{2,}/.test(r));
      const cells = (r) => r.replace(/^\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).map((x) => x.trim().replace(/\\\|/g, '|'));
      const [head, ...body] = rows;
      out.push('<table>' + (head ? '<thead><tr>' + cells(head).map((h) => `<th>${inline(h)}</th>`).join('') + '</tr></thead>' : '')
        + '<tbody>' + body.map((r) => '<tr>' + cells(r).map((d) => `<td>${inline(d)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
      tbl = [];
    };
    for (const line of lines) {
      if (/^\s*\|.*\|\s*$/.test(line)) { flushPara(); flushList(); tbl.push(line.trim()); continue; }
      if (tbl.length) flushTable();
      if (/^```/.test(line)) {
        if (inCode) { out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`); codeBuf = []; inCode = false; }
        else { flushPara(); flushList(); inCode = true; }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }
      let m;
      if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flushPara(); flushList(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
      if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) { flushPara(); flushList(); out.push('<hr>'); continue; }
      if ((m = /^&gt;\s?(.*)$/.exec(line))) { flushPara(); flushList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
      if ((m = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line))) {
        flushPara();
        if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; }
        list.items.push(`<li class="task"><input type="checkbox" disabled ${m[1] !== ' ' ? 'checked' : ''}> ${inline(m[2])}</li>`);
        continue;
      }
      if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
        flushPara();
        if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; }
        list.items.push(`<li>${inline(m[1])}</li>`); continue;
      }
      if ((m = /^\s*\d+\.\s+(.*)$/.exec(line))) {
        flushPara();
        if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; }
        list.items.push(`<li>${inline(m[1])}</li>`); continue;
      }
      if (line.trim() === '') { flushPara(); flushList(); continue; }
      flushList();
      para.push(line);
    }
    if (inCode) out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`);
    flushTable();
    flushPara(); flushList();
    if (footDefs.length) {
      out.push('<section class="footnotes"><hr><ol>' + footDefs.map((f) =>
        `<li id="fn-${escHtml(f.id)}">${inline(f.text)} <a href="#fnref-${escHtml(f.id)}">↩</a></li>`).join('') + '</ol></section>');
    }
    return out.join('\n');
  }

  function outline(body) {
    return stripCode(body).split('\n').map((l) => /^(#{1,6})\s+(.*)$/.exec(l)).filter(Boolean)
      .map((m) => ({ level: m[1].length, text: m[2].trim() }));
  }

  return {
    parseFrontmatter, stringifyFrontmatter, extractLinks, extractTags, resolveLink,
    buildIndex, allTags, applyTemplate, search, suggestLinks, health, graphData,
    renderMarkdown, outline, baseName, folderOf, escHtml,
  };
});
