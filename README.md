# OPTIMUS v9

A local-first, plain-Markdown knowledge app. Your notes are `.md` text, links are `[[wikilinks]]`, and everything runs offline in the browser with no build step.

OPTIMUS is an original project. The uploaded Obsidian materials were used as reference for features and vault conventions (templates, structure notes, linting ideas, core-plugin set). No Obsidian application code is included.

## Run it
Open `index.html` in any modern browser (Chrome, Edge, Firefox, Safari). Or serve the folder: `python3 -m http.server 8080`.

Tests: `node tests/core.test.js && node tests/features.test.js && node tests/v3.test.js && node tests/wiki.test.js`. Browser smoke test (needs `npm i jsdom`): `node tests/smoke.js`.

## Features
- **Markdown editor** with Edit, Split, and Read modes. Headings, lists, task checkboxes, fenced code, quotes, highlights, strikethrough, images, and links.
- **Wikilinks** `[[Note]]`, aliases `[[Note|text]]`, and section links `[[Note#Heading]]`. Typing `[[` opens autocomplete and offers to create missing notes.
- **Backlinks, outgoing links, and unlinked mentions.** The unlinked-mentions panel finds plain-text titles that could be linked and links them with one click.
- **Rename that rewrites links.** Renaming a note updates every `[[link]]` to it across the vault.
- **Tags** from `#inline` and frontmatter, with a tag pane and per-tag filtering.
- **Frontmatter properties** in a YAML subset (scalars, `[lists]`, and `- items`).
- **Templates** with `{{title}}`, `{{date}}`, `{{time}}`, and `{{datetime}}`. Built-in: Blank, Meeting, Book, Decision.
- **Daily notes** in `Daily/YYYY-MM-DD`.
- **Graph view** with a force layout, drag, click-to-open, and tag filtering.
- **Vault Health** (the "advanced" layer): a 0-100 score, orphan notes, unresolved links, untagged notes, word count, and link density. Click any item to act on it.
- **Quick switcher** (Ctrl+O), **command palette** (Ctrl+P), **global search** (Ctrl+Shift+F) with ranked results and snippets.
- **Outline** panel for jumping to headings.
- **Import** `.md` and `.json` vault files. **Export** the whole vault as JSON or the current note as `.md`.
- **Dark and light themes.** Data is saved to browser local storage automatically.

## What's new in v2
- **Note lifecycle.** Fleeting, Literature, and Permanent stages (folders `1_Fleeting`, `2_Literature`, `3_Permanent`), with a command to move a note between them.
- **Smart views.** Built-in structure views from the Obsidian-Templates reference: orphans to integrate, notes without a lead, timestamps, TYPE and THEME tags, unresolved links, and fleeting or literature notes to process.
- **Query.** Bases-style filters: `tag:x`, `folder:x`, `prop:key=value`, `has:lead`, `has:links`, `title:`, `text:`. Filters combine.
- **Zettelkasten IDs.** New notes can get a `yyyymmddhhmm` prefix, following the zk-prefixer core plugin.
- **Duplicate finder.** Flags notes with the same title or highly overlapping content, following the wiki-dedup idea.
- **Tag taxonomy.** Nested tags (`pkm/method`) as a tree with counts, and rename or merge a tag across the whole vault.
- **AI context pack.** Export the current note with its links, the whole vault, or a folder as one Markdown bundle with stable headers, for use with an LLM. Respects a size limit.
- **Feature toggles.** Turn Graph, Health, Daily, Smart views, Zettelkasten IDs, lifecycle, and AI packs on or off, like core-plugins.json.
- **Plugin API.** `OPTIMUS_API.registerCommand(label, fn)` adds palette commands and `OPTIMUS_API.onSave(fn)` runs on every save.
- **Tools menu** groups import/export, settings, dedup, tags, AI pack, and theme.

## What's new in v3
- **Attachments.** Import PDF, audio (mp3, m4a, wav, ogg, flac, aac), video, and image files. They are stored in IndexedDB, so they don't count against the localStorage limit. Embed one with `![[file.pdf]]` or `![[voice.m4a]]`. Attachments are not treated as note links. Manage them from Tools > Attachments.
- **Typed properties** following kepano's `types.json`: text, number, date, checkbox, and multitext/tags/aliases. Each property has an editor in the Properties panel, and you can add properties or change their type.
- **Search index.** An inverted index with prefix and one-typo fuzzy matching. Results are ranked by term weight (title > tags > body), backlinks, and recency, and must match every query term.
- **Version history.** A snapshot is kept at most every 15 seconds, up to 50 per note. Restore any one from the palette.
- **Note embeds.** `![[Note]]` shows the note's content inline (one level deep).
- **Full core-plugin list in Settings.** All 31 kepano core plugins are listed. Those marked "active" work. The rest show "not built yet (no effect)".

To try attachments: open Tools > Import, and pick the files in `vault-sample/Attachments`. Then open "Attachments demo".

## Security (v9)
- Strict Content-Security-Policy, HSTS, and other headers are set in `vercel.json`. Scripts run only from this origin. Plugin loading is disabled automatically under this policy.
- The API routes check the Origin header, limit request rate, and keep the Gemini and database keys on the server.
- The sign-in passcode backs off after five wrong tries.
- CI runs the tests and a dependency audit weekly, and Dependabot proposes updates.
- Encrypted backup and restore-test scripts are in `scripts/`.
- `SECURITY.md` lists every control, who owns it (code, platform, or you), and the steps before storing sensitive notes.

## Ask AI and cloud sync (v8)
- **Ask AI about my vault** (Tools or palette): sends your question and the assistant's summary (counts and note titles, not full note text) to `/api/ai`. The Gemini key stays on the server. The answer is saved as a note under `_reports/`.
- **Sync to cloud / Load from cloud**: stores the whole vault JSON in a Neon Postgres table through `/api/sync`. Load asks before replacing local notes.
- Both need the site deployed on Vercel. They show a clear message when opened as a file.
- The service worker never caches `/api/` calls.
- Setup steps and the variables you need are in `DEPLOY.md`.

## Assistant and API keys (v7)
- **Assistant** (sidebar health line, or Tools > Assistant): reads your vault and reports the current state (pages, health score, orphans, broken links, stale and verified notes, duplicate candidates). It then ranks what to upgrade next, most severe first, with the affected notes listed.
- It tracks the score once a day, so the report can say whether you improved since the last recorded day.
- It needs **no API key**. Everything runs on your device.
- Command line: `node tools/optimus-cli.js assist <vault>`. It exits with code 1 when the status is critical, so it works in a scheduled check.

### Keys you may need
| What | Key | Where it goes |
|---|---|---|
| Built-in assistant, lint, dedup, site export | none | nothing |
| AI-written answers (chat, smarter advice) | one key from Anthropic or OpenAI | a server-side proxy only, never in the app |
| Cloud sign-in and sync | Supabase project URL and anon (public) key | the app may hold the anon key; never the service_role key |
| Hosting (Netlify, Vercel, GitHub Pages) | account only | none |
| Automated deploys | GitHub token | your CI secrets |

Any key placed in the frontend can be read by anyone who opens the site, so AI keys always go on a server.

## Welcome and sign-in (v6)
- On first open, OPTIMUS asks you to create a local account: a name and a passcode of at least 6 characters.
- Afterwards it asks for the passcode. The welcome screen then says "Hello, <name>."
- The passcode is hashed with PBKDF2-SHA256 and 210,000 iterations. It is never stored in plain text.
- This account lives only on this device. It is not a cloud login. Anyone with access to this browser profile can reach the stored hash and your notes. Cloud accounts need a backend (for example Supabase or Clerk), which this static app does not include.
- Sign out is on the welcome screen.

## Design (v5)
- Black background, white text, Space Mono throughout, Anton SC for the welcome watermark. A faint dot grid sits behind the app.
- Glass side panels with blur. Pill-shaped controls and a logo capsule, as in the SynapseX direction.
- Scramble text on hover for buttons and the brand (`data-scramble`), and a left-to-right reveal on the welcome headline. Both are disabled when the system's reduced-motion setting is on.
- The welcome screen (shown when no note is open) has a background video, scrubbed by moving the pointer across it instead of autoplaying. Set `WELCOME_VIDEO` in `src/app.js` to change or remove it. If the video can't load, the black background stays.
- The editor, preview, and tables stay on a plain black background, so text remains easy to read for long sessions.
- Motion is limited to short fades and slides. Nothing runs during editing.

## What's new in v4
- **Folder vault.** Open a real folder on disk (Chrome, Edge, or Electron). Every change is written to `.md` files there, and deletes remove the file. Your existing Obsidian vault folder works too.
- **Wiki maintenance, from the obsidian-wiki skills.** Lint checks orphans, broken links, required frontmatter, the 5-tag limit, lowercase/hyphenated tags, invalid lifecycle values, and notes stale for over 90 days. Dedup scores title, alias, category, and tag signals, and reports candidates at 0.75 and above. It never merges on its own. Tag check uses `_meta/taxonomy`, and can apply its changes after you confirm.
- **Plugin loader.** Install a folder containing `manifest.json` and `main.js`. Plugins can be enabled, disabled, or removed. Changes apply after a reload.
- **Footnotes** (`[^1]` and `[^1]: text`) and **tables** in Markdown.
- **Table views.** Insert a table of notes matching a query, with chosen columns.
- **Site export.** Exports a static site as a zip, excluding private notes.
- **Mobile layout.** A notes drawer and a bottom bar for Edit, Read, and Links.
- **PWA.** Installable, and works offline after the first load.
- **Electron wrapper** in `electron/`.
- **Command-line tool** in `tools/` for lint, dedup, tags, context packs, and site export.

## Known gaps
- Typed properties don't sync with the global `types.json`, so each vault keeps its own type choices.
- History is coarse: it captures roughly every 15 seconds of editing, not each keystroke.
- Not built yet: Canvas, full Bases views (table views only), and sync between devices.
- Not browser-tested: folder vaults, plugins, mobile layout, install prompt, and Electron. These need a manual check in Chrome.
- The tag-taxonomy format is an assumption. The zip doesn't include a `_meta/taxonomy.md` example, so the parser accepts `alias -> canonical` lines and `canonical: a, b, c`.
- Not built: the lint's LLM steps (contradiction checks, dedup verdicts) and the trust ledger.

## Shortcuts
| Key | Action |
|---|---|
| Ctrl/⌘+O | Quick switcher |
| Ctrl/⌘+P | Command palette |
| Ctrl/⌘+Shift+F | Search vault |
| Ctrl/⌘+G | Graph |
| Ctrl/⌘+Shift+H | Health |
| Ctrl/⌘+D | Daily note |
| Ctrl/⌘+N | New note |
| Ctrl/⌘+\ | Toggle split view |
| Ctrl/⌘+Shift+V | Smart views |
| Ctrl/⌘+Shift+Q | Query |
| Right-click a note | Rename, duplicate, delete |

## Layout
```
index.html          app shell
src/core.js         pure logic: parsing, links, index, search, health, graph, markdown (tested)
src/features.js     v2 logic: lifecycle, smart views, query, dedup, tag taxonomy, AI pack, plugin host (tested)
src/v3.js           v3 logic: typed properties, attachments/embeds, search index, history (tested)
src/wiki.js         lint, dedup scoring, tag taxonomy, from the obsidian-wiki skills (tested)
src/plugins.js      plugin manifest and registry (tested)
src/zip.js          zip writer, checked with Python zipfile (tested)
src/publish.js      static site and table views (tested)
src/vault-fs.js     folder vault via File System Access (browser)
sw.js               offline cache for the PWA
electron/           desktop wrapper
tools/              command-line tool
DEPLOY.md           hosting, install, and desktop instructions
src/app.js          UI controller
src/styles.css      theme variables and layout
tests/core.test.js     logic tests
tests/features.test.js v2 logic tests
tests/v3.test.js      v3 logic tests
tests/wiki.test.js    wiki, plugins, zip, publish tests
tests/smoke.js         jsdom smoke test of the UI
vault-sample/       example vault you can import
```

## Notes
- Data lives in `localStorage` under `optimus.vault.v1`. Export a JSON backup regularly, since clearing browser data removes the vault.
- Rendering escapes HTML first, so imported notes cannot run scripts.
