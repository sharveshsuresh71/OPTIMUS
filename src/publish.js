/* OPTIMUS publishing: static site files and table views. Pure logic. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.OptimusPublish = factory(root.OptimusCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const PRIVATE_TAGS = ['visibility/internal', 'visibility/pii'];

  const CSS = `body{font:16px/1.7 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 18px;color:#1d1d23}
a{color:#5a3ee6}a.missing{color:#c33}nav{margin-bottom:24px;font-size:14px}
pre{background:#f4f4f8;padding:12px;border-radius:8px;overflow:auto}code{background:#f4f4f8;padding:1px 5px;border-radius:4px}
blockquote{border-left:3px solid #5a3ee6;margin:8px 0;padding:2px 12px;color:#555}
.tag{color:#0e8f84}.embed img{max-width:100%}`;

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Pages with private visibility tags are excluded from publishing.
  function publicIds(index) {
    return Object.values(index).filter((n) => !n.tags.some((t) => PRIVATE_TAGS.includes(t))).map((n) => n.id);
  }

  // Rewrite wikilinks into relative page links. Links to excluded or missing notes are marked.
  function rewriteLinks(html, notes, included) {
    return html.replace(/<a class="wikilink" data-note="([^"]+)">([^<]*)<\/a>/g, (m, target, text) => {
      const id = C.resolveLink(target.replace(/&amp;/g, '&').replace(/&quot;/g, '"'), notes);
      if (!id || !included.has(id)) return `<span class="missing">${text}</span>`;
      return `<a href="${encodeURI(id)}.html">${text}</a>`;
    });
  }

  function page(title, body, depth = 0) {
    const root = depth ? '../'.repeat(depth) : '';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><nav><a href="${root}index.html">Home</a></nav>${body}</body></html>\n`;
  }

  // Returns [{ path, data }] ready for buildZip(): one HTML file per note plus index.html.
  function siteFiles(index, notes, { title = 'OPTIMUS site' } = {}) {
    const ids = publicIds(index);
    const included = new Set(ids);
    const files = [];
    for (const id of ids) {
      const n = index[id];
      const body = rewriteLinks(C.renderMarkdown(notes[id].content), notes, included);
      const tags = n.tags.filter((t) => !t.startsWith('visibility/')).map((t) => `<span class="tag">#${esc(t)}</span>`).join(' ');
      const depth = id.split('/').length - 1;
      files.push({ path: `${id}.html`, data: page(n.title, `<h1 class="sr-only">${esc(n.title)}</h1>${body}<p>${tags}</p>`, depth) });
    }
    const list = ids.sort().map((id) => `<li><a href="${encodeURI(id)}.html">${esc(index[id].title)}</a></li>`).join('\n');
    files.push({ path: 'index.html', data: page(title, `<h1>${esc(title)}</h1><ul>${list}</ul>`) });
    return files;
  }

  // Bases-style table: rows for a query, with chosen columns ('title', 'folder', 'tags', or any property key).
  function tableRows(index, ids, columns) {
    const header = columns.map((c) => c);
    const rows = ids.map((id) => {
      const n = index[id];
      return columns.map((c) => {
        if (c === 'title') return n.title;
        if (c === 'folder') return n.folder || '(root)';
        if (c === 'tags') return n.tags.join(', ');
        const v = n.data[c];
        return v === undefined ? '' : Array.isArray(v) ? v.join(', ') : String(v);
      });
    });
    return { header, rows };
  }

  function tableMarkdown({ header, rows }) {
    const line = (cells) => `| ${cells.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ')} |`;
    return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
  }

  return { PRIVATE_TAGS, publicIds, siteFiles, tableRows, tableMarkdown, rewriteLinks };
});
