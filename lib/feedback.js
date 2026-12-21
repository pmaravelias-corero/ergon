'use strict';
// Which PR comments and reviews count as feedback to handle, as stable ids for `ergon watch-pr`.
// Two traps this guards against:
//  - The Claude Code Review job posts ONE comment and edits it in place, first as a "working" placeholder
//    and later with the findings. An id of just the comment id marks the placeholder as seen, so the
//    finished review is never noticed. So an issue comment's id includes its updated_at, and a comment
//    that is still a placeholder is left out until it has finished.
//  - Status-only bots (the GitOps flux table) are not feedback and must not wake the watcher.
const IGNORED_AUTHORS = new Set(['corero-gitops-flux[bot]', 'github-actions[bot]', 'dependabot[bot]']);
const WORKING = /\bis working\b/i;

const login = (c) => (c.user && c.user.login) || (c.author && c.author.login) || '';
const inProgress = (c) => /\[bot\]$|^claude$/.test(login(c)) && WORKING.test(String(c.body || '').slice(0, 200));

function feedbackIds({ ic = [], rvs = [], rc = [] }) {
  return [
    ...ic.filter((c) => !IGNORED_AUTHORS.has(login(c)) && !inProgress(c)).map((c) => `ic:${c.id}@${c.updated_at || ''}`),
    ...rvs.filter((r) => !IGNORED_AUTHORS.has(login(r)) && (r.body || r.state !== 'COMMENTED')).map((r) => `rv:${r.id}`),
    ...rc.filter((c) => !IGNORED_AUTHORS.has(login(c))).map((c) => `rc:${c.id}@${c.updated_at || ''}`),
  ];
}
// An id from before this change ("ic:123") still counts as seen for the same comment.
function isSeen(id, seen) { return seen.includes(id) || seen.includes(id.replace(/@.*$/, '')); }

module.exports = { feedbackIds, isSeen, IGNORED_AUTHORS };
