// Desktop notification, best effort and never throwing. ERGON_NOTIFY=0 disables, ERGON_NOTIFY=log prints instead (tests).
'use strict';
const { execFile } = require('child_process');
const flat = (s, n) => String(s || '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);

function notify(title, body, url) {
  const mode = process.env.ERGON_NOTIFY;
  if (mode === '0') return Promise.resolve();
  title = flat(title, 80); body = flat(body, 200); url = /^https?:\/\/[^\s'"<>]+$/.test(url || '') ? url : '';
  if (mode === 'log') { console.log(`NOTIFY | ${title} | ${body}${url ? ' | ' + url : ''}`); return Promise.resolve(); }
  return new Promise((resolve) => {
  const done = () => resolve();
  try {
    if (process.env.WSL_DISTRO_NAME) {
      const q = (x) => x.replace(/'/g, "''");
      const ps = `[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]|Out-Null;` +
        `$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02);` +
        `$t=$x.GetElementsByTagName('text');$t[0].AppendChild($x.CreateTextNode('${q(title)}'))|Out-Null;$t[1].AppendChild($x.CreateTextNode('${q(body)}'))|Out-Null;` +
        (url ? `$x.DocumentElement.SetAttribute('activationType','protocol');$x.DocumentElement.SetAttribute('launch','${q(url)}');` : '') +
        `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))`;
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 15000 }, done);
    } else if (process.platform === 'darwin') {
      execFile('osascript', ['-e', `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`], { timeout: 10000 }, done);
    } else {
      execFile('notify-send', [title, body], { timeout: 10000 }, done);
    }
  } catch { resolve(); /* no notifier available */ }
  });
}
module.exports = { notify };
