// The rule registry: one markdown file per rule in rules/, loaded, validated and rendered from here.
//
//   rules/<id>.md       frontmatter (title, summary, scope, topics, origin, enforced_by?) + the full description as body
//   `ergon rules sync`  writes the rules into the skill and agent files between <!-- rules:begin NAME --> markers, so the
//                       agents keep reading plain files while the rule text lives in exactly one place
//   dashboard           shows title and summary compactly and the description on expand (/api/rules, Rules tab)
//
// Scope names: `orchestrator` (the skill), an agent name (`planner` for agents/ergon-planner.md), `all` (the skill and every
// agent) or `cli` (a rule the CLI enforces, not injected anywhere). `enforced_by` is a snippet of the CLI's refusal message;
// it is searched in bin/ergon so a gate that was removed or reworded is reported instead of silently kept.
// Prose that is NOT in the registry (procedure steps, recipes, CLAUDE.md files) is still detected heuristically and listed
// separately, so the registry can grow without hiding what is left.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

// Topics a healthy rule set should cover. Used to validate `topics` and for the coverage row.
const TOPICS = [
  { id: 'git', label: 'Git and branches' },
  { id: 'pull-requests', label: 'Pull requests' },
  { id: 'jira', label: 'Jira' },
  { id: 'testing', label: 'Testing' },
  { id: 'deployment', label: 'Deployment and compatibility' },
  { id: 'security', label: 'Secrets and safety' },
  { id: 'scope', label: 'Scope and follow-ups' },
  { id: 'style', label: 'Style and attribution' },
  { id: 'tooling', label: 'Tooling' },
  { id: 'process', label: 'Process and gates' },
];
const TOPIC_IDS = TOPICS.map((t) => t.id);
const FIXED_SCOPES = ['orchestrator', 'all', 'cli'];
const BEGIN = (name) => `<!-- rules:begin ${name} -->`;
const END = '<!-- rules:end -->';
const BLOCK_RE = /<!-- rules:begin ([\w-]+) -->[\s\S]*?<!-- rules:end -->/g;

const readIf = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

function parseFrontmatter(text) {
  const t = text.replace(/\r/g, '');
  const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: t.trim() };
  const meta = {};
  for (const l of m[1].split('\n')) { const k = l.match(/^([A-Za-z_][\w-]*):\s*(.*)$/); if (k) meta[k[1]] = k[2].trim().replace(/^"(.*)"$/, '$1'); }
  return { meta, body: m[2].trim() };
}

function agentNames(root) {
  const dir = path.join(root, 'agents');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^ergon-.*\.md$/.test(f)).map((f) => f.replace(/^ergon-|\.md$/g, '')).sort() : [];
}

// ---- registry ------------------------------------------------------------------------------------------------------
function loadRegistry(root) {
  const dir = path.join(root, 'rules'), errors = [], rules = [];
  const bin = readIf(path.join(root, 'bin', 'ergon')) || '', binLines = bin.split('\n');
  const scopes = new Set([...FIXED_SCOPES, ...agentNames(root)]);
  if (!fs.existsSync(dir)) return { rules, errors: [`no rules/ directory in ${root}`] };
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) {
    const id = f.replace(/\.md$/, ''), file = `rules/${f}`, bad = (m) => errors.push({ id, file, msg: m });
    const { meta, body } = parseFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) bad('the file name must be lowercase words joined with dashes');
    for (const k of ['title', 'summary', 'scope', 'topics', 'origin']) if (!meta[k]) bad(`missing "${k}" in the frontmatter`);
    if (!body) bad('the description (the body of the file) is empty');
    const scope = list(meta.scope), topics = list(meta.topics);
    for (const s of scope) if (!scopes.has(s)) bad(`unknown scope "${s}" (use orchestrator, all, cli or an agent name: ${agentNames(root).join(', ')})`);
    for (const t of topics) if (!TOPIC_IDS.includes(t)) bad(`unknown topic "${t}" (use ${TOPIC_IDS.join(', ')})`);
    if (meta.origin && !/^(suite|user \d{4}-\d{2}-\d{2})$/.test(meta.origin)) bad('origin must be "suite" or "user YYYY-MM-DD"');
    if (meta.title && meta.title.length > 80) bad('title is longer than 80 characters');
    if (meta.summary && meta.summary.length > 160) bad('summary is longer than 160 characters');
    if (/\u2014/.test(`${meta.title} ${meta.summary} ${body}`)) bad('contains an em dash, which the style rule forbids');
    let enforcedLine = 0;
    if (meta.enforced_by) {
      const i = binLines.findIndex((l) => l.includes(meta.enforced_by));
      if (i < 0) bad(`enforced_by "${meta.enforced_by}" was not found in bin/ergon: the gate was removed or reworded`); else enforcedLine = i + 1;
      if (!scope.includes('cli')) bad('an enforced rule needs scope "cli" among its scopes');
    }
    const user = /^user (\d{4}-\d{2}-\d{2})$/.exec(meta.origin || '');
    rules.push({ id, file, title: meta.title || id, summary: meta.summary || '', description: body, scope, topics, origin: meta.origin || '',
      user: user ? { date: user[1] } : null, kind: meta.enforced_by ? 'enforced' : 'guideline', enforced_by: meta.enforced_by || '', verified: meta.enforced_by ? enforcedLine > 0 : undefined, line: enforcedLine });
  }
  return { rules, errors };
}

// ---- injection into the skill and agent files ------------------------------------------------------------------------
function targets(root) {
  return [{ name: 'orchestrator', file: path.join(root, 'skills', 'ergon', 'SKILL.md'), grouped: true },
    ...agentNames(root).map((a) => ({ name: a, file: path.join(root, 'agents', `ergon-${a}.md`), grouped: false }))];
}
const applies = (r, name) => r.scope.includes(name) || (r.scope.includes('all') && name !== 'cli');
function bullet(r) {
  const paras = r.description.split(/\n\s*\n/).map((p) => p.replace(/\n(?!\s*(?:[-*]|\d+\.)\s)/g, ' ').trim());
  const first = `- **${r.title}** (\`${r.id}\`). ${paras[0]}`;
  return [first, ...paras.slice(1).map((p) => '\n  ' + p.replace(/\n/g, '\n  '))].join('\n');
}
function renderBlock(rules, t) {
  const mine = rules.filter((r) => applies(r, t.name)).sort((a, b) => TOPIC_IDS.indexOf(a.topics[0]) - TOPIC_IDS.indexOf(b.topics[0]) || a.id.localeCompare(b.id));
  const out = [BEGIN(t.name), '<!-- Generated from rules/*.md by `ergon rules sync`. Edit the rule files, never this block. -->', ''];
  if (t.grouped) {
    let last = null;
    for (const r of mine) { const g = TOPICS.find((x) => x.id === r.topics[0]); if (g && g.id !== last) { if (last) out.push(''); out.push(`### ${g.label}`, ''); last = g.id; } out.push(bullet(r)); }
  } else for (const r of mine) out.push(bullet(r));
  out.push(END);
  return out.join('\n');
}
// Rewrites every rules block; with check it only reports the files that are out of date.
function syncRules(root, { check = false } = {}) {
  const { rules, errors } = loadRegistry(root), result = { errors, changed: [], missing: [] };
  if (errors.length) return result;
  for (const t of targets(root)) {
    const text = readIf(t.file); if (text == null) continue;
    const re = new RegExp(`<!-- rules:begin ${t.name} -->[\\s\\S]*?${END}`);
    if (!re.test(text)) { result.missing.push(path.relative(root, t.file)); continue; }
    const next = text.replace(re, () => renderBlock(rules, t));
    if (next !== text) { result.changed.push(path.relative(root, t.file)); if (!check) fs.writeFileSync(t.file, next); }
  }
  return result;
}

// ---- reference checks ---------------------------------------------------------------------------------------------
function knownCommands(root) {
  const r = spawnSync(process.execPath, [path.join(root, 'bin', 'ergon'), 'help', '--all'], { encoding: 'utf8', timeout: 10000 });
  if (r.status !== 0) return null;
  const m = (r.stdout || '').split('All commands:')[1]; if (!m) return null;
  return new Set(m.split('\n').slice(1).map((l) => l.trim()).filter((l) => /^[a-z][a-z-]*$/.test(l)));
}
// Problems a rule can have that a machine can see: it names a command, agent or file that does not exist.
function checkRefs(text, ctx) {
  const issues = [];
  for (const m of text.matchAll(/`ergon ([a-z][a-z-]*)[^`]*`/g)) if (ctx.commands && !ctx.commands.has(m[1])) issues.push(`mentions the command "ergon ${m[1]}", which does not exist`);
  for (const m of text.matchAll(/\bergon-[a-z]+(?:-[a-z]+)*\b/g)) if (ctx.agents.size && !ctx.agents.has(m[0]) && !/^ergon-(test|state|suite)/.test(m[0])) issues.push(`mentions the agent "${m[0]}", which has no file in agents/`);
  for (const m of text.matchAll(/`((?:profiles|config|agents|skills|lib|tests|dashboard|bin|rules)\/[A-Za-z0-9_./-]+)`/g)) {
    const rel = m[1]; if (/[<*]/.test(rel)) continue;
    if (![ctx.root, path.join(ctx.root, 'skills', 'ergon')].some((b) => fs.existsSync(path.join(b, rel)))) issues.push(`mentions the file "${rel}", which does not exist`);
  }
  return [...new Set(issues)];
}

// ---- prose that is not in the registry (heuristic, read-only) ----------------------------------------------------
const NORMATIVE = /\b(never|must|always|do not|don't|only|required|refuse[sd]?|may not|not allowed|forbidden|standing-approved|should|no new)\b/i;
const USER_TAG = /\(user (?:rule|decision|requirement)s?\b/i;
const DATE = /\d{4}-\d{2}-\d{2}/;
function parseMarkdown(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  let i = 0, meta = {};
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) { for (const l of lines.slice(1, end)) { const m = l.match(/^(\w[\w-]*):\s*(.*)$/); if (m) meta[m[1]] = m[2].replace(/^"|"$/g, ''); } i = end + 1; }
  }
  const items = []; let section = '', inherited = null, fence = false, cur = null;
  const flush = () => {
    if (!cur) return; const body = cur.parts.join(' ').replace(/\s+/g, ' ').trim(); const c = cur; cur = null;
    if (!body) return;
    const own = USER_TAG.test(body) ? { date: (body.match(DATE) || [])[0] || (inherited && inherited.date) || '' } : null;
    const user = own || inherited;
    if (!NORMATIVE.test(body) && !user) return;
    items.push({ text: body, section, line: c.line, user: user ? { date: user.date } : null });
  };
  for (; i < lines.length; i++) {
    const raw = lines[i], line = raw.trimEnd();
    if (/^\s*```/.test(line)) { flush(); fence = !fence; continue; }
    if (fence) continue;
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { flush(); section = h[2].trim(); inherited = USER_TAG.test(section) ? { date: (section.match(DATE) || [])[0] || '' } : (h[1].length <= 2 ? null : inherited); continue; }
    if (!line.trim()) { flush(); continue; }
    if (/^\s*\|/.test(line)) { flush(); continue; }
    const b = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
    if (b) { flush(); cur = { line: i + 1, parts: [b[1]] }; continue; }
    if (cur && /^\s{2,}\S/.test(raw)) { cur.parts.push(line.trim()); continue; }
    if (!cur) cur = { line: i + 1, parts: [] };
    cur.parts.push(line.trim());
  }
  flush();
  return { meta, items };
}
const blankBlocks = (text) => text.replace(BLOCK_RE, (m) => m.replace(/[^\n]/g, ''));   // keep line numbers, drop generated text

function collect(opts = {}) {
  const root = opts.root || path.resolve(__dirname, '..');
  const home = opts.home || os.homedir();
  const { rules: reg, errors } = loadRegistry(root);
  const agents = new Set(agentNames(root).map((a) => `ergon-${a}`));
  const ctx = { root, agents, commands: opts.commands === undefined ? knownCommands(root) : opts.commands };
  const rules = reg.map((r) => ({ ...r, unstructured: false, issues: checkRefs(`${r.summary} ${r.description}`, ctx).concat(r.kind === 'enforced' && !r.verified ? [`the refusal "${r.enforced_by}" is not in bin/ergon any more`] : []) }));
  const problems = errors.map((e) => ({ rule: e.id, source: e.file, line: 0, msg: e.msg }));
  for (const r of rules) for (const msg of r.issues) problems.push({ rule: r.id, source: r.file, line: r.line || 0, msg });
  const sync = errors.length ? { changed: [], missing: [] } : syncRules(root, { check: true });
  for (const f of sync.changed) problems.push({ rule: '', source: f, line: 0, msg: 'its generated rules block is out of date: run `ergon rules sync`' });
  for (const f of sync.missing) problems.push({ rule: '', source: f, line: 0, msg: 'has no rules block: add <!-- rules:begin NAME --> ... <!-- rules:end --> markers' });

  // What is still prose: procedure steps, recipes and the instruction files outside the repo.
  const unstructured = []; let n = 0;
  const addMd = (file, origin, label) => {
    const text = readIf(file); if (text == null) return;
    const { meta, items } = parseMarkdown(blankBlocks(text));
    const shown = origin === 'ergon' ? path.relative(root, file) : file.replace(home, '~');
    if (items.length) unstructured.push({ source: shown, origin, label, description: meta.description || '', count: items.length });
    for (const it of items) rules.push({ id: `u${++n}`, unstructured: true, kind: 'guideline', title: '', summary: '', description: it.text, scope: [], topics: topicsOfText(it.text), origin: origin === 'ergon' ? 'prose' : 'context', user: it.user, source: shown, section: it.section, line: it.line, issues: origin === 'ergon' ? checkRefs(it.text, ctx) : [] });
  };
  const skillDir = path.join(root, 'skills', 'ergon');
  addMd(path.join(skillDir, 'SKILL.md'), 'ergon', 'Orchestrator skill');
  for (const a of agentNames(root)) addMd(path.join(root, 'agents', `ergon-${a}.md`), 'ergon', 'Agent');
  for (const f of ['core.md', 'ssp.md']) addMd(path.join(skillDir, 'profiles', f), 'ergon', 'Test profile');
  const stacks = path.join(skillDir, 'profiles', 'stacks');
  if (fs.existsSync(stacks)) for (const f of fs.readdirSync(stacks).sort()) if (f.endsWith('.md')) addMd(path.join(stacks, f), 'ergon', 'Stack recipe');
  addMd(path.join(home, '.claude', 'CLAUDE.md'), 'context', 'Your global instructions');
  addMd(path.join(home, 'Projects', 'CLAUDE.md'), 'context', 'Workspace instructions');
  const memDir = path.join(home, '.claude', 'projects', root.replace(/[\\/]/g, '-'), 'memory');
  if (fs.existsSync(memDir)) for (const f of fs.readdirSync(memDir).sort()) {
    if (!f.endsWith('.md') || f === 'MEMORY.md') continue;
    const text = readIf(path.join(memDir, f)); if (!text || (text.match(/^\s*type:\s*(\w+)/m) || [])[1] !== 'feedback') continue;
    const body = text.replace(/^---[\s\S]*?\n---\n?/, '').trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' '), shown = path.join('~/.claude/.../memory', f);
    unstructured.push({ source: shown, origin: 'context', label: 'Memory note', description: '', count: 1 });
    rules.push({ id: `u${++n}`, unstructured: true, kind: 'guideline', title: '', summary: '', description: body, scope: [], topics: topicsOfText(body), origin: 'context', user: { date: '' }, source: shown, section: 'Memory (feedback)', line: 1, issues: [] });
  }

  const reg2 = rules.filter((r) => !r.unstructured);
  const coverage = TOPICS.map((t) => ({ id: t.id, label: t.label, count: reg2.filter((r) => r.topics.includes(t.id)).length }));
  const scopeNames = ['orchestrator', ...agentNames(root), 'all', 'cli'];
  return {
    generated: new Date().toISOString(), rules, unstructured, coverage, problems, scopes: scopeNames,
    summary: { total: reg2.length, enforced: reg2.filter((r) => r.kind === 'enforced').length, user: reg2.filter((r) => r.user).length, prose: rules.filter((r) => r.unstructured).length, problems: problems.length },
  };
}
const HINTS = { git: /\b(git|branch|rebase|worktree|fetch|commit|force)\b/i, 'pull-requests': /\bPRs?\b|pull request|draft/i, jira: /\bjira\b|\bticket|transition|\bepic\b/i, testing: /\btests?\b|tester|local stack|\blint\b|verdict/i, deployment: /deploy|promot|production|dev-tier/i, security: /secret|credential|token|\.env\b|password|private key|sudo/i, scope: /\bscope\b|\bclone\b|follow-up|minimal/i, style: /em dash|attribution|trailer|co-authored/i, tooling: /\bgh\b|docker|\bnpm\b|perma_ssh|crlf|dashboard|\bcurl\b/i, process: /\bgate\b|\bstage\b|orchestrat|artifact|sub-agent|\bagent\b/i };
function topicsOfText(text) { return TOPIC_IDS.filter((t) => HINTS[t].test(text)); }

// ---- scaffolding for `ergon rules new` ------------------------------------------------------------------------------
function scaffold(root, id, { title = '', scope = 'orchestrator', topics = 'process', user = true } = {}) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('the id must be lowercase words joined with dashes');
  const f = path.join(root, 'rules', `${id}.md`);
  if (fs.existsSync(f)) throw new Error(`rules/${id}.md already exists`);
  const d = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `---\ntitle: ${title || 'Short imperative title'}\nsummary: One line a person can scan.\nscope: ${scope}\ntopics: ${topics}\norigin: ${user ? 'user ' + d : 'suite'}\n---\nThe full rule, written for the agent that reads it. Say what to do, what never to do, and why when it is not obvious.\n`);
  return f;
}

module.exports = { collect, loadRegistry, syncRules, renderBlock, targets, scaffold, parseFrontmatter, parseMarkdown, checkRefs, TOPICS, FIXED_SCOPES };
