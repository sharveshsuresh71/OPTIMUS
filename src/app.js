/* OPTIMUS app controller */
(function () {
  'use strict';
  const C = window.OptimusCore;
  const F = window.OptimusFeatures;
  const W = window.OptimusWiki;
  const P = window.OptimusPlugins;
  const PUB = window.OptimusPublish;
  const Z = window.OptimusZip;
  const FS = window.OptimusFS;
  const AUTH = window.OptimusAuth;
  const ASSIST = window.OptimusAssistant;
  const CLOUD = window.OptimusCloud;
  const V = window.OptimusV3;
  // Full kepano core-plugins.json list. IMPLEMENTED marks the ones OPTIMUS actually does.
  const CORE_PLUGINS = ['file-explorer','global-search','switcher','graph','backlink','outgoing-link','tag-pane','page-preview','daily-notes','templates','note-composer','command-palette','slash-command','editor-status','markdown-importer','zk-prefixer','random-note','outline','word-count','slides','audio-recorder','workspaces','file-recovery','publish','sync','canvas','properties','footnotes','bases','webviewer'];
  const IMPLEMENTED = new Set(['file-explorer','global-search','switcher','graph','backlink','outgoing-link','tag-pane','daily-notes','templates','command-palette','zk-prefixer','random-note','outline','file-recovery','properties','markdown-importer']);
  const PLUGIN_KEY = 'optimus.features';
  const FEATURE_DEFAULTS = { graph: true, health: true, 'daily-notes': true, smartViews: true, 'zk-prefixer': true, lifecycle: true, aiPack: true };
  const featureState = () => ({ ...FEATURE_DEFAULTS, ...(JSON.parse(localStorage.getItem(PLUGIN_KEY) || '{}')) });
  const feat = (name) => featureState()[name] !== false;
  const host = F.createPluginHost();
  const COMMANDS = [];
  // Optional background video for the welcome screen. Leave empty to use the plain black background.
  const WELCOME_VIDEO = 'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260622_083515_290e5a10-0b95-41af-a5e2-32b6389baa4d.mp4';
  const KEY = 'optimus.vault.v1';
  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, text) => {
    const n = document.createElement(tag);
    Object.assign(n, attrs);
    if (text != null) n.textContent = text;
    return n;
  };

  const TEMPLATES = {
    'Blank': '# {{title}}\n\n',
    'Meeting': '---\ntype: meeting\ndate: {{date}}\n---\n# {{title}}\n\n## Attendees\n- \n\n## Notes\n\n## Actions\n- [ ] \n',
    'Book': '---\ntype: book\ncreated: {{datetime}}\ntags: [book]\n---\n# {{title}}\n\n## Key ideas\n\n## Quotes\n> \n',
    'Decision': '---\ntype: decision\ndate: {{date}}\nstatus: open\n---\n# {{title}}\n\n## Context\n\n## Options\n\n## Decision\n',
  };

  let vault = load();           // { notes: {id:{id,content,created,modified}} }
  let index = {};
  let sidx = { postings: {}, docs: {}, N: 0 };
  let history = null;
  let current = null;           // open note id
  let mode = 'edit';
  let saveTimer = null;
  let acState = null;

  /* ---------- Persistence ---------- */
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY));
      if (v && v.notes) return v;
    } catch (_) {}
    const seed = {
      notes: {
        'Welcome': { id: 'Welcome', created: Date.now(), modified: Date.now(), content:
          '---\ntags: [guide]\n---\n# Welcome to OPTIMUS\n\nOPTIMUS keeps your thinking in plain Markdown.\n\n- Link ideas with [[Linking]] and aliases like [[Linking|links]].\n- Tag with #getting-started or in frontmatter.\n- Press **Ctrl+P** for every command, **Ctrl+O** to jump to a note.\n- Open **Graph** to see how your notes connect.\n- Open **Health** to find orphans and broken links.\n' },
        'Linking': { id: 'Linking', created: Date.now(), modified: Date.now(), content:
          '---\ntags: [guide, method]\n---\n# Linking\n\nA link is a [[Welcome]] to another idea. Backlinks show who points here.\n\nUnresolved links like [[Not written yet]] show up in Health so you can fix them.\n' },
      },
    };
    return seed;
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(vault));
    rebuild();
    host.runSave(vault.notes);
    syncFolder();
  }

  // Snapshot the content about to be replaced, at most every 15 seconds (coarse but cheap).
  function pushHistory(note) {
    note.history = V.pushSnapshot(note.history, note.content, Date.now(), { gap: 15000, max: 50 });
  }

  function showHistory() {
    if (!current) return;
    const note = vault.notes[current];
    const list = (note.history || []).slice().reverse();
    listModal(`History: ${current} (${list.length} snapshots)`, () => list.map((s) => ({
      label: new Date(s.at).toLocaleString(), hint: s.content.slice(0, 60).replace(/\s+/g, ' '), snap: s,
    })), (it) => {
      pushHistory(note);
      note.content = it.snap.content;
      $('#editor').value = note.content;
      save(); renderAll();
    });
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (current && vault.notes[current]) vault.notes[current].modified = Date.now();
      save();
      renderTree();
      renderSide();
    }, 250);
  }

  function rebuild() {
    index = C.buildIndex(vault.notes);
    const modified = {};
    for (const [id, n] of Object.entries(vault.notes)) modified[id] = n.modified || 0;
    sidx = V.buildSearchIndex(index, modified);
  }

  /* ---------- Notes ---------- */
  function createNote(id, content = '') {
    id = sanitize(id);
    if (!id) return null;
    if (vault.notes[id]) return id;
    vault.notes[id] = { id, content, created: Date.now(), modified: Date.now() };
    save();
    return id;
  }

  function sanitize(id) {
    return id.replace(/\\/g, '/').replace(/\.md$/i, '').replace(/[<>:"|?*]/g, '').replace(/^\/+|\/+$/g, '').trim();
  }

  function openNote(id) {
    if (!vault.notes[id]) return;
    if (current && current !== id) save();
    current = id;
    localStorage.setItem('optimus.last', id);
    $('#editor').value = vault.notes[id].content;
    $('#note-title').textContent = id;
    document.body.classList.remove('empty');
    renderAll();
    $('#editor').focus();
  }

  function deleteNote(id) {
    if (!confirm(`Delete "${id}"? This cannot be undone.`)) return;
    delete vault.notes[id];
    if (current === id) { current = null; $('#editor').value = ''; $('#note-title').textContent = 'No note open'; }
    save(); renderAll();
  }

  function renameNote(oldId) {
    const next = sanitize(prompt('Rename note to:', oldId) || '');
    if (!next || next === oldId || vault.notes[next]) return;
    // Update every [[oldBase]] link across the vault to the new name (keeps graph intact).
    const oldBase = C.baseName(oldId), newBase = C.baseName(next);
    for (const n of Object.values(vault.notes)) {
      n.content = n.content.replace(new RegExp(`\\[\\[${esc(oldBase)}(#[^\\]|]*)?(\\|[^\\]]*)?\\]\\]`, 'g'),
        (m, h = '', a = '') => (a ? `[[${newBase}${h}${a}]]` : `[[${newBase}${h}]]`));
    }
    vault.notes[next] = { ...vault.notes[oldId], id: next, modified: Date.now() };
    delete vault.notes[oldId];
    current = next;
    save(); openNote(next);
  }

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function dailyNote() {
    const d = new Date();
    const id = `Daily/${C.applyTemplate('{{date}}', { now: d })}`;
    if (!vault.notes[id]) createNote(id, `---\ntype: daily\n---\n# ${C.applyTemplate('{{date}}', { now: d })}\n\n## Log\n- \n\n## Tasks\n- [ ] \n`);
    openNote(id);
  }

  function newNote(prefix = '') {
    const name = prompt('New note name (use / for folders):', prefix);
    if (!name) return;
    const id = createNote(name);
    if (id) openNote(id);
  }

  /* ---------- Attachments (IndexedDB; files are too big for localStorage) ---------- */
  let dbp = null;
  function blobDb() {
    if (!window.indexedDB) return Promise.reject(new Error('IndexedDB is not available in this browser'));
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open('optimus-attachments', 2);
      r.onupgradeneeded = () => {
        for (const s of ['files', 'meta']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function blobTx(mode, make, store = 'files') {
    const d = await blobDb();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = make(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  }
  const putBlob = (name, blob) => blobTx('readwrite', (s) => s.put(blob, name));
  const getBlob = (name) => blobTx('readonly', (s) => s.get(name));
  const listBlobs = () => blobTx('readonly', (s) => s.getAllKeys());
  const delBlob = (name) => blobTx('readwrite', (s) => s.delete(name));
  const metaGet = (k) => blobTx('readonly', (s) => s.get(k), 'meta');
  const metaSet = (k, v) => blobTx('readwrite', (s) => s.put(v, k), 'meta');

  async function importAttachment(file) {
    await putBlob(file.name, file);
    if (current) {
      const note = vault.notes[current];
      pushHistory(note);
      note.content += `\n![[${file.name}]]\n`;
      $('#editor').value = note.content;
      save(); renderAll();
    }
  }

  async function hydrateEmbeds(root, depth) {
    for (const node of root.querySelectorAll('.embed')) {
      const name = node.dataset.embed, kind = node.dataset.kind;
      if (kind === 'note') {
        if (depth > 0) { node.textContent = '↪ ' + name; continue; }
        const target = C.resolveLink(name, vault.notes);
        if (!target) { node.textContent = 'Missing note: ' + name; continue; }
        const wrap = el('div', { className: 'embedded' });
        wrap.innerHTML = C.renderMarkdown(vault.notes[target].content);
        node.replaceWith(wrap);
        hydrateEmbeds(wrap, depth + 1);
        continue;
      }
      let blob = null;
      try { blob = await getBlob(name); } catch (_) {}
      if (!blob) { node.textContent = 'Missing attachment: ' + name + ' (import it again)'; continue; }
      const url = URL.createObjectURL(blob);
      let media;
      if (kind === 'image') media = el('img', { src: url, alt: name });
      else if (kind === 'audio') media = el('audio', { src: url, controls: true });
      else if (kind === 'video') media = el('video', { src: url, controls: true });
      else media = el('iframe', { src: url, title: name });
      node.replaceWith(media);
    }
  }

  async function attachmentList() {
    openOverlay('Attachments');
    let names = [];
    try { names = await listBlobs(); } catch (e) { names = []; }
    const body = $('#modal-body');
    body.innerHTML = '';
    if (!names.length) body.appendChild(el('div', { className: 'muted' }, 'No attachments yet. Use Import to add PDF, audio, or image files.'));
    names.forEach((n) => {
      const row = el('div', { className: 'item' });
      const del = el('button', { textContent: 'Delete' });
      row.append(el('span', {}, n), del);
      del.onclick = async (e) => { e.stopPropagation(); if (confirm(`Delete ${n}?`)) { await delBlob(n); attachmentList(); } };
      body.appendChild(row);
    });
  }

  /* ---------- Rendering ---------- */
  function renderAll() {
    document.body.classList.toggle('empty', !current);
    rebuild();
    updateHealthPill();
    renderTree();
    renderPreview();
    renderSide();
  }

  function renderTree() {
    const filter = $('#filter').value.trim().toLowerCase();
    const tree = $('#tree');
    tree.innerHTML = '';
    const groups = {};
    for (const id of Object.keys(vault.notes).sort()) {
      if (filter && !id.toLowerCase().includes(filter)) continue;
      const f = C.folderOf(id) || '(root)';
      (groups[f] = groups[f] || []).push(id);
    }
    for (const f of Object.keys(groups).sort()) {
      tree.appendChild(el('div', { className: 'folder' }, f));
      for (const id of groups[f]) {
        const item = el('div', { className: 'note-item' + (id === current ? ' active' : ''), title: id }, C.baseName(id));
        item.onclick = () => openNote(id);
        item.oncontextmenu = (e) => { e.preventDefault(); noteMenu(id); };
        tree.appendChild(item);
      }
    }
  }

  function noteMenu(id) {
    showModal(`Actions: ${id}`, [
      { label: 'Open', run: () => openNote(id) },
      { label: 'Rename', run: () => renameNote(id) },
      { label: 'Duplicate', run: () => { const n = createNote(id + ' copy', vault.notes[id].content); openNote(n); } },
      { label: 'Delete', run: () => deleteNote(id) },
    ]);
  }

  function renderPreview() {
    const body = $('#editor').value;
    const html = C.renderMarkdown(body);
    const pv = $('#preview');
    pv.innerHTML = html;
    hydrateEmbeds(pv, 0);
    pv.querySelectorAll('a.wikilink').forEach((a) => {
      const target = C.resolveLink(a.dataset.note, vault.notes);
      if (!target) a.classList.add('missing');
      a.onclick = (e) => { e.preventDefault(); if (target) openNote(target); else if (confirm(`Create "${a.dataset.note}"?`)) openNote(createNote(a.dataset.note)); };
    });
  }

  function renderSide() {
    const n = current && index[current];
    const props = $('#props'), bl = $('#backlinks'), out = $('#outgoing'), sug = $('#suggest'), tg = $('#tags'), ol = $('#outline');
    [props, bl, out, sug, tg, ol].forEach((x) => (x.innerHTML = ''));
    $('#bl-count').textContent = n ? `(${n.backlinks.length})` : '';
    if (!n) return;

    renderProps(n, props);

    const li = (id, text) => { const x = el('li', {}, text); x.onclick = () => openNote(id); return x; };
    if (!n.backlinks.length) bl.appendChild(el('li', { className: 'muted' }, 'None yet'));
    n.backlinks.forEach((id) => bl.appendChild(li(id, index[id].title)));
    if (!n.outgoing.length) out.appendChild(el('li', { className: 'muted' }, 'None'));
    n.outgoing.forEach((id) => out.appendChild(li(id, index[id].title)));
    n.unresolved.forEach((t) => out.appendChild(el('li', { className: 'muted' }, `⚠ ${t}`)));

    const sugg = C.suggestLinks(current, index);
    if (!sugg.length) sug.appendChild(el('li', { className: 'muted' }, 'No unlinked mentions'));
    sugg.slice(0, 12).forEach((s) => {
      const x = el('li', { title: 'Click to link this mention' }, `＋ ${s.title}`);
      x.onclick = () => linkMention(s.title);
      sug.appendChild(x);
    });

    n.tags.forEach((t) => tg.appendChild(el('span', { className: 'chip', onclick: () => showTag(t) }, '#' + t)));
    if (!n.tags.length) tg.appendChild(el('span', { className: 'muted' }, 'No tags'));

    C.outline(n.body).forEach((h) => ol.appendChild(el('li', { style: `padding-left:${(h.level - 1) * 10}px`, onclick: () => jumpTo(h.text) }, h.text)));
  }

  function renderProps(n, box) {
    const add = el('button', { textContent: '+ property', onclick: addProperty });
    for (const [k, raw] of Object.entries(n.data)) {
      const type = V.typeFor(k, vault.types);
      const { value } = V.parseTyped(raw, type);
      const row = el('div', { className: 'prop' });
      const label = el('span', { className: 'k', title: 'Key' }, k);
      const badge = el('span', { className: 'badge', title: 'Click to change type', textContent: type });
      badge.onclick = () => changeType(k, type);
      let input;
      if (type === 'checkbox') {
        input = el('input', { type: 'checkbox', checked: value });
        input.onchange = () => setProp(k, input.checked, 'checkbox');
      } else if (type === 'number') {
        input = el('input', { type: 'number', value: String(value) });
        input.onchange = () => { const p = V.parseTyped(input.value, 'number'); if (!p.ok) { alert('Not a number'); input.value = raw; return; } setProp(k, p.value, 'number'); };
      } else if (type === 'date') {
        input = el('input', { type: 'date', value: String(value) });
        input.onchange = () => setProp(k, input.value, 'date');
      } else if (type === 'multitext' || type === 'aliases' || type === 'tags') {
        input = el('input', { type: 'text', value: (value || []).join(', ') });
        input.onchange = () => setProp(k, input.value.split(',').map((s) => s.trim()).filter(Boolean), type);
      } else {
        input = el('input', { type: 'text', value: String(value) });
        input.onchange = () => setProp(k, input.value, 'text');
      }
      row.append(label, input, badge);
      box.appendChild(row);
    }
    if (!Object.keys(n.data).length) box.appendChild(el('div', { className: 'muted' }, 'No properties'));
    box.appendChild(add);
  }

  function setProp(key, value, type) {
    const note = vault.notes[current];
    if (!note) return;
    pushHistory(note);
    vault.types = vault.types || {};
    vault.types[key] = type;
    note.content = V.setProperty(note.content, key, value, type, C.parseFrontmatter);
    $('#editor').value = note.content;
    save(); renderAll();
  }

  function changeType(key, current) {
    const next = prompt(`Type for "${key}": ${V.PROPERTY_TYPES.join(', ')}`, current);
    if (!next || !V.PROPERTY_TYPES.includes(next.trim())) return;
    vault.types = vault.types || {};
    vault.types[key] = next.trim();
    save(); renderAll();
  }

  function addProperty() {
    const key = (prompt('Property name:') || '').trim();
    if (!key || !current) return;
    const type = (prompt(`Type (${V.PROPERTY_TYPES.join(', ')}):`, 'text') || 'text').trim();
    setProp(key, V.parseTyped('', V.PROPERTY_TYPES.includes(type) ? type : 'text').value, V.PROPERTY_TYPES.includes(type) ? type : 'text');
  }

  function linkMention(title) {
    const note = vault.notes[current];
    const re = new RegExp(`(^|[^\\w\\[])(${esc(title)})(?![\\w\\]])`, 'i');
    const { data, body } = C.parseFrontmatter(note.content);
    const newBody = body.replace(re, (m, p, t) => `${p}[[${title}|${t}]]`);
    const fm = C.stringifyFrontmatter(data);
    note.content = fm + newBody;
    $('#editor').value = note.content;
    save(); renderAll();
  }

  function jumpTo(text) {
    const ed = $('#editor');
    const i = ed.value.indexOf(text);
    if (i >= 0) { ed.focus(); ed.setSelectionRange(i, i); ed.scrollTop = ed.value.slice(0, i).split('\n').length * 24 - 80; }
  }

  function setMode(m) {
    mode = m;
    document.body.dataset.mode = m;
    ['edit', 'split', 'read'].forEach((k) => $('#mode-' + k).classList.toggle('on', k === m));
    if (m !== 'edit') renderPreview();
  }

  /* ---------- Editor events ---------- */
  $('#editor').addEventListener('input', (e) => {
    if (!current) return;
    pushHistory(vault.notes[current]);
    vault.notes[current].content = e.target.value;
    scheduleSave();
    renderPreview();
    maybeAutocomplete();
  });

  $('#editor').addEventListener('keydown', (e) => {
    if (acState && !$('#ac').classList.contains('hidden')) {
      const items = [...$('#ac').children];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        acState.i = (acState.i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((x, i) => x.classList.toggle('sel', i === acState.i));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acAccept(items[acState.i]?.dataset.id); return; }
      if (e.key === 'Escape') { hideAc(); return; }
    }
    if (e.key === 'Tab' && !e.shiftKey) {
      const ed = e.target, s = ed.selectionStart;
      const lineStart = ed.value.lastIndexOf('\n', s - 1) + 1;
      if (/^\s*[-*] /.test(ed.value.slice(lineStart, lineStart + 4)) || ed.value.slice(lineStart).startsWith('  ')) {
        e.preventDefault();
        ed.setRangeText('  ', lineStart, lineStart, 'end');
        ed.dispatchEvent(new Event('input'));
      }
    }
  });

  function maybeAutocomplete() {
    const ed = $('#editor');
    const before = ed.value.slice(0, ed.selectionStart);
    const m = /\[\[([^\]\n|]*)$/.exec(before);
    if (!m) return hideAc();
    const q = m[1].toLowerCase();
    const matches = Object.values(index).filter((n) => n.title.toLowerCase().includes(q) || n.id.toLowerCase().includes(q)).slice(0, 8);
    const box = $('#ac');
    box.innerHTML = '';
    const list = matches.length ? matches : [{ id: '__new__', title: `Create “${m[1] || 'new note'}”` }];
    list.forEach((n) => {
      const d = el('div', { dataset: { id: n.id } }, n.id === '__new__' ? n.title : n.id);
      d.onmousedown = (ev) => { ev.preventDefault(); acAccept(n.id, m[1]); };
      box.appendChild(d);
    });
    acState = { i: 0, query: m[1] };
    box.firstChild.classList.add('sel');
    const rect = caretRect(ed);
    box.style.left = rect.left + 'px';
    box.style.top = rect.top + 'px';
    box.classList.remove('hidden');
  }

  function acAccept(id, typed) {
    const ed = $('#editor');
    const start = ed.value.lastIndexOf('[[', ed.selectionStart) + 2;
    let target = id;
    if (id === '__new__') target = sanitize(acState.query || 'Untitled');
    if (target !== '__new__') {
      if (!vault.notes[target] && id === '__new__') createNote(target);
      const label = C.baseName(target);
      const insert = `${target}]]`;
      ed.setRangeText(insert, start, ed.selectionStart, 'end');
      if (label !== target) {/* keep full path link */}
      vault.notes[current].content = ed.value;
      scheduleSave(); hideAc(); renderPreview();
    }
  }

  function hideAc() { $('#ac').classList.add('hidden'); acState = null; }

  function caretRect(ed) {
    const r = ed.getBoundingClientRect();
    const lines = ed.value.slice(0, ed.selectionStart).split('\n');
    return { left: Math.min(r.left + 60 + lines[lines.length - 1].length * 8, r.right - 240), top: Math.min(r.top + 40 + lines.length * 24, window.innerHeight - 240) };
  }

  $('#filter').addEventListener('input', renderTree);
  $('#btn-new').onclick = () => newNote();
  $('#btn-daily').onclick = dailyNote;
  $('#btn-palette').onclick = () => palette();
  $('#btn-graph').onclick = () => showGraph();
  $('#btn-health').onclick = () => showHealth();
  $('#mode-edit').onclick = () => setMode('edit');
  $('#mode-split').onclick = () => setMode('split');
  $('#mode-read').onclick = () => setMode('read');

  /* ---------- Modal helpers ---------- */
  function openOverlay(title) {
    $('#overlay').classList.remove('hidden');
    $('#modal-input').value = '';
    $('#modal-input').placeholder = title || '';
    setTimeout(() => $('#modal-input').focus(), 0);
  }
  function closeOverlay() { $('#overlay').classList.add('hidden'); $('#modal-body').innerHTML = ''; modalKeys = null; }

  let modalKeys = null;
  function listModal(title, items, onPick, query = '') {
    openOverlay(title);
    const input = $('#modal-input');
    const body = $('#modal-body');
    let sel = 0, shown = [];
    const draw = () => {
      body.innerHTML = '';
      shown.forEach((it, i) => {
        const row = el('div', { className: 'item' + (i === sel ? ' sel' : '') });
        row.append(el('span', {}, it.label), el('small', {}, it.hint || ''));
        row.onclick = () => { closeOverlay(); onPick(it); };
        body.appendChild(row);
      });
      if (!shown.length) body.appendChild(el('div', { className: 'muted' }, 'No matches'));
    };
    const refresh = () => {
      const q = input.value;
      shown = items(q).slice(0, 50);
      sel = 0; draw();
    };
    input.oninput = refresh;
    modalKeys = (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, shown.length - 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
      else if (e.key === 'Enter') { const it = shown[sel]; if (it) { closeOverlay(); onPick(it); } }
      else if (e.key === 'Escape') closeOverlay();
    };
    input.value = query;
    refresh();
  }

  function showModal(title, actions) {
    listModal(title, () => actions.map((a) => ({ label: a.label, run: a.run })), (it) => it.run(), '');
  }

  $('#overlay').addEventListener('mousedown', (e) => { if (e.target.id === 'overlay') closeOverlay(); });
  $('#modal-input').addEventListener('keydown', (e) => { if (modalKeys) modalKeys(e); });

  function quickSwitch() {
    listModal('Jump to note…', (q) => {
      const hits = q ? V.searchIndex(sidx, q, { limit: 50 }).map((r) => ({ label: r.title, hint: r.id, id: r.id }))
        : Object.values(index).map((n) => ({ label: n.title, hint: n.id, id: n.id }));
      return hits;
    }, (it) => openNote(it.id));
  }

  function palette() {
    const cmds = [
      ...COMMANDS,
      ['New note', () => newNote()], ['Daily note', dailyNote],
      ['Insert template', insertTemplate], ['Graph view', showGraph],
      ['Vault health', showHealth], ['Global search', globalSearch],
      ['Toggle theme', toggleTheme],
      ['Rename current note', () => current && renameNote(current)],
      ['Delete current note', () => current && deleteNote(current)],
      ['Random note', () => { const ids = Object.keys(vault.notes); openNote(ids[Math.floor(Math.random() * ids.length)]); }],
      ['Import / export', showIO],
      ['Smart views', showViews],
      ['Query vault…', showQuery],
      ['Find duplicates', showDuplicates],
      ['Tag taxonomy', showTags],
      ['Export AI context pack', showAiPack],
      ['Settings (features)', showSettings],
      ['Move note to Fleeting', () => moveStage('fleeting')],
      ['Move note to Literature', () => moveStage('literature')],
      ['Move note to Permanent', () => moveStage('permanent')],
      ['New Zettelkasten note', newZkNote],
      ['Lint vault (wiki-lint)', runLint],
      ['Assistant: status and upgrades', showAssistant],
      ['Ask AI about my vault', askAI],
      ['Sync to cloud', cloudPush],
      ['Load from cloud', cloudPull],
      ['Cloud sync token', cloudSettings],
      ['Check tags against taxonomy', checkTaxonomy],
      ['Insert table (query view)', insertTable],
      ['Export site as zip', exportSite],
      ['Open folder as vault', openFolderVault],
      ['Reconnect vault folder', reconnectFolder],
      ['Plugins', showPlugins],
      ['History: restore a snapshot', showHistory],
      ['Attachments: list and delete', attachmentList],
      ['Import attachment or note file', () => $('#file-in').click()],
    ].filter(([label]) => !gated(label));
    listModal('Command palette…', (q) => cmds.filter(([l]) => l.toLowerCase().includes(q.toLowerCase())).map(([label, run]) => ({ label, run })), (it) => it.run());
  }

  function toggleTheme() {
    document.body.dataset.theme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('optimus.theme', document.body.dataset.theme);
  }

  function insertTemplate() {
    listModal('Insert template…', (q) => Object.keys(TEMPLATES).filter((k) => k.toLowerCase().includes(q.toLowerCase())).map((k) => ({ label: k, hint: 'template', key: k })), (it) => {
      if (!current) return;
      const ed = $('#editor');
      const text = C.applyTemplate(TEMPLATES[it.key], { title: current.split('/').pop() });
      ed.setRangeText(text, ed.selectionStart, ed.selectionEnd, 'end');
      vault.notes[current].content = ed.value; scheduleSave(); renderPreview();
    });
  }

  function globalSearch() {
    listModal('Search vault…', (q) => V.searchIndex(sidx, q, { limit: 40 }).map((r) => ({ label: r.title, hint: r.snippet, id: r.id })), (it) => openNote(it.id));
  }

  function showTag(tag) {
    const ids = Object.values(index).filter((n) => n.tags.includes(tag));
    listModal(`#${tag}`, (q) => ids.filter((n) => n.title.toLowerCase().includes(q.toLowerCase())).map((n) => ({ label: n.title, hint: n.id, id: n.id })), (it) => openNote(it.id));
  }

  function showHealth() {
    const h = C.health(index);
    openOverlay('Vault health');
    const body = $('#modal-body');
    body.innerHTML = '';
    body.append(
      el('div', { className: 'big' }, `${h.score}`),
      el('div', { className: 'muted' }, 'health score'),
      el('div', {}, `${h.count} notes · ${h.words} words · ${h.links} links · ${h.density} links/note`),
      sectionList('Orphans (no links in or out)', h.orphans, (id) => openNote(id)),
      sectionList('Unresolved links', h.unresolved.map((u) => `${u.target}  ← ${u.from}`), (t) => {
        const target = h.unresolved.find((u) => t.startsWith(u.target));
        if (target && confirm(`Create "${target.target}"?`)) openNote(createNote(target.target));
      }),
      sectionList('Notes without tags', h.noTags, (id) => openNote(id)),
    );
    $('#modal-input').style.display = 'none';
    setTimeout(() => { $('#modal-input').style.display = ''; }, 0);
  }

  function sectionList(title, items, onPick) {
    const wrap = el('div', { style: 'margin-top:10px' });
    wrap.appendChild(el('div', { className: 'muted' }, `${title} (${items.length})`));
    items.slice(0, 40).forEach((t) => {
      const row = el('div', { className: 'item' }, t);
      row.onclick = () => { closeOverlay(); onPick(t); };
      wrap.appendChild(row);
    });
    return wrap;
  }

  function showGraph() {
    openOverlay('Graph');
    const body = $('#modal-body');
    body.innerHTML = '';
    const tags = C.allTags(index).slice(0, 12);
    const bar = el('div', {});
    const sel = el('select', {});
    sel.append(el('option', { value: '' }, 'All notes'));
    tags.forEach(([t]) => sel.append(el('option', { value: t }, '#' + t)));
    bar.append(el('span', { className: 'muted' }, 'Filter: '), sel);
    const canvas = el('canvas', { id: 'graph', width: 900, height: 540 });
    body.append(bar, canvas);
    const g = graph(canvas, sel.value);
    sel.onchange = () => g.load(sel.value);
    $('#modal-input').style.display = 'none';
    setTimeout(() => { $('#modal-input').style.display = ''; }, 0);
  }

  function graph(canvas, tagFilter) {
    const ctx = canvas.getContext('2d');
    let nodes = [], edges = [], drag = null, hover = null, raf = 0, ticks = 0;
    const css = () => getComputedStyle(document.body);
    function load(tag) {
      const d = C.graphData(index, tag);
      nodes = d.nodes.map((n, i) => ({ ...n, x: 450 + Math.cos(i) * 200 + Math.random() * 20, y: 270 + Math.sin(i) * 200 + Math.random() * 20, vx: 0, vy: 0 }));
      const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
      edges = d.edges.map((e) => ({ a: byId[e.source], b: byId[e.target] })).filter((e) => e.a && e.b);
      ticks = 0; cancelAnimationFrame(raf); step();
    }
    function step() {
      const k = nodes.length;
      for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
        const a = nodes[i], b = nodes[j];
        let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 0.01;
        const f = 1800 / d2, d = Math.sqrt(d2);
        dx /= d; dy /= d;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
      for (const e of edges) {
        const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - 90) * 0.02;
        e.a.vx += dx / d * f; e.a.vy += dy / d * f; e.b.vx -= dx / d * f; e.b.vy -= dy / d * f;
      }
      for (const n of nodes) {
        n.vx += (450 - n.x) * 0.002; n.vy += (270 - n.y) * 0.002;
        if (drag === n) { n.vx = 0; n.vy = 0; continue; }
        n.vx *= 0.85; n.vy *= 0.85; n.x += n.vx; n.y += n.vy;
      }
      draw();
      if (++ticks < 400 || drag) raf = requestAnimationFrame(step);
    }
    function draw() {
      const c = css();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = c.getPropertyValue('--line') || '#444';
      ctx.lineWidth = 1;
      for (const e of edges) { ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y); ctx.lineTo(e.b.x, e.b.y); ctx.stroke(); }
      const palette = ['#7c5cff', '#2ec4b6', '#f4a261', '#e76f51', '#8ab17d', '#e4576e'];
      for (const n of nodes) {
        const r = 4 + Math.min(n.degree, 10) * 1.2;
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = n.tag ? palette[hash(n.tag) % palette.length] : '#8a8c99';
        ctx.fill();
        if (n === hover || n.degree > 2) {
          ctx.fillStyle = c.getPropertyValue('--fg') || '#ddd';
          ctx.font = '12px system-ui';
          ctx.fillText(n.label, n.x + r + 3, n.y + 4);
        }
      }
    }
    const hash = (s) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const pos = (ev) => { const r = canvas.getBoundingClientRect(); return { x: (ev.clientX - r.left) * canvas.width / r.width, y: (ev.clientY - r.top) * canvas.height / r.height }; };
    const pick = (p) => nodes.find((n) => Math.hypot(n.x - p.x, n.y - p.y) < 10 + n.degree);
    canvas.onmousedown = (ev) => { drag = pick(pos(ev)) || null; if (drag) { ticks = 0; step(); } };
    canvas.onmousemove = (ev) => { const p = pos(ev); if (drag) { drag.x = p.x; drag.y = p.y; } hover = pick(p); canvas.style.cursor = hover ? 'pointer' : 'grab'; if (drag || hover) draw(); };
    canvas.onmouseup = (ev) => { const p = pos(ev); const n = pick(p); const moved = drag && n === drag; drag = null; if (n && moved) { closeOverlay(); openNote(n.id); } };
    load(tagFilter);
    return { load };
  }

  function showIO() {
    listModal('Import / export', () => [
      { label: 'Import Markdown files', hint: '.md', run: () => $('#file-in').click() },
      { label: 'Export vault as JSON', hint: 'backup', run: exportJSON },
      { label: 'Export current note as .md', hint: 'download', run: exportCurrent },
      { label: 'Toggle theme', hint: 'dark / light', run: toggleTheme },
    ], (it) => it.run());
  }

  function download(name, text, type = 'text/plain') {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function exportJSON() { download('optimus-vault.json', JSON.stringify(vault, null, 2), 'application/json'); }
  function exportCurrent() { if (current) download(C.baseName(current) + '.md', vault.notes[current].content); }

  $('#file-in').addEventListener('change', async (e) => {
    for (const f of e.target.files) {
      if (f.name.endsWith('.md')) createNote(sanitize(f.name), await f.text());
      else if (f.name.endsWith('.json')) {
        try { const v = JSON.parse(await f.text()); if (v.notes) Object.assign(vault.notes, v.notes); } catch (_) {}
      } else if (V.attachmentKind(f.name)) await importAttachment(f);
      else alert(`Skipped ${f.name}: unsupported type`);
    }
    e.target.value = '';
    save(); renderAll();
  });

  /* ---------- Global shortcuts ---------- */
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); showHealth(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); globalSearch(); }
    else if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); palette(); }
    else if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); quickSwitch(); }
    else if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); showGraph(); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); dailyNote(); }
    else if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newNote(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'v') { e.preventDefault(); showViews(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'q') { e.preventDefault(); showQuery(); }
    else if (mod && e.key === '\\') { e.preventDefault(); setMode(mode === 'edit' ? 'split' : 'edit'); }
    else if (e.key === 'Escape' && !$('#overlay').classList.contains('hidden')) closeOverlay();
  });

  /* ---------- v2 features ---------- */
  function gated(label) {
    const map = { 'Graph view': 'graph', 'Vault health': 'health', 'Daily note': 'daily-notes', 'Smart views': 'smartViews',
      'Query vault…': 'smartViews', 'Export AI context pack': 'aiPack', 'New Zettelkasten note': 'zk-prefixer',
      'Move note to Fleeting': 'lifecycle', 'Move note to Literature': 'lifecycle', 'Move note to Permanent': 'lifecycle' };
    return map[label] ? !feat(map[label]) : false;
  }

  function applyFeatureVisibility() {
    $('#btn-graph').classList.toggle('hidden', !feat('graph'));
    $('#btn-health').classList.toggle('hidden', !feat('health'));
    $('#btn-daily').classList.toggle('hidden', !feat('daily-notes'));
    $('#btn-views').classList.toggle('hidden', !feat('smartViews'));
  }

  function newZkNote() {
    const title = prompt('Note title (a Zettelkasten ID is added):', '');
    if (!title) return;
    const id = createNote(F.withZkPrefix(title.trim(), new Date()));
    if (id) openNote(id);
  }

  function moveStage(stage) {
    if (!current) return;
    const target = F.moveToStage(current, stage, vault.notes);
    if (!target) { alert('Cannot move: already in that stage or a note with that name exists.'); return; }
    vault.notes[target] = { ...vault.notes[current], id: target, modified: Date.now() };
    delete vault.notes[current];
    current = target;
    save(); openNote(target);
  }

  function showViews() {
    const views = F.smartViews(index);
    listModal('Smart views…', (q) => views.filter((v) => v.name.toLowerCase().includes(q.toLowerCase()))
      .map((v) => ({ label: v.name, hint: String(v.ids.length), view: v })), (it) => showIdsList(it.view.name, it.view.ids));
  }

  function showIdsList(title, ids) {
    listModal(`${title} (${ids.length})`, (q) => ids.filter((id) => id.toLowerCase().includes(q.toLowerCase()))
      .map((id) => ({ label: C.baseName(id), hint: id, id })), (it) => openNote(it.id));
  }

  function showQuery() {
    listModal('Query: tag:x folder:x prop:k=v has:lead has:links text:word', (q) => {
      if (!q.trim()) return [];
      const ids = F.query(index, q);
      return ids.map((id) => ({ label: C.baseName(id), hint: id, id }));
    }, (it) => openNote(it.id));
  }

  function showDuplicates() {
    const r = W.dedupCandidates(index);
    if (r.skipped) { alert(r.skipped); return; }
    listModal(`Duplicate candidates (${r.pairs.length}), audit only`, (q) => r.pairs.filter((p) => p.a.includes(q) || p.b.includes(q))
      .map((p) => ({ label: `${C.baseName(p.a)}  ≈  ${C.baseName(p.b)}`, hint: `${p.confidence} ${p.score}`, pair: p })),
      (it) => openNote(it.pair.a));
  }

  function showTags() {
    const tree = F.tagTree(index);
    const rows = [];
    const walk = (node, depth, prefix) => Object.entries(node).forEach(([k, v]) => {
      const full = prefix ? `${prefix}/${k}` : k;
      rows.push({ label: '  '.repeat(depth) + '#' + full, hint: String(v._count), tag: full });
      walk(v._children, depth + 1, full);
    });
    walk(tree, 0, '');
    listModal('Tag taxonomy: pick a tag to rename or merge', (q) => rows.filter((r) => r.tag.includes(q.toLowerCase())), (it) => {
      const to = prompt(`Rename / merge #${it.tag} into:`, it.tag);
      if (!to || to === it.tag) return;
      const changed = F.renameTag(vault.notes, it.tag, to.trim());
      save(); renderAll();
      alert(`Updated ${changed} note(s).`);
    });
  }

  function showAiPack() {
    const sets = [
      { label: 'Current note and its links', ids: current ? [current, ...(index[current]?.outgoing || [])] : [] },
      { label: 'Whole vault', ids: Object.keys(index) },
      { label: 'Fleeting notes', ids: F.query(index, 'folder:1_Fleeting') },
      { label: 'Permanent notes', ids: F.query(index, 'folder:3_Permanent') },
    ];
    listModal('Export AI context pack…', () => sets.map((s) => ({ label: s.label, hint: `${s.ids.length} notes`, s })), (it) => {
      const pack = F.contextPack(index, it.s.ids);
      download('optimus-context-pack.md', pack.text, 'text/markdown');
      if (pack.skipped) alert(`Included ${pack.included.length} notes; ${pack.skipped} skipped to stay under the size limit.`);
    });
  }

  function showSettings() {
    const st = featureState();
    const rows = [...new Set([...CORE_PLUGINS, ...Object.keys(FEATURE_DEFAULTS)])];
    listModal('Settings: core plugins (☑ on, ☐ off)', (q) => rows.filter((k) => k.includes(q.toLowerCase())).map((k) => ({
      label: `${st[k] !== false ? '☑' : '☐'} ${k}`,
      hint: IMPLEMENTED.has(k) || FEATURE_DEFAULTS[k] !== undefined ? 'active' : 'not built yet (no effect)',
      key: k,
    })), (it) => {
      const next = { ...featureState(), [it.key]: featureState()[it.key] === false };
      localStorage.setItem(PLUGIN_KEY, JSON.stringify(next));
      applyFeatureVisibility();
      showSettings();
    });
  }

  function showQueryShortcut() { showQuery(); }

  function showTools() {
    listModal('Tools', () => [
      { label: 'Import / export', hint: 'I/O', run: showIO },
      { label: 'Settings', hint: 'features', run: showSettings },
      { label: 'Find duplicates', hint: 'dedup', run: showDuplicates },
      { label: 'Tag taxonomy', hint: 'tags', run: showTags },
      { label: 'AI context pack', hint: 'export', run: showAiPack },
      { label: 'History: restore a snapshot', hint: 'file recovery', run: showHistory },
      { label: 'Attachments', hint: 'PDF, audio, images', run: attachmentList },
      { label: 'Assistant: status and upgrades', hint: 'no API key', run: showAssistant },
      { label: 'Ask AI about my vault', hint: 'Gemini', run: askAI },
      { label: 'Sync to cloud', hint: 'Neon', run: cloudPush },
      { label: 'Load from cloud', hint: 'Neon', run: cloudPull },
      { label: 'Cloud sync token', hint: 'stored in this browser', run: cloudSettings },
      { label: 'Lint vault', hint: 'wiki-lint', run: runLint },
      { label: 'Tag check', hint: 'taxonomy', run: checkTaxonomy },
      { label: 'Insert table', hint: 'query view', run: insertTable },
      { label: 'Export site zip', hint: 'publish', run: exportSite },
      { label: 'Open folder vault', hint: 'File System Access', run: openFolderVault },
      { label: 'Plugins', hint: 'install / enable', run: showPlugins },
      { label: 'Toggle theme', hint: 'theme', run: toggleTheme },
    ], (it) => it.run());
  }

  $('#btn-views').onclick = showViews;
  $('#health') && ($('#health').onclick = showAssistant);
  $('#btn-query').onclick = showQueryShortcut;
  $('#btn-tools').onclick = showTools;

  // Plugin API: extend OPTIMUS from a script loaded after the app.
  window.OPTIMUS_API = {
    registerCommand: (label, run) => COMMANDS.push([label, run]),
    onSave: (fn) => host.onSave(fn),
  };

  /* ---------- Wiki maintenance (wiki-lint, wiki-dedup, tag-taxonomy) ---------- */
  function newNoteWith(name, content) {
    const id = createNote(name, content);
    if (id) openNote(id);
  }

  function runLint() {
    const f = W.lint(index);
    newNoteWith(`_reports/Lint ${new Date().toISOString().slice(0, 10)}`, `---\ntype: report\n---\n${W.lintReport(f)}\n`);
  }

  function checkTaxonomy() {
    const tx = vault.notes['_meta/taxonomy'];
    if (!tx) { alert('Create a note named _meta/taxonomy first (one "alias -> canonical" per line, plus "canonical: a, b, c").'); return; }
    const taxonomy = W.parseTaxonomy(tx.content);
    const rows = [];
    for (const n of Object.values(index)) {
      if (n.id.startsWith('_meta/')) continue;
      const r = W.applyTaxonomy(n.tags, taxonomy);
      if (r.tags.join(',') !== n.tags.join(',') || r.unknown.length || r.suggestDrop.length) rows.push({ id: n.id, r });
    }
    const lines = ['# Tag check', '', `Pages needing changes: ${rows.length}`, ''];
    for (const { id, r } of rows) lines.push(`- ${id}: suggested → ${r.tags.join(', ')}${r.unknown.length ? ` (unknown: ${r.unknown.join(', ')})` : ''}${r.suggestDrop.length ? ` (drop: ${r.suggestDrop.join(', ')})` : ''}`);
    newNoteWith(`_reports/Tag check ${new Date().toISOString().slice(0, 10)}`, `---\ntype: report\n---\n${lines.join('\n')}\n`);
    if (rows.length && confirm(`Apply the ${rows.length} suggested tag changes? Each page's tags list is replaced. Review the report first if unsure.`)) {
      for (const { id, r } of rows) {
        const note = vault.notes[id];
        pushHistory(note);
        note.content = V.setProperty(note.content, 'tags', r.tags, 'tags', C.parseFrontmatter);
      }
      save(); renderAll();
    }
  }

  function insertTable() {
    if (!current) { alert('Open a note first.'); return; }
    const q = prompt('Query (e.g. tag:ml folder:concepts). Empty means all notes:', '');
    if (q === null) return;
    const cols = (prompt('Columns, comma separated (title, folder, tags, or any property):', 'title,folder,tags') || 'title')
      .split(',').map((s) => s.trim()).filter(Boolean);
    const ids = q.trim() ? F.query(index, q) : Object.keys(index).sort();
    const md = PUB.tableMarkdown(PUB.tableRows(index, ids, cols));
    const ed = $('#editor');
    ed.setRangeText('\n' + md + '\n', ed.selectionStart, ed.selectionEnd, 'end');
    pushHistory(vault.notes[current]);
    vault.notes[current].content = ed.value;
    scheduleSave(); renderPreview();
  }

  function exportSite() {
    const files = PUB.siteFiles(index, vault.notes, { title: 'OPTIMUS site' });
    const bytes = Z.buildZip(files);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
    const link = el('a', { href: url, download: 'optimus-site.zip' });
    document.body.appendChild(link); link.click(); link.remove();
    setStatus(`Exported ${files.length} files`);
  }

  /* ---------- Folder vault (File System Access API) ---------- */
  let folder = null;
  let fsSnapshot = {};

  function setStatus(text) { const s = $('#status'); if (s) s.textContent = text; }

  function attachFolderNotes(read, dir) {
    folder = dir;
    vault.notes = read.notes;
    fsSnapshot = Object.fromEntries(Object.entries(read.notes).map(([id, n]) => [id, n.content]));
    vault.folder = dir.name;
    current = null;
  }

  async function openFolderVault() {
    if (!FS.supported()) { alert('Folder vaults need Chrome or Edge, or the OPTIMUS desktop app.'); return; }
    let dir;
    try { dir = await FS.pickFolder(); } catch (e) { return; }
    const read = await FS.readVault(dir);
    const count = Object.keys(read.notes).length;
    if (!confirm(`Use "${dir.name}" as your vault? It has ${count} notes. Notes in browser storage will be replaced by the folder's contents.`)) return;
    attachFolderNotes(read, dir);
    for (const att of read.attachments) await putBlob(att.name, att.file);
    await metaSet('folder', dir);
    save(); renderAll();
    const first = Object.keys(vault.notes).sort()[0];
    if (first) openNote(first);
    setStatus(`Vault: ${dir.name}`);
  }

  async function reconnectFolder() {
    const dir = await metaGet('folder').catch(() => null);
    if (!dir) { alert('No folder vault saved yet. Use "Open folder as vault" first.'); return; }
    const ok = (await dir.requestPermission({ mode: 'readwrite' })) === 'granted';
    if (!ok) { setStatus('Permission denied'); return; }
    attachFolderNotes(await FS.readVault(dir), dir);
    save(); renderAll();
    setStatus(`Vault: ${dir.name}`);
  }

  async function restoreFolder() {
    if (!FS.supported()) return;
    const dir = await metaGet('folder').catch(() => null);
    if (!dir) return;
    const perm = await dir.queryPermission({ mode: 'readwrite' });
    if (perm === 'granted') {
      attachFolderNotes(await FS.readVault(dir), dir);
      save(); renderAll();
      setStatus(`Vault: ${dir.name}`);
    } else {
      setStatus('Folder needs permission');
      const btn = el('button', { textContent: 'Reconnect folder', onclick: reconnectFolder });
      $('#status').replaceWith(btn);
      btn.id = 'status';
    }
  }

  async function syncFolder() {
    if (!folder) return;
    const notes = vault.notes;
    const changed = Object.keys(notes).filter((id) => fsSnapshot[id] !== notes[id].content);
    const removed = Object.keys(fsSnapshot).filter((id) => !notes[id]);
    try {
      for (const id of changed) { await FS.writeNote(folder, id, notes[id].content); fsSnapshot[id] = notes[id].content; }
      for (const id of removed) { await FS.deleteNote(folder, id); delete fsSnapshot[id]; }
      if (changed.length || removed.length) setStatus(`Saved ${changed.length + removed.length} to folder`);
    } catch (e) {
      setStatus('Folder write failed: ' + e.message);
    }
  }

  /* ---------- Plugins (folder with manifest.json and main.js) ---------- */
  const pluginApi = (id) => ({
    id,
    registerCommand: (label, run) => COMMANDS.push([label, run]),
    onSave: (fn) => host.onSave(fn),
    notes: () => vault.notes,
    openNote,
    createNote,
    notify: (msg) => setStatus(msg),
  });

  // A strict Content-Security-Policy blocks eval-style code. Detect it once and disable plugins cleanly.
  const PLUGINS_ALLOWED = (() => { try { new Function('return 1')(); return true; } catch (_) { return false; } })();

  async function runPlugins() {
    if (!PLUGINS_ALLOWED) return;
    let reg = {};
    try { reg = (await metaGet('plugins')) || {}; } catch (_) { return; }
    for (const p of P.enabled(reg)) {
      try { new Function('OPTIMUS', p.code)(pluginApi(p.manifest.id)); }
      catch (e) { console.error('Plugin failed:', p.manifest.id, e); }
    }
  }

  async function installPluginFolder() {
    if (!PLUGINS_ALLOWED) { alert('Plugins are disabled by this site\'s security policy (Content-Security-Policy blocks code loaded at runtime).'); return; }
    if (!window.showDirectoryPicker) { alert('Plugin folders need a Chromium browser.'); return; }
    let dir;
    try { dir = await window.showDirectoryPicker({ mode: 'read' }); } catch (_) { return; }
    try {
      const manifest = JSON.parse(await (await (await dir.getFileHandle('manifest.json')).getFile()).text());
      const main = (P.validateManifest(manifest).manifest || {}).main || 'main.js';
      const code = await (await (await dir.getFileHandle(main)).getFile()).text();
      const reg = P.install((await metaGet('plugins')) || {}, manifest, code);
      await metaSet('plugins', reg);
      alert(`Installed ${manifest.name} ${manifest.version}. Reload OPTIMUS to run it. Plugins have full access to this app, so only install code you trust.`);
    } catch (e) {
      alert('Plugin not installed: ' + e.message);
    }
  }

  async function showPlugins() {
    const reg = (await metaGet('plugins').catch(() => null)) || {};
    const rows = Object.values(reg);
    listModal(`Plugins (${rows.length}). Changes apply after reload`, () => [
      { label: '+ Install plugin folder', hint: 'manifest.json + main.js', run: installPluginFolder },
      ...rows.map((p) => ({ label: `${p.enabled ? '☑' : '☐'} ${p.manifest.name} ${p.manifest.version}`, hint: p.manifest.id, run: async () => {
        const next = P.setEnabled(reg, p.manifest.id, !p.enabled);
        await metaSet('plugins', next); setStatus('Reload to apply plugin changes');
      } })),
      ...rows.map((p) => ({ label: `Remove ${p.manifest.name}`, hint: 'delete', run: async () => {
        if (confirm(`Remove ${p.manifest.name}?`)) { await metaSet('plugins', P.remove(reg, p.manifest.id)); setStatus('Plugin removed. Reload to apply.'); }
      } })),
    ], (it) => it.run());
  }

  /* ---------- Mobile navigation ---------- */
  function bindMobile() {
    $('#btn-menu').onclick = () => { document.body.classList.toggle('drawer'); document.body.classList.remove('panel'); };
    $('#mb-notes').onclick = () => { document.body.classList.toggle('drawer'); document.body.classList.remove('panel'); };
    $('#mb-edit').onclick = () => { setMode('edit'); document.body.classList.remove('drawer', 'panel'); };
    $('#mb-read').onclick = () => { setMode('read'); document.body.classList.remove('drawer', 'panel'); };
    $('#mb-links').onclick = () => { document.body.classList.toggle('panel'); document.body.classList.remove('drawer'); };
  }

  /* ---------- Assistant: monitor, track, advise (no API keys) ---------- */
  const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

  function trackScore(a) {
    vault.metrics = vault.metrics || [];
    const day = dayKey();
    const last = vault.metrics[vault.metrics.length - 1];
    if (last && last.day === day) { last.score = a.score; last.pages = a.pages; }
    else vault.metrics.push({ day, score: a.score, pages: a.pages });
    if (vault.metrics.length > 365) vault.metrics = vault.metrics.slice(-365);
  }

  function trendLine(a) {
    const m = vault.metrics || [];
    const prev = m.filter((x) => x.day !== dayKey()).pop();
    if (!prev) return 'Trend: first recorded day.';
    const d = a.score - prev.score;
    return `Trend since ${prev.day}: ${d > 0 ? '+' : ''}${d} (${prev.score} → ${a.score}).`;
  }

  function updateHealthPill() {
    const pill = $('#health');
    if (!pill) return;
    if (!Object.keys(vault.notes).length) { pill.textContent = ''; return; }
    const a = ASSIST.assess(index, vault.notes, { dedup: false });
    pill.textContent = `Health ${a.score}/100 · ${a.status} · ${a.upgrades.length} to upgrade`;
    pill.className = 'health ' + a.status;
  }

  function showAssistant() {
    const a = ASSIST.assess(index, vault.notes, {});
    trackScore(a);
    const body = `---\ntype: report\ngenerated: ${new Date().toISOString()}\n---\n${ASSIST.report(a)}\n\n${trendLine(a)}\n`;
    const id = `_reports/Assistant ${dayKey()}`;
    if (!vault.notes[id]) createNote(id, body); else { vault.notes[id].content = body; }
    save(); openNote(id);
  }

  /* ---------- Ask AI (Gemini, through /api/ai) and cloud sync (Neon, through /api/sync) ---------- */
  async function askAI() {
    if (!CLOUD.online()) { alert('Ask AI works on the deployed site (Vercel), not when opened as a file.'); return; }
    const q = prompt('Ask about your vault (the assistant sends a summary, not your full notes):', '');
    if (!q || !q.trim()) return;
    const summary = ASSIST.report(ASSIST.assess(index, vault.notes, { dedup: false })).slice(0, 12000);
    setStatus('Asking Gemini…');
    try {
      const { text, model } = await CLOUD.ask(q.trim(), summary);
      const id = `_reports/AI ${dayKey()} ${new Date().toTimeString().slice(0, 5).replace(':', '')}`;
      createNote(id, `---\ntype: ai-answer\nmodel: ${model}\n---\n## Question\n${q.trim()}\n\n## Answer\n${text}\n`);
      openNote(id);
      setStatus('AI answer saved');
    } catch (e) {
      setStatus('AI failed');
      alert(e.message);
    }
  }

  function cloudSettings() {
    const t = prompt('Sync token. Paste it here, or leave as is and press OK to generate a new one.\n\nThe same value must be the SYNC_TOKEN in Vercel. Stored only in this browser:', CLOUD.token() || '');
    if (t === null) return;
    let token = t.trim();
    if (!token) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      prompt('Copy this token into Vercel as SYNC_TOKEN, then redeploy. Then press OK:', token);
    }
    CLOUD.setToken(token);
    setStatus('Sync token saved');
  }

  async function cloudPush() {
    if (!CLOUD.online()) { alert('Sync works on the deployed site (Vercel).'); return; }
    if (!CLOUD.token()) { cloudSettings(); if (!CLOUD.token()) return; }
    setStatus('Syncing…');
    try {
      await CLOUD.push({ notes: vault.notes, types: vault.types || {}, metrics: vault.metrics || [] });
      setStatus('Synced to cloud ' + new Date().toLocaleTimeString());
    } catch (e) { setStatus('Sync failed'); alert(e.message); }
  }

  async function cloudPull() {
    if (!CLOUD.online()) { alert('Sync works on the deployed site (Vercel).'); return; }
    if (!CLOUD.token()) { cloudSettings(); if (!CLOUD.token()) return; }
    if (!confirm('Replace this browser\'s notes with the cloud copy?')) return;
    try {
      const { data } = await CLOUD.pull();
      if (!data) { alert('The cloud has no vault yet. Sync to it first.'); return; }
      vault.notes = data.notes || {};
      vault.types = data.types || {};
      vault.metrics = data.metrics || [];
      current = null;
      save(); renderAll(); setStatus('Loaded from cloud');
    } catch (e) { setStatus('Load failed'); alert(e.message); }
  }

  /* ---------- Welcome screen ---------- */
  /* ---------- Sign-in gate ---------- */
  let signedInName = null;

  function setGateMode(mode, error = '') {
    const acct = AUTH.account(localStorage);
    const creating = mode === 'create' || (!acct && mode !== 'signin');
    $('#gate-title').textContent = creating ? 'Hello. Set up' : 'Welcome back';
    $('#gate-note').textContent = creating
      ? 'Create a local account for this device. Choose a passcode of at least 6 characters.'
      : 'Enter your passcode to open your notes.';
    $('#gate-name-row').classList.toggle('hidden', !creating);
    $('#gate-confirm-row').classList.toggle('hidden', !creating);
    $('#gate-submit').textContent = creating ? 'Create account' : 'Sign in';
    $('#gate-error').textContent = error;
    $('#gate').dataset.mode = creating ? 'create' : 'signin';
  }

  function showGate() {
    document.body.classList.add('locked');
    $('#gate').classList.remove('hidden');
    setGateMode(AUTH.account(localStorage) ? 'signin' : 'create');
    setTimeout(() => $(AUTH.account(localStorage) ? '#gate-pass' : '#gate-name').focus(), 50);
  }

  function hideGate(name) {
    signedInName = name;
    document.body.classList.remove('locked');
    $('#gate').classList.add('hidden');
    $('#gate-form').reset();
    bindWelcome(true);
  }

  function bindGate() {
    // No "create another account" option: creating one would overwrite the stored passcode.
    $('#gate-form').onsubmit = async (e) => {
      e.preventDefault();
      const creating = $('#gate').dataset.mode === 'create';
      const pass = $('#gate-pass').value;
      try {
        if (creating) {
          if (pass !== $('#gate-confirm').value) throw new Error('Passcodes do not match');
          await AUTH.createAccount($('#gate-name').value, pass, localStorage);
          const s = await AUTH.signIn(pass, localStorage);
          hideGate(s.name);
        } else {
          const s = await AUTH.signIn(pass, localStorage);
          hideGate(s.name);
        }
      } catch (err) {
        $('#gate-error').textContent = err.message || 'Could not sign in';
      }
    };
    const sess = AUTH.session(localStorage);
    if (sess) hideGate(sess.name); else showGate();
  }

  function signOutNow() {
    AUTH.signOut(localStorage);
    signedInName = null;
    showGate();
  }

  let welcomeBound = false;
  function bindWelcome(greeting) {
    $('#welcome-new').onclick = () => newNote();
    $('#welcome-open').onclick = () => openFolderVault();
    if (!welcomeBound) {
      welcomeBound = true;
      $('#welcome-cmd').onclick = () => palette();
      $('#welcome-signout').onclick = signOutNow;
    }
    const UI = window.OptimusUI;
    if (UI && greeting) {
      const who = signedInName || 'boss';
      UI.reveal($('#wl1'), 'Hello,', 200);
      UI.reveal($('#wl2'), who + '.', 600);
    } else if (UI) {
      UI.reveal($('#wl1'), 'Think', 200);
      UI.reveal($('#wl2'), 'in links.', 600);
      if (!welcomeBound || !bindWelcome.scrub) { bindWelcome.scrub = true; UI.scrubVideo($('#welcome-video'), $('#welcome')); }
    }
    // Video is optional: load only if the browser is online and the file is reachable.
    const v = $('#welcome-video');
    if (v && navigator.onLine && WELCOME_VIDEO) { v.src = WELCOME_VIDEO; try { v.load(); } catch (_) {} }
  }

  /* ---------- Init ---------- */
  const savedTheme = localStorage.getItem('optimus.theme');
  if (savedTheme) document.body.dataset.theme = savedTheme;
  rebuild();
  const last = localStorage.getItem('optimus.last');
  if (last && vault.notes[last]) openNote(last);
  applyFeatureVisibility();
  bindMobile();
  bindWelcome(false);
  bindGate();
  renderTree();
  restoreFolder().catch(() => {});
  runPlugins().catch(() => {});
  window.OPTIMUS = { vault: () => vault, index: () => index, openNote, createNote };
})();
