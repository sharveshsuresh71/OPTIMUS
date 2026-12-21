/* OPTIMUS v2 features: built on OptimusCore. Pure logic, testable in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.OptimusFeatures = factory(root.OptimusCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  // Note lifecycle, following the Obsidian-Templates folder convention.
  const STAGES = { fleeting: '1_Fleeting', literature: '2_Literature', permanent: '3_Permanent' };

  // Zettelkasten IDs: yyyymmddhhmm prefix, like the zk-prefixer core plugin.
  function zkId(now = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}`;
  }

  function withZkPrefix(title, now) { return `${zkId(now)} ${title}`; }

  function stageOf(id) {
    const folder = C.folderOf(id).split('/')[0];
    for (const [k, v] of Object.entries(STAGES)) if (folder === v) return k;
    return null;
  }

  function moveToStage(id, stage, notes) {
    const target = STAGES[stage];
    if (!target || !notes[id]) return null;
    const base = C.baseName(id);
    const next = `${target}/${base}`;
    if (notes[next]) return null;
    return next;
  }

  // Obsidian-Templates style "structure" views, expressed as queries over the index.
  function smartViews(index) {
    const all = Object.values(index);
    const hasTag = (n, t) => n.tags.includes(t);
    const hasLead = (n) => {
      const first = n.body.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      return Boolean(n.data.lead) || Boolean(first && first.length > 20);
    };
    const views = [
      { name: 'Orphans to be integrated', ids: all.filter((n) => !n.backlinks.length && !n.outgoing.length).map((n) => n.id) },
      { name: 'Notes without lead', ids: all.filter((n) => !hasLead(n)).map((n) => n.id) },
      { name: 'Notes without timestamps', ids: all.filter((n) => !n.data.created).map((n) => n.id) },
      { name: 'Notes without tags', ids: all.filter((n) => !n.tags.length).map((n) => n.id) },
      { name: 'Notes without TYPE tag', ids: all.filter((n) => !n.tags.some((t) => t.startsWith('type/')) && !n.data.type).map((n) => n.id) },
      { name: 'Notes without THEME tag', ids: all.filter((n) => !n.tags.some((t) => t.startsWith('theme/'))).map((n) => n.id) },
      { name: 'Fleeting notes to be processed', ids: all.filter((n) => stageOf(n.id) === 'fleeting').map((n) => n.id) },
      { name: 'Literature notes to be processed', ids: all.filter((n) => stageOf(n.id) === 'literature').map((n) => n.id) },
      { name: 'Permanent notes with unresolved links', ids: all.filter((n) => stageOf(n.id) === 'permanent' && n.unresolved.length).map((n) => n.id) },
      { name: 'Permanent notes never modified', ids: all.filter((n) => stageOf(n.id) === 'permanent' && n.data.modified && n.data.modified === n.data.created).map((n) => n.id) },
    ];
    return views.map((v) => ({ ...v, ids: v.ids.sort() }));
  }

  // Bases-style query: space-separated filters, all must match.
  // Supported: tag:x  folder:x  prop:key=value  has:lead  has:links  title:text  text:word
  function query(index, expr) {
    const filters = expr.trim().split(/\s+/).filter(Boolean);
    return Object.values(index).filter((n) => filters.every((f) => matchFilter(n, f))).map((n) => n.id).sort();
  }

  function matchFilter(n, f) {
    const i = f.indexOf(':');
    if (i < 0) return n.title.toLowerCase().includes(f.toLowerCase());
    const key = f.slice(0, i).toLowerCase(), val = f.slice(i + 1).toLowerCase();
    switch (key) {
      case 'tag': return n.tags.some((t) => t === val || t.startsWith(val + '/'));
      case 'folder': return n.folder.toLowerCase().startsWith(val);
      case 'title': return n.title.toLowerCase().includes(val);
      case 'text': return n.body.toLowerCase().includes(val);
      case 'has': return val === 'links' ? n.outgoing.length > 0 : val === 'lead' ? /\S/.test(n.body.split('\n')[0] || '') : Boolean(n.data[val]);
      case 'prop': {
        const [k, v] = val.split('=');
        const pv = n.data[k];
        return pv !== undefined && (v === undefined || String(Array.isArray(pv) ? pv.join(',') : pv).toLowerCase() === v);
      }
      default: return false;
    }
  }

  // Near-duplicate detection (wiki-dedup idea): title match or high word overlap in body.
  function findDuplicates(index, threshold = 0.8) {
    const all = Object.values(index);
    const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 3));
    const pairs = [];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const ta = a.title.toLowerCase(), tb = b.title.toLowerCase();
      if (ta === tb) { pairs.push({ a: a.id, b: b.id, score: 1, reason: 'same title' }); continue; }
      const wa = words(a.body), wb = words(b.body);
      if (wa.size < 8 || wb.size < 8) continue;
      let inter = 0;
      for (const w of wa) if (wb.has(w)) inter++;
      const jacc = inter / (wa.size + wb.size - inter);
      if (jacc >= threshold) pairs.push({ a: a.id, b: b.id, score: +jacc.toFixed(2), reason: 'similar content' });
    }
    return pairs.sort((x, y) => y.score - x.score);
  }

  // Tag taxonomy: nested tags (a/b/c) and rename/merge across the vault.
  function tagTree(index) {
    const tree = {};
    for (const [tag, count] of C.allTags(index)) {
      let node = tree;
      for (const part of tag.split('/')) {
        node[part] = node[part] || { _count: 0, _children: {} };
        node[part]._count += count;
        node = node[part]._children;
      }
    }
    return tree;
  }

  function renameTag(notes, from, to) {
    const f = from.replace(/^#/, '').toLowerCase(), t = to.replace(/^#/, '').toLowerCase();
    let changed = 0;
    for (const n of Object.values(notes)) {
      const before = n.content;
      const { data, body } = C.parseFrontmatter(n.content);
      if (Array.isArray(data.tags)) data.tags = data.tags.map((x) => (x.toLowerCase() === f ? t : x));
      const newBody = body.replace(new RegExp(`(^|[\\s(])#${escapeRe(f)}(?=$|[\\s),.!?])`, 'gi'), `$1#${t}`);
      n.content = C.stringifyFrontmatter(data) + newBody;
      if (n.content !== before) changed++;
    }
    return changed;
  }

  // AI-ready context pack (wiki-context-pack idea): concatenate notes with stable headers.
  function contextPack(index, ids, maxChars = 60000) {
    const parts = [`# Context pack`, `Notes: ${ids.length}`, ''];
    let size = 0;
    const included = [];
    for (const id of ids) {
      const n = index[id];
      if (!n) continue;
      const chunk = `\n## [${n.id}]\nTags: ${n.tags.join(', ') || '-'}\nLinks to: ${n.outgoing.join(', ') || '-'}\n\n${n.body.trim()}\n`;
      if (size + chunk.length > maxChars) break;
      size += chunk.length; parts.push(chunk); included.push(id);
    }
    return { text: parts.join('\n'), included, skipped: ids.length - included.length };
  }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // Simple plugin registry: plugins register commands and hooks on save.
  function createPluginHost() {
    const commands = [], hooks = { save: [] };
    return {
      registerCommand(label, run) { commands.push([label, run]); },
      onSave(fn) { hooks.save.push(fn); },
      commands: () => commands.slice(),
      runSave(notes) { hooks.save.forEach((fn) => fn(notes)); },
    };
  }

  return { STAGES, zkId, withZkPrefix, stageOf, moveToStage, smartViews, query, findDuplicates, tagTree, renameTag, contextPack, createPluginHost };
});
