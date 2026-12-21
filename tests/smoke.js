// Loads index.html in jsdom and exercises the app. Run: node tests/smoke.js (needs jsdom)
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const dir = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const inline = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
html = html.replace('<link rel="stylesheet" href="src/styles.css">', '')
  .replace(/<script src="(src\/[\w.]+)"><\/script>/g, (_, s) => `<script>${inline(s)}</script>`);
const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', beforeParse(win) {
  win.localStorage.setItem('optimus.session', JSON.stringify({ name: 'Boss', at: Date.now() })); win.alert = () => {}; win.confirm = () => true; win.TextEncoder = TextEncoder; win.crypto = require('crypto').webcrypto; } });
const w = dom.window;
const d = w.document;
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok -', m); };

ok(d.querySelectorAll('#tree .note-item').length >= 2, 'seed notes listed in sidebar');
ok(d.body.classList.contains('empty') && d.querySelector('#welcome'), 'welcome screen shown when nothing is open');
w.OPTIMUS.openNote('Linking');
ok(d.querySelector('#editor').value.includes('# Linking'), 'a note opens into the editor');
const ed = d.querySelector('#editor');
ed.value = '# Test\n\nLinks to [[Linking]] and #smoke tag.';
ed.dispatchEvent(new w.Event('input'));
ok(d.querySelector('#preview a.wikilink') !== null, 'wikilink rendered in preview');
const open = w.OPTIMUS.vault();
ok(Object.keys(open.notes).length >= 2, 'vault notes present');
w.OPTIMUS_API.registerCommand('Smoke plugin', () => {});
ok(true, 'plugin command registration does not throw');

// feature toggles: a saved toggle hides the matching button on load
const dom2 = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', beforeParse(win) {
  win.alert = () => {}; win.confirm = () => true; win.TextEncoder = TextEncoder; win.crypto = require('crypto').webcrypto;
  win.localStorage.setItem('optimus.features', JSON.stringify({ graph: false }));
} });
ok(dom2.window.document.querySelector('#btn-graph').classList.contains('hidden'), 'saved toggle hides Graph button on load');
ok(!dom2.window.document.querySelector('#btn-health').classList.contains('hidden'), 'other features stay visible');
(async () => {
  await new Promise((r) => setTimeout(r, 400));
  // typed properties: number, checkbox, date editors appear for a note with frontmatter
  w.OPTIMUS.openNote('Linking');
  const ed2 = d.querySelector('#editor');
  ed2.value = '---\nrating: 4\ndone: true\ncreated: 2026-01-02\ntags: [a, b]\n---\n# Linking\n';
  w.OPTIMUS.vault().types = { done: 'checkbox' };
  ed2.dispatchEvent(new w.Event('input'));
  await new Promise((r) => setTimeout(r, 400));
  const inputs = d.querySelectorAll('#props .prop input');
  ok(inputs.length >= 3, 'property editors rendered');
  ok(d.querySelector('#props input[type=number]') && d.querySelector('#props input[type=checkbox]'), 'number and checkbox editors');
  // settings lists the full core-plugin set
  w.OPTIMUS.openNote('Linking');
 // autosave debounce (250ms) refreshes side panels
  ok(d.querySelectorAll('#tags .chip').length === 2, 'tags panel shows the two frontmatter tags');
  const dom3 = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', beforeParse(win) { win.alert = () => {}; win.TextEncoder = TextEncoder; win.crypto = require('crypto').webcrypto; } });
  ok(dom3.window.document.body.classList.contains('locked') && !dom3.window.document.getElementById('gate').classList.contains('hidden'), 'sign-in gate shown when nobody is signed in');
  console.log('Smoke test passed');
})();
