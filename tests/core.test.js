const assert = require('assert');
const C = require('../src/core.js');

const notes = {
  'Ideas/Zettelkasten': { id: 'Ideas/Zettelkasten', content: '---\ntags: [method, pkm]\n---\n# Zettelkasten\nLinks to [[Luhmann|Niklas Luhmann]] and #atomic notes.' },
  'People/Luhmann': { id: 'People/Luhmann', content: 'Niklas Luhmann wrote about [[Zettelkasten]].\n#person' },
  'Daily/2026-01-01': { id: 'Daily/2026-01-01', content: 'Missing link [[Ghost Note]] and Zettelkasten mention.' },
  'Lonely': { id: 'Lonely', content: 'Nothing here' },
};
const idx = C.buildIndex(notes);

// frontmatter
const fm = C.parseFrontmatter('---\ntitle: Hi\ntags: [a, b]\n---\nBody');
assert.strictEqual(fm.data.title, 'Hi');
assert.deepStrictEqual(fm.data.tags, ['a', 'b']);
assert.strictEqual(fm.body, 'Body');

// links & resolution
assert.deepStrictEqual(idx['Ideas/Zettelkasten'].outgoing, ['People/Luhmann']);
assert.deepStrictEqual(idx['People/Luhmann'].outgoing, ['Ideas/Zettelkasten']);
assert.deepStrictEqual(idx['Ideas/Zettelkasten'].backlinks, ['People/Luhmann']);
assert.deepStrictEqual(idx['Daily/2026-01-01'].unresolved, ['Ghost Note']);

// tags (frontmatter + inline, no false positives from code)
assert.ok(idx['Ideas/Zettelkasten'].tags.includes('method'));
assert.ok(idx['Ideas/Zettelkasten'].tags.includes('atomic'));
assert.ok(!C.extractTags('`#notatag` ```\n#alsono\n```').length);

// health
const h = C.health(idx);
assert.strictEqual(h.count, 4);
assert.ok(h.orphans.includes('Lonely'));
assert.ok(h.unresolved.some((u) => u.target === 'Ghost Note'));

// suggestions: "Zettelkasten" mentioned in Daily without link
const s = C.suggestLinks('Daily/2026-01-01', idx);
assert.ok(s.some((x) => x.id === 'Ideas/Zettelkasten'));

// templates
const t = C.applyTemplate('# {{title}} {{date}} {{nope}}', { title: 'X', now: new Date(2026, 0, 5, 9, 7) });
assert.strictEqual(t, '# X 2026-01-05 {{nope}}');

// search
const r = C.search(idx, 'luhmann');
assert.ok(r.length >= 2 && r[0].score >= r[1].score);

// markdown is XSS-safe and renders wikilinks/tasks
const html = C.renderMarkdown('<script>alert(1)</script> [[A|B]]\n- [x] done\n```\n<b>x</b>\n```');
assert.ok(!html.includes('<script>'));
assert.ok(html.includes('data-note="A"') && html.includes('checked'));
assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));

// graph
const g = C.graphData(idx);
assert.strictEqual(g.nodes.length, 4);
assert.ok(g.edges.length >= 2);

console.log('All core tests passed');

// v3 additions: attachments are not note links; embeds render
{
  const n = C.buildIndex({ a: { id: 'a', content: 'Voice ![[memo.m4a]] and [[b]]' }, b: { id: 'b', content: 'x' } });
  assert.deepStrictEqual(n.a.outgoing, ['b']);
  assert.deepStrictEqual(n.a.unresolved, []);
  const h = C.renderMarkdown('Look ![[scan.pdf]] and ![[pic.png]] and ![[Note B]]');
  assert.ok(h.includes('data-kind="pdf"') && h.includes('data-kind="image"') && h.includes('data-kind="note"'));
  console.log('embed tests passed');
}
