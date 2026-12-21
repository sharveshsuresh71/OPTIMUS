/* OPTIMUS folder vault: reads and writes a real folder through the File System Access API.
   Works in Chromium browsers (Chrome, Edge) and in Electron. Browser-only; see README. */
(function (root) {
  'use strict';
  const IGNORE = new Set(['.git', '.obsidian', 'node_modules']);
  const ATTACH = /\.(png|jpe?g|gif|webp|svg|bmp|mp3|m4a|wav|ogg|flac|aac|mp4|mov|webm|pdf)$/i;

  const supported = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

  function pickFolder() { return window.showDirectoryPicker({ mode: 'readwrite' }); }

  async function readVault(dir) {
    const notes = {}, attachments = [];
    async function walk(handle, prefix) {
      for await (const [name, entry] of handle.entries()) {
        if (entry.kind === 'directory') {
          if (name.startsWith('.') || IGNORE.has(name)) continue;
          await walk(entry, prefix + name + '/');
        } else if (name.endsWith('.md')) {
          const id = (prefix + name).replace(/\.md$/, '');
          const file = await entry.getFile();
          notes[id] = { id, content: await file.text(), created: file.lastModified, modified: file.lastModified };
        } else if (ATTACH.test(name)) {
          attachments.push({ name, file: await entry.getFile() });
        }
      }
    }
    await walk(dir, '');
    return { notes, attachments };
  }

  async function dirAt(root, parts, create) {
    let h = root;
    for (const p of parts) h = await h.getDirectoryHandle(p, { create });
    return h;
  }

  async function writeNote(dir, id, content) {
    const parts = id.split('/');
    const name = parts.pop() + '.md';
    const parent = await dirAt(dir, parts, true);
    const fh = await parent.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(content);
    await w.close();
  }

  async function deleteNote(dir, id) {
    const parts = id.split('/');
    const name = parts.pop() + '.md';
    try {
      const parent = await dirAt(dir, parts, false);
      await parent.removeEntry(name);
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e;
    }
  }

  root.OptimusFS = { supported, pickFolder, readVault, writeNote, deleteNote };
})(typeof window !== 'undefined' ? window : globalThis);
