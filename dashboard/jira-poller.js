// Optional Jira poller. Enabled only when these env vars are set (never read from files, never logged):
//   JIRA_BASE_URL   e.g. https://yourorg.atlassian.net   (must be https)
//   JIRA_EMAIL      account email for the API token
//   JIRA_API_TOKEN  Atlassian API token (read-only scopes are enough)
// Read-only: GETs issue fields for runs that are not finished and merges them into state.jira.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { withLock } = require('../lib/lock');

function start({ runsDir, keyRe, intervalSecs = 60, log = console.log }) {
  const base = (process.env.JIRA_BASE_URL || '').replace(/\/+$/, '');
  const email = process.env.JIRA_EMAIL, token = process.env.JIRA_API_TOKEN;
  if (!base || !email || !token) { log('jira poller: disabled (set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN to enable)'); return false; }
  if (!/^https:\/\/[^/]+$/.test(base)) { log('jira poller: disabled (JIRA_BASE_URL must be an https origin)'); return false; }
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  const hash = (v) => crypto.createHash('sha1').update(JSON.stringify(v ?? null)).digest('hex');
  let backoff = 0;

  async function pollOne(key) {
    const url = `${base}/rest/api/3/issue/${key}?fields=status,issuetype,priority,assignee,summary,description,comment`;
    const r = await fetch(url, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (r.status === 429) { backoff = 5; throw new Error('rate limited'); }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const f = (await r.json()).fields || {};
    withLock(path.join(runsDir, key), () => {
      const p = path.join(runsDir, key, 'state.json');
      const s = JSON.parse(fs.readFileSync(p, 'utf8'));
      const prev = s.jira || {}; const j = { ...prev };
      j.status = f.status?.name || prev.status; j.type = f.issuetype?.name || prev.type;
      j.priority = f.priority?.name || prev.priority; j.assignee = f.assignee?.displayName || '';
      j.url = `${base}/browse/${key}`; j.synced = new Date().toISOString(); j.synced_by = 'poller';
      j.comments = f.comment?.total ?? prev.comments;
      const dh = hash(f.description), sh = hash(f.summary);
      if (!prev.desc_hash0) { j.desc_hash0 = dh; j.summary_hash0 = sh; j.comments0 = j.comments; }
      j.description_changed = dh !== (j.desc_hash0 || dh) || sh !== (j.summary_hash0 || sh);
      j.new_comments = Math.max(0, (j.comments ?? 0) - (j.comments0 ?? j.comments ?? 0));
      if (prev.status && j.status !== prev.status) j.history = [...(prev.history || []), { t: j.synced, from: prev.status, to: j.status }].slice(-30);
      const changed = JSON.stringify({ ...j, synced: 0 }) !== JSON.stringify({ ...prev, synced: 0 });
      s.jira = j; s.updated = j.synced;
      fs.writeFileSync(p + '.tmp', JSON.stringify(s, null, 2)); fs.renameSync(p + '.tmp', p);
      if (changed && prev.status !== j.status && prev.status) fs.appendFileSync(path.join(runsDir, key, 'events.jsonl'), JSON.stringify({ t: j.synced, level: 'warn', msg: `Jira status changed in Jira: ${prev.status} -> ${j.status}` }) + '\n');
      if (j.description_changed && !prev.description_changed) fs.appendFileSync(path.join(runsDir, key, 'events.jsonl'), JSON.stringify({ t: j.synced, level: 'warn', msg: 'Jira ticket summary/description changed since the first sync' }) + '\n');
    });
  }

  async function tick() {
    if (backoff > 0) { backoff--; return; }
    let keys = [];
    try { keys = fs.readdirSync(runsDir).filter((k) => keyRe.test(k)); } catch { return; }
    for (const key of keys) {
      try {
        const s = JSON.parse(fs.readFileSync(path.join(runsDir, key, 'state.json'), 'utf8'));
        if (s.status === 'done') continue;
        await pollOne(key);
      } catch (e) { log(`jira poller: ${key}: ${e.message}`); } // message only: never the headers
    }
  }
  setInterval(tick, intervalSecs * 1000).unref(); tick();
  log(`jira poller: enabled for ${base} every ${intervalSecs}s`);
  return true;
}
module.exports = { start };
