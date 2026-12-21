#!/usr/bin/env node
/* OPTIMUS CLI: run the same wiki logic on a vault folder. Good for scripts and AI agents.
   node tools/optimus-cli.js lint <vault>            lint report (markdown)
   node tools/optimus-cli.js lint <vault> --json     findings as JSON
   node tools/optimus-cli.js dedup <vault>           duplicate candidates (audit only, never merges)
   node tools/optimus-cli.js tags <vault> <taxonomy.md>   tag audit against a taxonomy file
   node tools/optimus-cli.js pack <vault> <query>    AI context pack for notes matching a query
   node tools/optimus-cli.js assist <vault> [--json] assistant report: current state and upgrades (no API key)
   node tools/optimus-cli.js site <vault> <outdir>   static site (no zip needed)
   node tools/optimus-cli.js zip  <vault> <out.zip>  static site as a zip
*/
'use strict';
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'src');
const C = require(path.join(src, 'core.js'));
const F = require(path.join(src, 'features.js'));
const W = require(path.join(src, 'wiki.js'));
const PUB = require(path.join(src, 'publish.js'));
const Z = require(path.join(src, 'zip.js'));
const A = require(path.join(src, 'assistant.js'));

const SKIP_DIRS = new Set(['.git', '.obsidian', 'node_modules', '_archives', '_raw', '_readouts']);

function readVault(dir) {
  const notes = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(d, e.name)); continue; }
      if (!e.name.endsWith('.md')) continue;
      const full = path.join(d, e.name);
      const id = path.relative(dir, full).split(path.sep).join('/').replace(/\.md$/, '');
      notes[id] = { id, content: fs.readFileSync(full, 'utf8') };
    }
  };
  walk(dir);
  return notes;
}

function main(argv) {
  const [cmd, dirArg, ...rest] = argv;
  if (!cmd || !dirArg) { console.error('usage: optimus-cli <lint|dedup|tags|assist|pack|site|zip> <vault> [args]'); return 2; }
  const dir = path.resolve(dirArg);
  if (!fs.existsSync(dir)) { console.error('no such folder: ' + dir); return 2; }
  const notes = readVault(dir);
  const index = C.buildIndex(notes);

  switch (cmd) {
    case 'lint': {
      const f = W.lint(index);
      console.log(rest.includes('--json') ? JSON.stringify(f, null, 2) : W.lintReport(f));
      return 0;
    }
    case 'dedup': {
      const r = W.dedupCandidates(index);
      if (r.skipped) { console.log(r.skipped); return 0; }
      if (!r.pairs.length) console.log('No duplicate candidates (score >= 0.75).');
      for (const p of r.pairs) console.log(`${p.confidence} ${p.score}  ${p.a}  ≈  ${p.b}`);
      console.log('\nAudit only. Review pairs by hand before merging.');
      return 0;
    }
    case 'tags': {
      if (!rest[0]) { console.error('usage: tags <vault> <taxonomy.md>'); return 2; }
      const tx = W.parseTaxonomy(fs.readFileSync(path.resolve(rest[0]), 'utf8'));
      let issues = 0;
      for (const n of Object.values(index)) {
        const r = W.applyTaxonomy(n.tags, tx);
        const changed = r.tags.join(',') !== n.tags.join(',');
        if (changed || r.unknown.length || r.suggestDrop.length) {
          issues++;
          console.log(`${n.id}: ${n.tags.join(', ')} → ${r.tags.join(', ')}${r.unknown.length ? `  unknown: ${r.unknown.join(', ')}` : ''}${r.suggestDrop.length ? `  drop: ${r.suggestDrop.join(', ')}` : ''}`);
        }
      }
      console.log(issues ? `\n${issues} page(s) need tag fixes. Nothing was written.` : 'Tags match the taxonomy.');
      return 0;
    }
    case 'assist': {
      const a = A.assess(index, notes, {});
      console.log(rest.includes('--json') ? JSON.stringify(a, null, 2) : A.report(a));
      return a.status === 'critical' ? 1 : 0;
    }
    case 'pack': {
      const q = rest.join(' ');
      const ids = F.query(index, q);
      const pack = F.contextPack(index, ids, 200000);
      process.stdout.write(pack.text);
      return 0;
    }
    case 'site': {
      if (!rest[0]) { console.error('usage: site <vault> <outdir>'); return 2; }
      const out = path.resolve(rest[0]);
      for (const f of PUB.siteFiles(index, notes)) {
        const p = path.join(out, f.path);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, f.data);
      }
      console.log(`Site written to ${out}`);
      return 0;
    }
    case 'zip': {
      if (!rest[0]) { console.error('usage: zip <vault> <out.zip>'); return 2; }
      fs.writeFileSync(path.resolve(rest[0]), Z.buildZip(PUB.siteFiles(index, notes)));
      console.log(`Zip written to ${path.resolve(rest[0])}`);
      return 0;
    }
    default:
      console.error('unknown command: ' + cmd);
      return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main, readVault };
