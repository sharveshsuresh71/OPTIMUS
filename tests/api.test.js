const assert = require('assert');
const L = require('../api/lib.js');
assert.strictEqual(L.validateAsk(null).ok, false);
assert.strictEqual(L.validateAsk({ prompt: '   ' }).ok, false);
assert.strictEqual(L.validateAsk({ prompt: 'x'.repeat(20001) }).ok, false, 'prompt length limit');
assert.strictEqual(L.validateAsk({ prompt: 'hi', context: 'c'.repeat(400001) }).ok, false, 'context length limit');
const ok = L.validateAsk({ prompt: ' what next? ', context: 'summary' });
assert.deepStrictEqual([ok.ok, ok.prompt, ok.context], [true, 'what next?', 'summary']);

const body = L.buildGeminiBody({ prompt: 'q', context: 'ctx' });
assert.ok(body.contents[0].parts[0].text.includes('Vault summary:\nctx') && body.contents[0].parts[0].text.endsWith('Question: q'));
assert.ok(body.systemInstruction.parts[0].text.length > 0);
assert.ok(!JSON.stringify(L.buildGeminiBody({ prompt: 'q' })).includes('Vault summary'), 'no context means no summary block');

assert.strictEqual(L.parseGeminiResponse({ candidates: [{ content: { parts: [{ text: 'Fix ' }, { text: 'links.' }] } }] }), 'Fix links.');
assert.throws(() => L.parseGeminiResponse({ promptFeedback: { blockReason: 'SAFETY' } }), /blocked/);
assert.throws(() => L.parseGeminiResponse({}), /no text/);

assert.strictEqual(L.tokenOk('Bearer abc', 'abc'), true);
assert.strictEqual(L.tokenOk('Bearer abd', 'abc'), false);
assert.strictEqual(L.tokenOk('abc', 'abc'), false, 'needs Bearer prefix');
assert.strictEqual(L.tokenOk('Bearer abc', undefined), false, 'unset token denies all');
console.log('api tests passed');
