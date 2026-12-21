// Collects every rule that is active in an ergon setup, so the dashboard can show them and check them.
// Three kinds of source, all read-only:
//   1. ergon's own prose: skills/ergon/SKILL.md, agents/*.md, profiles/*.md (guidelines the agents follow)
//   2. gates enforced in code: ENFORCED below, each verified against the real bin/ergon source so a rule that was
//      removed or reworded in the code is reported instead of silently kept
//   3. context that also steers the sessions: ~/.claude/CLAUDE.md, ~/Projects/CLAUDE.md and the feedback memory notes
// Validity checks run on the prose rules: every `ergon <command>`, agent name and repo file path a rule mentions must exist.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

// Gates the CLI refuses to pass. `check` is a snippet of the refusal message in bin/ergon; the line is found at runtime.
const ENFORCED = [
  { id: 'gate-plan', topics: ['process'], text: 'Implementation cannot start until the plan gate is approved and the plan stage is done.', check: 'implement requires an approved plan' },
  { id: 'plan-stack', topics: ['testing'], text: 'A plan must declare the local stack per repo as REQUIRED or NOT REQUIRED with a known skip category.', check: 'unknown skip category' },
  { id: 'artifact-sections', topics: ['process'], text: 'A stage cannot be marked done unless its artifact contains the required sections.', check: 'lacks required sections' },
  { id: 'artifact-inside', topics: ['process', 'security'], text: 'Artifacts must live inside the run artifacts directory.', check: 'artifact must be inside the run artifacts dir' },
  { id: 'pass-integration', topics: ['testing'], text: 'A PASS test report needs an Integration check section that starts with RUN or NOT RUN with a category.', check: 'a PASS test report needs an' },
  { id: 'pass-no-skip', topics: ['testing'], text: 'A PASS cannot skip the local stack when the plan marks it REQUIRED.', check: 'a PASS cannot skip it' },
  { id: 'manual-recorded', topics: ['testing'], text: 'A MANUAL integration check needs the user\'s own manual verification recorded first.', check: "needs the user's manual verification" },
  { id: 'pr-needs-pass', topics: ['pull-requests', 'testing'], text: 'A PR cannot be opened unless every repo\'s test verdict is PASS.', check: 'cannot open PR: test verdict is not PASS' },
  { id: 'pr-tested-sha', topics: ['pull-requests', 'git'], text: 'A PR can only be opened from the exact commit that was tested.', check: 'differs from the tested commit' },
  { id: 'push-default', topics: ['git'], text: 'Pushing the default branch (main or master) is refused.', check: 'refusing to push the default branch' },
  { id: 'push-tested', topics: ['git', 'testing'], text: 'A push needs HEAD to be the tested commit; only a docs-only round with a stated reason may pass --allow-untested.', check: 'is not the tested commit' },
  { id: 'push-clean', topics: ['git'], text: 'A push is refused while the worktree has uncommitted changes.', check: 'uncommitted changes in the worktree' },
  { id: 'push-branch', topics: ['git'], text: 'Only the run\'s own ticket branch can be pushed.', check: "but the run's branch is" },
  { id: 'push-noforce', topics: ['git'], text: 'The push command never forces.', check: 'no --force, ever' },
  { id: 'resolve-merged', topics: ['process', 'jira'], text: 'A run cannot be resolved until all its PRs are merged.', check: 'resolve requires all PRs merged' },
  { id: 'archived-readonly', topics: ['process'], text: 'An archived run is read-only until it is unarchived.', check: 'is archived; run: ergon unarchive' },
];

// Topics a healthy rule set should cover. Classification is a keyword heuristic, so a zero here means "look", not "broken".
const TOPICS = [
  { id: 'git', label: 'Git and branches', re: /\b(git|branch|rebase|worktree|fetch|commit|force-push|force push|force-with-lease)\b/i },
  { id: 'pull-requests', label: 'Pull requests', re: /\bPRs?\b|pull request|draft/i },
  { id: 'jira', label: 'Jira', re: /\bjira\b|\bticket|transition|\bepic\b/i },
  { id: 'testing', label: 'Testing', re: /\btests?\b|\btester\b|local stack|\blint\b|verdict|regression/i },
  { id: 'deployment', label: 'Deployment and compatibility', re: /deploy|promot|backwards compatible|production|dev-tier|new-ui flag/i },
  { id: 'security', label: 'Secrets and safety', re: /secret|credential|token|\.env\b|password|private key|sudo|root-owned/i },
  { id: 'scope', label: 'Scope and follow-ups', re: /\bscope\b|\bclone\b|follow-up|follow up|split|out of scope|minimal/i },
  { id: 'style', label: 'Style and attribution', re: /em dash|attribution|trailer|co-authored|wording/i },
  { id: 'tooling', label: 'Tooling', re: /\bgh\b|docker|\bnpm\b|perma_ssh|crlf|dashboard|node_modules|\bcurl\b/i },
  { id: 'process', label: 'Process and gates', re: /\bgate\b|\bstage\b|orchestrat|\bresume\b|artifact|sub-agent|\bagent\b/i },
];

const NORMATIVE = /\b(never|must|always|do not|don't|only|required|refuse[sd]?|may not|not allowed|forbidden|standing-approved|should|no new)\b/i;
const USER_TAG = /\(user (?:rule|decision|requirement)s?\b/i;   // the parenthesised tag, e.g. (user rule, 2026-12-17)
const DATE = /\d{4}-\d{2}-\d{2}/;

function readIf(p) { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } }
function topicsOf(text) { return TOPICS.filter((t) => t.re.test(text)).map((t) => t.id); }

// Split a markdown file into rule candidates: bullets and paragraphs outside code fences, tables and frontmatter.
// A candidate is kept when it reads as normative or carries a user-rule tag. Headings give the section and may carry
// a user-rule tag with a date that their items inherit.
function parseMarkdown(text, opts = {}) {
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
    if (h) {
      flush(); section = h[2].trim();
      inherited = USER_TAG.test(section) ? { date: (section.match(DATE) || [])[0] || '' } : (h[1].length <= 2 ? null : inherited);
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    if (/^\s*\|/.test(line)) { flush(); continue; }                          // table rows are reference data, not rules
    const b = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
    if (b) { flush(); cur = { line: i + 1, parts: [b[1]] }; continue; }
    if (cur && /^\s{2,}\S/.test(raw)) { cur.parts.push(line.trim()); continue; }   // continuation of a bullet
    if (!cur) cur = { line: i + 1, parts: [] };                                 // start of a paragraph
    cur.parts.push(line.trim());
  }
  flush();
  return { meta, items };
}

function knownCommands(root) {
  const r = spawnSync(process.execPath, [path.join(root, 'bin', 'ergon'), 'help', '--all'], { encoding: 'utf8', timeout: 10000 });
  if (r.status !== 0) return null;
  const m = (r.stdout || '').split('All commands:')[1]; if (!m) return null;
  return new Set(m.split('\n').slice(1).map((l) => l.trim()).filter((l) => /^[a-z][a-z-]*$/.test(l)));
}

// Problems a prose rule can have that a machine can see: it names something that does not exist any more.
function checkRefs(text, ctx) {
  const issues = [];
  for (const m of text.matchAll(/`ergon ([a-z][a-z-]*)[^`]*`/g)) {
    if (ctx.commands && !ctx.commands.has(m[1]) && !['dashboard'].includes(m[1])) issues.push(`mentions the command "ergon ${m[1]}", which does not exist`);
  }
  for (const m of text.matchAll(/\bergon-[a-z]+(?:-[a-z]+)*\b/g)) {
    if (ctx.agents.size && !ctx.agents.has(m[0]) && !/^ergon-(test|state|suite)/.test(m[0])) issues.push(`mentions the agent "${m[0]}", which has no file in agents/`);
  }
  for (const m of text.matchAll(/`((?:profiles|config|agents|skills|lib|tests|dashboard|bin)\/[A-Za-z0-9_./-]+)`/g)) {
    const rel = m[1]; if (/[<*]/.test(rel)) continue;
    const found = [ctx.root, path.join(ctx.root, 'skills', 'ergon')].some((b) => fs.existsSync(path.join(b, rel)));
    if (!found) issues.push(`mentions the file "${rel}", which does not exist`);
  }
  return [...new Set(issues)];
}

function collect(opts = {}) {
  const root = opts.root || path.resolve(__dirname, '..');
  const home = opts.home || os.homedir();
  const rules = [], sources = [];
  const agentsDir = path.join(root, 'agents');
  const agents = new Set(fs.existsSync(agentsDir) ? fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')) : []);
  const ctx = { root, agents, commands: opts.commands === undefined ? knownCommands(root) : opts.commands };
  let n = 0;
  const addMd = (file, origin, label, extra = {}) => {
    const text = readIf(file); if (text == null) return;
    const { meta, items } = parseMarkdown(text);
    const shown = origin === 'ergon' ? path.relative(root, file) : file.replace(home, '~');
    sources.push({ file: shown, origin, label, description: meta.description || '', count: items.length });
    for (const it of items) {
      rules.push({ id: `r${++n}`, kind: 'guideline', origin, source: shown, line: it.line, section: it.section, text: it.text,
        user: it.user, topics: topicsOf(it.text), issues: origin === 'ergon' ? checkRefs(it.text, ctx) : [], ...extra });
    }
  };
  const skillDir = path.join(root, 'skills', 'ergon');
  addMd(path.join(skillDir, 'SKILL.md'), 'ergon', 'Orchestrator skill');
  if (fs.existsSync(agentsDir)) for (const f of fs.readdirSync(agentsDir).sort()) if (f.endsWith('.md')) addMd(path.join(agentsDir, f), 'ergon', 'Agent');
  for (const f of ['core.md', 'ssp.md']) addMd(path.join(skillDir, 'profiles', f), 'ergon', 'Test profile');
  const stacks = path.join(skillDir, 'profiles', 'stacks');
  if (fs.existsSync(stacks)) for (const f of fs.readdirSync(stacks).sort()) if (f.endsWith('.md')) addMd(path.join(stacks, f), 'ergon', 'Stack recipe');

  // Enforced gates: find each one in bin/ergon and report the ones that are gone.
  const bin = readIf(path.join(root, 'bin', 'ergon')) || '', binLines = bin.split('\n');
  sources.push({ file: 'bin/ergon', origin: 'enforced', label: 'Enforced by the CLI', description: 'Gates the CLI refuses to pass; a prompt cannot skip them.', count: ENFORCED.length });
  for (const g of ENFORCED) {
    const idx = binLines.findIndex((l) => l.includes(g.check));
    rules.push({ id: `r${++n}`, kind: 'enforced', origin: 'enforced', source: 'bin/ergon', line: idx >= 0 ? idx + 1 : 0, section: 'CLI gates', text: g.text,
      user: null, topics: g.topics, verified: idx >= 0, issues: idx >= 0 ? [] : [`the refusal "${g.check}" was not found in bin/ergon: the rule was removed or reworded, update the list in lib/rules.js`] });
  }

  // Context outside the repo that also steers sessions.
  addMd(path.join(home, '.claude', 'CLAUDE.md'), 'context', 'Your global instructions');
  addMd(path.join(home, 'Projects', 'CLAUDE.md'), 'context', 'Workspace instructions');
  const memDir = path.join(home, '.claude', 'projects', root.replace(/[\\/]/g, '-'), 'memory');
  if (fs.existsSync(memDir)) {
    for (const f of fs.readdirSync(memDir).sort()) {
      if (!f.endsWith('.md') || f === 'MEMORY.md') continue;
      const text = readIf(path.join(memDir, f)); if (!text) continue;
      const { meta } = parseMarkdown(text), type = (text.match(/^\s*type:\s*(\w+)/m) || [])[1];
      if (type !== 'feedback') continue;
      const body = text.replace(/^---[\s\S]*?\n---\n?/, '').trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ');
      const shown = path.join('~/.claude/.../memory', f);
      sources.push({ file: shown, origin: 'context', label: 'Memory note', description: meta.description || '', count: 1 });
      rules.push({ id: `r${++n}`, kind: 'guideline', origin: 'context', source: shown, line: 1, section: 'Memory (feedback)', text: body, user: { date: '' }, topics: topicsOf(body), issues: [] });
    }
  }

  const coverage = TOPICS.map((t) => ({ id: t.id, label: t.label, count: rules.filter((r) => r.topics.includes(t.id)).length }));
  const problems = rules.filter((r) => r.issues.length).flatMap((r) => r.issues.map((msg) => ({ rule: r.id, source: r.source, line: r.line, msg })));
  return {
    generated: new Date().toISOString(), rules, sources, coverage, problems,
    summary: { total: rules.length, enforced: rules.filter((r) => r.kind === 'enforced').length, user: rules.filter((r) => r.user).length, problems: problems.length },
  };
}

module.exports = { collect, parseMarkdown, checkRefs, ENFORCED, TOPICS };
