/* OPTIMUS plugin registry: manifest validation and install/enable/update/remove state. Pure logic. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OptimusPlugins = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
  const VER_RE = /^\d+\.\d+\.\d+$/;

  // manifest.json: { id, name, version, main?, description?, minAppVersion? }
  function validateManifest(m) {
    const errors = [];
    if (!m || typeof m !== 'object') return { ok: false, errors: ['manifest is not an object'] };
    if (typeof m.id !== 'string' || !ID_RE.test(m.id)) errors.push('id must be lowercase letters, digits and hyphens (2-64 chars)');
    if (typeof m.name !== 'string' || !m.name.trim()) errors.push('name is required');
    if (typeof m.version !== 'string' || !VER_RE.test(m.version)) errors.push('version must look like 1.2.3');
    const main = m.main || 'main.js';
    if (typeof main !== 'string' || main.includes('..') || main.startsWith('/')) errors.push('main must be a relative file path');
    if (m.minAppVersion && !VER_RE.test(m.minAppVersion)) errors.push('minAppVersion must look like 3.0.0');
    return { ok: errors.length === 0, errors, manifest: { ...m, main } };
  }

  function compareVersions(a, b) {
    const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
    return 0;
  }

  // registry: { [id]: { manifest, code, enabled, installedAt } }
  function install(registry, manifest, code, now = Date.now()) {
    const v = validateManifest(manifest);
    if (!v.ok) throw new Error(v.errors.join('; '));
    if (typeof code !== 'string' || !code.trim()) throw new Error('plugin code is empty');
    const prev = registry[v.manifest.id];
    return {
      ...registry,
      [v.manifest.id]: { manifest: v.manifest, code, enabled: prev ? prev.enabled : true, installedAt: prev ? prev.installedAt : now, updatedAt: now },
    };
  }

  function setEnabled(registry, id, enabled) {
    if (!registry[id]) throw new Error('unknown plugin ' + id);
    return { ...registry, [id]: { ...registry[id], enabled: !!enabled } };
  }

  function remove(registry, id) {
    const next = { ...registry };
    delete next[id];
    return next;
  }

  function enabled(registry) {
    return Object.values(registry).filter((p) => p.enabled);
  }

  // Update available when a newer version is on hand than the installed one (for a supplied manifest).
  function updateAvailable(registry, manifest) {
    const v = validateManifest(manifest);
    if (!v.ok || !registry[v.manifest.id]) return false;
    return compareVersions(v.manifest.version, registry[v.manifest.id].manifest.version) > 0;
  }

  return { validateManifest, compareVersions, install, setEnabled, remove, enabled, updateAvailable };
});
