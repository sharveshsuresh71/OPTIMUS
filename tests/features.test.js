const assert = require('assert');
const C = require('../src/core.js');
const F = require('../src/features.js');

const notes = {
  '1_Fleeting/idea one': { id: '1_Fleeting/idea one', content: '---\ntags: [type/fleeting]\n---\nA fleeting thought with enough words to count as a lead paragraph here.' },
  '3_Permanent/Atomic': { id: '3_Permanent/Atomic', content: '---\ntags: [theme/pkm, type/permanent]\ntype: permanent\ncreated: 2026-01-01\nmodified: 2026-01-01\n---\n# Atomic\nSee [[Missing]] and #pkm/method.' },
  '2_Literature/Atomic': { id: '2_Literature/Atomic', content: '# Atomic\nOne two three four five six seven eight nine ten eleven twelve.' },
  '3_Permanent/Twin': { id: '3_Permanent/Twin', content: 'one two three four five six seven eight nine ten eleven twelve.' },
};
const idx = C.buildIndex(notes);

// zk ids
assert.strictEqual(F.zkId(new Date(2026, 0, 5, 9, 7)), '202601050907');

// stages
assert.strictEqual(F.stageOf('1_Fleeting/x'), 'fleeting');
assert.strictEqual(F.moveToStage('1_Fleeting/idea one', 'permanent', notes), '3_Permanent/idea one');

// smart views
const views = Object.fromEntries(F.smartViews(idx).map((v) => [v.name, v.ids]));
assert.ok(views['Fleeting notes to be processed'].includes('1_Fleeting/idea one'));
assert.ok(views['Permanent notes with unresolved links'].includes('3_Permanent/Atomic'));
assert.ok(views['Notes without timestamps'].includes('2_Literature/Atomic'));

// query
assert.deepStrictEqual(F.query(idx, 'tag:pkm'), ['3_Permanent/Atomic']);
assert.deepStrictEqual(F.query(idx, 'folder:3_Permanent prop:type=permanent'), ['3_Permanent/Atomic']);
assert.deepStrictEqual(F.query(idx, 'has:links'), []); // only an unresolved link exists

// duplicates
const d = F.findDuplicates(idx);
assert.ok(d.some((p) => p.reason === 'same title'));
assert.ok(d.some((p) => p.reason === 'similar content' && p.score >= 0.8));

// tag taxonomy
const tree = F.tagTree(idx);
assert.ok(tree.pkm._children.method);
const copy = JSON.parse(JSON.stringify(notes));
const n = F.renameTag(copy, 'pkm/method', 'pkm/practice');
assert.strictEqual(n, 1);
assert.ok(copy['3_Permanent/Atomic'].content.includes('#pkm/practice'));

// context pack
const cp = F.contextPack(idx, ['3_Permanent/Atomic', 'missing'], 10000);
assert.ok(cp.text.includes('## [3_Permanent/Atomic]'));
assert.strictEqual(cp.included.length, 1);

// plugin host
const host = F.createPluginHost();
host.registerCommand('Hello', () => 1);
assert.strictEqual(host.commands()[0][0], 'Hello');

console.log('Feature tests passed');
