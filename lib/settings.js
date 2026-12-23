// Layered settings: shipped defaults (config/defaults.json) overridden by the user's config/settings.json (gitignored, next to it).
// effective() returns { values, sources, issues, descriptions, paths }. Only keys present in the defaults can be set; an
// unknown key, a wrong type or an out-of-range value is ignored (the default is used) and reported. No secrets live here.
'use strict';
const fs = require('fs');
const path = require('path');
const config = require('./config');

const ROOT = path.resolve(__dirname, '..');
const DEFAULTS_FILE = path.join(ROOT, 'config', 'defaults.json');
const SECRET_KEY = /token|secret|password/i;
const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

// Constraints per dot path; the type comes from the default value. Anything not listed only needs the right type.
const RULES = {
  'github.org': { pattern: /^[A-Za-z0-9_.-]{1,64}$/ },
  'github.repos': { item: { pattern: /^[A-Za-z0-9_.-]{1,100}$/ }, maxItems: 100 },
  'github.dependabot_badge_threshold': { min: 0, max: 1000 },
  'github.age_amber_days': { min: 0, max: 3650 }, 'github.age_red_days': { min: 0, max: 3650 },
  'github.cache_ttl_seconds': { min: 0, max: 3600 }, 'github.check_concurrency': { min: 1, max: 20 }, 'github.auto_refresh_minutes': { min: 0, max: 1440 },
  'github.per_page.search': { min: 1, max: 100 }, 'github.per_page.pulls': { min: 1, max: 100 }, 'github.per_page.check_runs': { min: 1, max: 100 },
  'verify.tiers': { item: { pattern: /^[a-z0-9][a-z0-9-]{0,31}$/ }, minItems: 1, maxItems: 10, unique: true },
  'local_stack.skip_categories': { item: { pattern: /^[a-z][a-z-]{0,40}$/ }, minItems: 1, maxItems: 30, unique: true },
  'projects.root': { pattern: /^[^\n\0<>]{1,200}$/ }, 'projects.fetch_concurrency': { min: 1, max: 10 }, 'projects.stale_fetch_hours': { min: 1, max: 8760 },
  'dashboard.poll_seconds': { min: 2, max: 3600 }, 'dashboard.render_tick_seconds': { min: 5, max: 3600 },
};
for (const s of ['to_review', 'reviewed', 'my_prs', 'dependabot']) RULES[`github.sections.${s}.title`] = { pattern: /^[^\n<>]{1,60}$/ };

const MODELS = ['inherit', 'fable', 'opus', 'sonnet', 'haiku'];
RULES['models.default'] = { enum: MODELS };
for (const a of ['analyst', 'scout', 'planner', 'implementer', 'tester', 'pr-opener', 'pr-handler']) { RULES[`models.agents.${a}`] = { enum: MODELS }; RULES[`models.tasks.${a}`] = { pattern: /^[^\n<>]{1,100}$/ }; }

const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Why `value` is not acceptable for a leaf with default `def` at `p`, or null.
function problem(p, def, value) {
  const want = typeOf(def);
  if (want === 'array') {
    if (!Array.isArray(value)) return `expected a list, got ${typeOf(value)}`;
    const r = RULES[p] || {};
    if (!value.every((x) => typeof x === 'string')) return 'expected a list of strings';
    if (r.minItems && value.length < r.minItems) return `needs at least ${r.minItems} item(s)`;
    if (r.maxItems && value.length > r.maxItems) return `at most ${r.maxItems} items`;
    if (r.unique && new Set(value).size !== value.length) return 'items must be unique';
    if (r.item && value.some((x) => !r.item.pattern.test(x))) return 'an item has characters that are not allowed';
    return null;
  }
  if (typeOf(value) !== want) return `expected ${want === 'integer' ? 'a whole number' : want}, got ${typeOf(value)}`;
  const r = RULES[p] || {};
  if (want === 'integer') { if (r.min != null && value < r.min) return `must be at least ${r.min}`; if (r.max != null && value > r.max) return `must be at most ${r.max}`; }
  if (want === 'string' && r.enum && !r.enum.includes(value)) return `must be one of ${r.enum.join(', ')}`;
  if (want === 'string' && (value.length > 120 || (r.pattern && !r.pattern.test(value)))) return 'not an allowed value';
  return null;
}

// Walk the defaults; take the user's value where it is valid. Records sources and issues.
function merge(def, user, prefix, out) {
  const values = {};
  for (const [k, d] of Object.entries(def)) {
    const p = prefix ? `${prefix}.${k}` : k;
    const u = isObj(user) ? user[k] : undefined;
    if (isObj(d)) {
      if (u !== undefined && !isObj(u)) out.issues.push({ path: p, problem: `expected an object, got ${typeOf(u)}; defaults used` });
      values[k] = merge(d, isObj(u) ? u : undefined, p, out);
    } else if (u === undefined) { values[k] = d; out.sources[p] = 'default'; }
    else { const bad = problem(p, d, u); if (bad) { out.issues.push({ path: p, problem: `${bad}; default used` }); values[k] = d; out.sources[p] = 'default'; } else { values[k] = u; out.sources[p] = 'user'; } }
  }
  if (isObj(user)) for (const k of Object.keys(user)) if (!(k in def)) out.issues.push({ path: prefix ? `${prefix}.${k}` : k, problem: 'unknown setting; ignored' });
  return values;
}
// Secret-looking keys anywhere in the user file are refused with a clear message, even under a known group.
function secretPaths(o, prefix = '') { const out = []; if (isObj(o)) for (const [k, v] of Object.entries(o)) { const p = prefix ? `${prefix}.${k}` : k; if (SECRET_KEY.test(k)) out.push(p); else out.push(...secretPaths(v, p)); } return out; }

// Pure: defaults object + user object (+ optional file error) -> { values, sources, issues }.
function compute(defaults, user, fileError) {
  const out = { sources: {}, issues: [] };
  if (fileError) out.issues.push({ path: 'settings.json', problem: `${fileError}; everything comes from the defaults` });
  const refused = secretPaths(user);
  for (const p of refused) out.issues.push({ path: p, problem: 'secret-like keys are never read from settings; ignored' });
  const clean = JSON.parse(JSON.stringify(user || {}, (k, v) => (k && SECRET_KEY.test(k) ? undefined : v)));
  const values = merge(defaults, clean, '', out);
  return { values, sources: out.sources, issues: out.issues };
}

let cache = null;   // keyed on both files' mtime and size, so an edit takes effect without a restart
const sig = (f) => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.size}`; } catch { return 'none'; } };
function readDefaults() { const all = JSON.parse(fs.readFileSync(DEFAULTS_FILE, 'utf8')); const { _descriptions, ...defaults } = all; return { defaults, descriptions: _descriptions || {} }; }
function effective() {
  const det = config.readSettingsDetailed(), key = sig(DEFAULTS_FILE) + '|' + sig(det.file);
  if (cache && cache.key === key) return cache.result;
  const { defaults, descriptions } = readDefaults();
  const r = compute(defaults, det.obj, det.error);
  const result = { ...r, descriptions, defaults, paths: { ergonHome: config.home(), userConfigDir: path.join(config.home(), 'config'), settingsFile: det.file, settingsExists: det.exists, defaultsFile: DEFAULTS_FILE, runsDir: path.join(config.home(), 'runs') } };
  cache = { key, result }; return result;
}
const get = (dotPath) => dotPath.split('.').reduce((o, k) => (o == null ? o : o[k]), effective().values);

module.exports = { MODELS, DEFAULTS_FILE, RULES, compute, effective, get, readDefaults };
