// Cross-process mutex for a run's state.json (CLI, parallel sub-agents and the dashboard all write it).
'use strict';
const fs = require('fs');
const path = require('path');

function withLock(runDir, fn) {
  const dir = path.join(runDir, '.lock');
  const t0 = Date.now();
  for (;;) {
    try { fs.mkdirSync(dir); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let age = 0; try { age = Date.now() - fs.statSync(dir).mtimeMs; } catch { /* released meanwhile */ }
      if (age > 10000) { try { fs.rmdirSync(dir); } catch { /* raced */ } continue; } // stale: holder died
      if (Date.now() - t0 > 15000) throw new Error('timeout waiting for state lock');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); // sync sleep, no CPU spin
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(dir); } catch { /* ignore */ } }
}
module.exports = { withLock };
