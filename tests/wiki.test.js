const assert = require('assert');
const C = require('../src/core.js');
const W = require('../src/wiki.js');
const P = require('../src/plugins.js');
const Z = require('../src/zip.js');
const PUB = require('../src/publish.js');

const today = Date.parse('2026-12-21');
const fm = (o, body = 'Body text here for the page.') => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${Array.isArray(v) ? '[' + v.join(', ') + ']' : v}`).join('\n')}\n---\n${body}`;

// ----- wiki-lint
const notes = {
  'concepts/good': { id: 'concepts/good', content: fm({ title: 'Good', category: 'concepts', tags: ['ml', 'ai'], sources: ['x'], created: '2026-12-01', updated: '2026-12-10' }, 'Links to [[entities/bad]] and [[ghost]].') },
  'entities/bad': { id: 'entities/bad', content: fm({ title: 'Bad', tags: ['Machine Learning', 'a', 'b', 'c', 'd', 'e'], sources: ['x'], created: '2025-01-01', updated: '2025-01-02', lifecycle: 'verified' }, 'Body') },
  'concepts/lonely': { id: 'concepts/lonely', content: 'no frontmatter at all here' },
  '_archives/old': { id: '_archives/old', content: 'skipped' },
};
const idx = C.buildIndex(notes);
const f = W.lint(idx, { today });
assert.ok(f.orphans.includes('concepts/lonely'));
assert.ok(!f.orphans.includes('_archives/old'), 'archives are skipped');
assert.deepStrictEqual(f.broken, [{ from: 'concepts/good', target: 'ghost' }]);
assert.ok(f.missingFrontmatter.some((m) => m.id === 'concepts/lonely' && m.missing.includes('title')));
assert.ok(f.overTagged.some((o) => o.id === 'entities/bad' && o.count === 6));
assert.ok(f.nonCanonicalTags.some((t) => t.id === 'entities/bad' && t.tags.includes('machine learning')));
assert.ok(f.stale.some((s) => s.id === 'entities/bad' && s.louder), 'stale verified page is flagged louder');
assert.ok(!f.stale.some((s) => s.id === 'concepts/good'), 'recent page not stale');
assert.ok(W.lintReport(f).includes('# Wiki lint'));

// ----- wiki-dedup scoring (per skill signal table)
const page = (id, title, tags = [], extra = {}) => C.buildIndex({ [id]: { id, content: fm({ title, tags, ...extra }) } })[id];
const a = page('concepts/rsc', 'React Server Components', ['react', 'web', 'ssr']);
const b = page('concepts/react-server-components', 'React Server Components', ['react', 'web', 'ssr']);
assert.ok(W.dedupScore(a, b) >= 0.9, 'same title in same tag set is HIGH');
assert.strictEqual(W.confidence(W.dedupScore(a, b)), 'HIGH');
const c = page('entities/cat', 'Cats', ['animals']);
assert.ok(W.dedupScore(a, c) < 0.6, 'unrelated pages score low');
const alias = page('concepts/rsc2', 'RSC', [], { aliases: ['React Server Components'] });
const alias2 = page('x/other', 'React Server Components', []);
assert.ok(W.dedupScore(alias, alias2) >= 0.65, 'alias cross-match contributes');
assert.strictEqual(W.confidence(0.5), null);

// candidates need at least 10 pages; audit mode never merges
const big = {};
for (let i = 0; i < 12; i++) big[`concepts/p${i}`] = { id: `concepts/p${i}`, content: fm({ title: `Thing ${i}`, tags: ['t'] }) };
big['concepts/dup'] = { id: 'concepts/dup', content: fm({ title: 'Thing 1', tags: ['t'] }) };
const small = W.dedupCandidates(C.buildIndex({ a: { id: 'a', content: 'x' } }));
assert.ok(small.skipped && small.pairs.length === 0);
const cand = W.dedupCandidates(C.buildIndex(big));
assert.ok(cand.pairs.some((p) => (p.a === 'concepts/dup' || p.b === 'concepts/dup')), 'same title flagged');

// ----- tag-taxonomy
assert.strictEqual(W.normalizeTag('Machine Learning'), 'machine-learning');
assert.strictEqual(W.normalizeTag('visibility/internal'), 'visibility/internal');
const tx = W.parseTaxonomy('canonical: react, ml, ai\nnextjs -> react\n- `next-js` → `react`');
assert.deepStrictEqual(tx.aliases, { nextjs: 'react', 'next-js': 'react' });
const applied = W.applyTaxonomy(['nextjs', 'ai', 'Flutter', 'visibility/internal', 'ai'], tx);
assert.deepStrictEqual(applied.tags, ['react', 'ai', 'flutter', 'visibility/internal']);
assert.deepStrictEqual(applied.unknown, ['flutter']);
const many = W.applyTaxonomy(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'visibility/pii'], W.parseTaxonomy(''));
assert.strictEqual(many.tags.filter((t) => !t.startsWith('visibility/')).length, 5);
assert.deepStrictEqual(many.suggestDrop, ['a6']);

// ----- plugin registry
const manifest = { id: 'word-count-plus', name: 'Word count+', version: '1.0.0' };
assert.ok(P.validateManifest(manifest).ok);
assert.ok(!P.validateManifest({ id: 'Bad Id', name: '', version: '1.0' }).ok);
assert.ok(!P.validateManifest({ ...manifest, main: '../evil.js' }).ok, 'path traversal rejected');
let reg = P.install({}, manifest, 'module.exports=1', 1000);
assert.strictEqual(P.enabled(reg).length, 1);
reg = P.setEnabled(reg, 'word-count-plus', false);
assert.strictEqual(P.enabled(reg).length, 0);
assert.ok(P.updateAvailable(reg, { ...manifest, version: '1.1.0' }));
reg = P.install(reg, { ...manifest, version: '1.1.0' }, 'v2', 2000);
assert.strictEqual(reg['word-count-plus'].enabled, false, 'update keeps enabled state');
assert.throws(() => P.install({}, manifest, '   '), /empty/);
reg = P.remove(reg, 'word-count-plus');
assert.deepStrictEqual(reg, {});

// ----- zip writer (checked by Python's zipfile in a separate step)
const bytes = Z.buildZip([{ path: 'a/hello.txt', data: 'hello world' }, { path: 'b.bin', data: new Uint8Array([1, 2, 3]) }]);
require('fs').writeFileSync('/tmp/optimus-test.zip', bytes);
assert.strictEqual(Z.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

// ----- publishing: private notes excluded, links rewritten, footers
const pub = { 'Open/One': { id: 'Open/One', content: 'See [[Two]] and [[Secret]].' }, 'Open/Two': { id: 'Open/Two', content: 'Two body' },
  'Secret': { id: 'Secret', content: fm({ title: 'Secret', tags: ['visibility/internal'] }, 'hidden') } };
const pidx = C.buildIndex(pub);
const files = PUB.siteFiles(pidx, pub, { title: 'My Site' });
const one = files.find((x) => x.path === 'Open/One.html').data;
assert.ok(one.includes('href="Open/Two.html"'.replace('Open/', '')) || one.includes('Two.html'), 'link rewritten');
assert.ok(one.includes('<span class="missing">Secret</span>'), 'private link is not published');
assert.ok(!files.some((x) => x.path === 'Secret.html'), 'private note not exported');
assert.ok(files.some((x) => x.path === 'index.html'));

// tables (Bases-style)
const t = PUB.tableRows(pidx, ['Open/One', 'Open/Two'], ['title', 'folder', 'tags']);
assert.deepStrictEqual(t.header, ['title', 'folder', 'tags']);
assert.ok(PUB.tableMarkdown(t).startsWith('| title | folder | tags |'));

console.log('wiki, plugin, zip, publish tests passed');
