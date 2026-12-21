const assert = require('assert');
const C = require('../src/core.js');
const V = require('../src/v3.js');

// typed properties
assert.strictEqual(V.typeFor('rating', {}), 'number');
assert.strictEqual(V.typeFor('unknown', {}), 'text');
assert.deepStrictEqual(V.parseTyped('4.5', 'number'), { value: 4.5, ok: true });
assert.strictEqual(V.parseTyped('abc', 'number').ok, false);
assert.strictEqual(V.parseTyped('2026-02-03', 'date').ok, true);
assert.strictEqual(V.parseTyped('3 feb', 'date').ok, false);
assert.strictEqual(V.parseTyped('true', 'checkbox').value, true);
assert.strictEqual(V.formatTyped(false, 'checkbox'), 'false');
const updated = V.setProperty('---\ntitle: T\n---\nBody', 'rating', 5, 'number', C.parseFrontmatter);
assert.ok(updated.includes('rating: 5') && updated.endsWith('Body'));

// attachments and embeds
assert.strictEqual(V.attachmentKind('talk.M4A'), 'audio');
assert.strictEqual(V.attachmentKind('paper.pdf'), 'pdf');
assert.strictEqual(V.attachmentKind('note'), null);
assert.strictEqual(V.mimeOf('a.pdf'), 'application/pdf');
const emb = V.parseEmbeds('See ![[Zettelkasten]] and ![[voice.m4a]] and ![[diagram.png|300]]');
assert.deepStrictEqual(emb.map((e) => e.kind), ['note', 'audio', 'image']);

// search index: exact, prefix, fuzzy, ranking
const notes = {
  'A/Zettelkasten': { id: 'A/Zettelkasten', content: 'Atomic notes linked densely. Luhmann used this method.' },
  'B/Luhmann': { id: 'B/Luhmann', content: 'Sociologist who built a card index for Zettelkasten work.' },
  'C/Gardening': { id: 'C/Gardening', content: 'Tomatoes and basil in summer.' },
};
const idx = C.buildIndex(notes);
const si = V.buildSearchIndex(idx, { 'A/Zettelkasten': Date.now() });
let r = V.searchIndex(si, 'zettelkasten');
assert.strictEqual(r[0].id, 'A/Zettelkasten');
r = V.searchIndex(si, 'zettel');                 // prefix
assert.ok(r.some((x) => x.id === 'A/Zettelkasten'));
r = V.searchIndex(si, 'zettelkastn');            // one typo, fuzzy
assert.ok(r.some((x) => x.id === 'A/Zettelkasten'), 'fuzzy match missed');
r = V.searchIndex(si, 'tomatoes basil');         // multi-term AND
assert.deepStrictEqual(r.map((x) => x.id), ['C/Gardening']);
assert.deepStrictEqual(V.searchIndex(si, 'tomatoes luhmann'), []);

// history
let h = V.pushSnapshot([], 'v1', 1000, { gap: 30000 });
assert.strictEqual(h.length, 1);
h = V.pushSnapshot(h, 'v2', 5000, { gap: 30000 });            // too soon, skipped
assert.strictEqual(h.length, 1);
h = V.pushSnapshot(h, 'v2', 40000, { gap: 30000 });           // enough time, kept
assert.strictEqual(h.length, 2);
h = V.pushSnapshot(h, 'v3', 90000, { gap: 30000, max: 2 });   // capped
assert.strictEqual(h.length, 2);
assert.strictEqual(h[h.length - 1].content, 'v3');

console.log('v3 tests passed');
