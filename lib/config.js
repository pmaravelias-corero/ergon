// User config: per-machine settings and secrets under ERGON_HOME/config (default ~/.ergon/config), mode 0700.
// This is separate from the repo's own config/profiles.json (committed). Nothing in here is ever committed, archived
// or put in a run directory; runs live under ERGON_HOME/runs and archiving only packs one run's files.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const home = () => process.env.ERGON_HOME || path.join(os.homedir(), '.ergon');

// The config directory, created (0700) on demand and repaired to 0700 if it was looser. A symlink is never followed.
function configDir() {
  const dir = path.join(home(), 'config');
  let st = null; try { st = fs.lstatSync(dir); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (st && (st.isSymbolicLink() || !st.isDirectory())) throw new Error('user config path is not a plain directory: ' + dir);
  if (!st) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!st || (st.mode & 0o077)) fs.chmodSync(dir, 0o700);
  return dir;
}
function fileFor(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new Error('bad config name');
  return path.join(configDir(), name);
}
// tmp file created 0600 in the same directory, then renamed over the target
function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try { fs.writeSync(fd, text); } finally { fs.closeSync(fd); }
  try { fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, file); fs.chmodSync(file, 0o600); }
  catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
function readFileNoFollow(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try { return fs.readFileSync(fd, 'utf8'); } finally { fs.closeSync(fd); }
}

function readSecret(name) { try { return readFileNoFollow(fileFor(name)); } catch (e) { if (e.message === 'bad config name') throw e; return null; } }
function writeSecret(name, value) { if (typeof value !== 'string' || !value) throw new Error('empty secret'); writeAtomic(fileFor(name), value); }
function removeSecret(name) { fs.rmSync(fileFor(name), { force: true }); }
function hasSecret(name) { try { return fs.lstatSync(fileFor(name)).isFile(); } catch (e) { if (e.message === 'bad config name') throw e; return false; } }
// An older location of a secret (a loose file in ERGON_HOME): move it into the user config once, then delete it.
function adoptLegacySecret(name, oldFile) {
  let v; try { v = readFileNoFollow(oldFile); } catch { return false; }
  if (!hasSecret(name) && v.trim()) writeSecret(name, v);
  fs.rmSync(oldFile, { force: true });
  return true;
}

// Non-secret options in settings.json (a JSON object, unknown keys preserved). Nothing is stored there yet.
const SETTINGS = 'settings.json';
function readSettings() {
  try { const o = JSON.parse(readFileNoFollow(path.join(configDir(), SETTINGS))); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
function writeSettings(patch) {
  const next = { ...readSettings(), ...(patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}) };
  writeAtomic(path.join(configDir(), SETTINGS), JSON.stringify(next, null, 2) + '\n');
  return next;
}

// Read settings.json for reporting: { file, exists, obj, error }. Unlike readSettings it says whether the JSON was invalid, and
// it never creates the config directory (reading settings must not have side effects).
function readSettingsDetailed() {
  const file = path.join(home(), 'config', SETTINGS);
  let text; try { text = readFileNoFollow(file); } catch (e) { return { file, exists: e.code !== 'ENOENT' && e.code !== 'ENOTDIR', obj: {}, error: e.code === 'ENOENT' || e.code === 'ENOTDIR' ? null : 'cannot be read' }; }
  try { const o = JSON.parse(text); if (o && typeof o === 'object' && !Array.isArray(o)) return { file, exists: true, obj: o, error: null }; return { file, exists: true, obj: {}, error: 'must be a JSON object' }; }
  catch (e) { return { file, exists: true, obj: {}, error: 'invalid JSON: ' + String(e.message).slice(0, 120) }; }
}

module.exports = { readSettingsDetailed, home, NAME_RE, configDir, readSecret, writeSecret, removeSecret, hasSecret, adoptLegacySecret, readSettings, writeSettings };
