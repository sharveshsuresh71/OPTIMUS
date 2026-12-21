/* OPTIMUS Assistant: rule-based vault monitor. No API keys, runs on the device.
   Reports current state, then ranks the upgrades that matter most. Pure logic. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./wiki.js'), require('./core.js'));
  else root.OptimusAssistant = factory(root.OptimusWiki, root.OptimusCore);
})(typeof self !== 'undefined' ? self : this, function (W, C) {
  'use strict';

  const WEIGHT = { critical: 3, high: 2, medium: 1, low: 0.5 };

  // Turn lint findings into prioritized actions. Each has a priority, a count, and the next step.
  function plan(f, extra = {}) {
    const items = [];
    const add = (priority, count, title, action, ids = []) => {
      if (count > 0) items.push({ priority, count, title, action, ids: ids.slice(0, 20), score: WEIGHT[priority] * Math.log2(1 + count) });
    };
    add('critical', f.broken.length, 'Broken links',
      'Create the missing notes or fix the link text. Each broken link is a dead end for readers and agents.',
      f.broken.map((b) => `${b.from} → ${b.target}`));
    add('critical', f.lifecycleInvalid.length, 'Invalid lifecycle values',
      'Use one of draft, reviewed, verified, disputed, archived.', f.lifecycleInvalid.map((l) => l.id));
    add('high', f.stale.filter((s) => s.louder).length, 'Verified notes older than 90 days',
      'Re-check these first. They are marked verified but may be out of date.', f.stale.filter((s) => s.louder).map((s) => s.id));
    add('high', f.orphans.length, 'Orphaned notes',
      'Link each one from a relevant note, or move it to the archive if it is no longer needed.', f.orphans);
    add('high', (extra.duplicatePairs || []).filter((p) => p.confidence === 'HIGH').length, 'High-confidence duplicates',
      'Review the pair and merge by hand. The assistant never merges on its own.',
      (extra.duplicatePairs || []).filter((p) => p.confidence === 'HIGH').map((p) => `${p.a} ≈ ${p.b}`));
    add('medium', f.missingFrontmatter.length, 'Notes missing required fields',
      'Add title, category, tags, sources, created and updated. Start with the notes you edit most.', f.missingFrontmatter.map((m) => m.id));
    add('medium', f.untagged.length, 'Untagged notes', 'Give each note one to five tags. Prefer broad tags.', f.untagged);
    add('medium', f.overTagged.length, 'Over the 5-tag limit', 'Keep the most specific tags and drop the rest.', f.overTagged.map((o) => o.id));
    add('low', f.nonCanonicalTags.length, 'Tags not lowercase or hyphenated', 'Rename them to lowercase with hyphens. Use Tag check to apply it.', f.nonCanonicalTags.map((t) => t.id));
    add('low', f.stale.filter((s) => !s.louder).length, 'Stale notes (over 90 days)', 'Review when you next work on the topic.', f.stale.filter((s) => !s.louder).map((s) => s.id));
    // Severity first, then impact within the same severity.
    return items.sort((a, b) => WEIGHT[b.priority] - WEIGHT[a.priority] || b.score - a.score);
  }

  // Health score: starts at 100, reduced by weighted problems and capped at 0.
  function score(f, pages) {
    if (!pages) return 100;
    const penalty =
      f.broken.length * 4 +
      f.lifecycleInvalid.length * 4 +
      f.stale.filter((s) => s.louder).length * 3 +
      f.orphans.length * 2 +
      f.missingFrontmatter.length * 1 +
      f.untagged.length * 1 +
      f.overTagged.length * 1 +
      f.nonCanonicalTags.length * 0.5;
    const rate = Math.min(penalty / pages, 40);
    return Math.max(0, Math.round(100 - rate * 2.5));
  }

  function status(s) {
    if (s >= 85) return 'good';
    if (s >= 60) return 'attention';
    return 'critical';
  }

  // Current state: facts, no advice. Upgrades: ranked actions. Both are plain data for any UI.
  function assess(index, notes, opts = {}) {
    const today = opts.today || Date.now();
    const f = W.lint(index, { today });
    const pages = f.notes;
    const dup = opts.dedup === false ? { pairs: [], skipped: 'skipped for live view' }
      : pages >= 10 ? W.dedupCandidates(index) : { pairs: [], skipped: 'too few pages' };
    const words = Object.values(index).reduce((s, n) => s + n.body.split(/\s+/).filter(Boolean).length, 0);
    const links = Object.values(index).reduce((s, n) => s + n.outgoing.length, 0);
    const s = score(f, pages);
    const upgrades = plan(f, { duplicatePairs: dup.pairs });
    const current = [
      `${pages} pages, ${words} words, ${links} links`,
      `Health score ${s}/100 (${status(s)})`,
      `${f.orphans.length} orphaned, ${f.broken.length} broken links, ${f.untagged.length} untagged`,
      `${f.stale.length} notes older than 90 days, ${f.stale.filter((x) => x.louder).length} of them verified`,
      dup.skipped ? `Duplicate check: ${dup.skipped}` : `${dup.pairs.length} duplicate candidate pair(s)`,
    ];
    const nextStep = upgrades.length ? upgrades[0].action : 'Nothing urgent. Keep writing and linking.';
    return { score: s, status: status(s), pages, current, upgrades, nextStep, generatedAt: today };
  }

  function report(a) {
    const lines = [`# Assistant report`, '', `Status: **${a.status}** (score ${a.score}/100)`, '', '## Current'];
    a.current.forEach((c) => lines.push(`- ${c}`));
    lines.push('', '## Upgrade next');
    if (!a.upgrades.length) lines.push('- Nothing to upgrade right now.');
    a.upgrades.forEach((u, i) => {
      lines.push(`${i + 1}. **${u.title}** (${u.count}, ${u.priority}): ${u.action}`);
      if (u.ids.length) lines.push(`   - ${u.ids.slice(0, 8).join(', ')}${u.ids.length > 8 ? ' …' : ''}`);
    });
    return lines.join('\n');
  }

  return { assess, report, plan, score, status };
});
