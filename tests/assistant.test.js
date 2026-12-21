const assert = require('assert');
const C = require('../src/core.js');
const A = require('../src/assistant.js');
const today = Date.parse('2026-12-21');
const fm = (o, body = 'Body text for the note.') => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${Array.isArray(v) ? '[' + v.join(', ') + ']' : v}`).join('\n')}\n---\n${body}`;

// a healthy vault scores well and has nothing urgent
const good = {};
for (let i = 0; i < 12; i++) {
  const id = `concepts/n${i}`;
  good[id] = { id, content: fm({ title: `Note ${i}`, category: 'concepts', tags: ['ml'], sources: ['s'], created: '2026-12-01', updated: '2026-12-10' },
    `Links [[concepts/n${(i + 1) % 12}]] to the next note.`) };
}
const ga = A.assess(C.buildIndex(good), good, { today });
assert.strictEqual(ga.status, 'good', 'healthy vault is good: ' + ga.score);
assert.strictEqual(ga.upgrades.length, 0);

// a messy vault gets problems ranked, critical first
const bad = {
  'a/one': { id: 'a/one', content: fm({ title: 'One', tags: ['Bad Tag'], lifecycle: 'stalestate' }, 'Points at [[ghost]].') },
  'a/two': { id: 'a/two', content: 'no frontmatter' },
  'b/three': { id: 'b/three', content: fm({ title: 'Three', tags: ['x'], sources: ['s'], created: '2025-01-01', updated: '2025-01-02', lifecycle: 'verified' }) },
};
const ba = A.assess(C.buildIndex(bad), bad, { today });
assert.ok(ba.score < 85, 'messy vault is not good: ' + ba.score);
assert.strictEqual(ba.upgrades[0].priority, 'critical', 'critical issues come first');
assert.ok(ba.upgrades.some((u) => u.title === 'Broken links' && u.count === 1));
assert.ok(ba.upgrades.some((u) => u.title === 'Verified notes older than 90 days'));
assert.ok(ba.nextStep.length > 0);
assert.ok(ba.current.length >= 4);
const txt = A.report(ba);
assert.ok(txt.includes('# Assistant report') && txt.includes('## Upgrade next'));

// score stays within 0-100
assert.ok(A.score({ broken: new Array(500).fill({}), lifecycleInvalid: [], stale: [], orphans: [], missingFrontmatter: [], untagged: [], overTagged: [], nonCanonicalTags: [] }, 3) >= 0);
console.log('assistant tests passed');
