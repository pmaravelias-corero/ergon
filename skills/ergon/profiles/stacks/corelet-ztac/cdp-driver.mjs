import { spawn } from 'node:child_process'
const BIN = process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell'
const PORT = 9333, BASE = 'http://127.0.0.1:5199/'
const cases = {
  normal: { status: 200, body: { grafanaPublicUrl: 'http://127.0.0.1:5199', orgId: 3, dashboards: [{ uid: 'cnsztac-overview', title: 'ZTAC Overview', url: '/d/abc/overview' }] } },
  'dashboards-missing': { status: 200, body: { grafanaPublicUrl: 'x', orgId: null } },
  'dashboards-null': { status: 200, body: { grafanaPublicUrl: 'x', orgId: null, dashboards: null } },
  'dashboards-empty': { status: 200, body: { grafanaPublicUrl: 'x', orgId: null, dashboards: [] } },
  'error-body': { status: 200, body: { error: 'Grafana org not found', grafanaPublicUrl: 'x', orgId: null } },
  'dashboard-not-in-list': { status: 200, body: { grafanaPublicUrl: 'x', orgId: null, dashboards: [{ uid: 'other', title: 'O', url: '/d/o' }] } },
}
const chrome = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--user-data-dir=/tmp/ztac-scratch/chrome-profile', 'about:blank'], { stdio: 'ignore' })
console.log('chrome pid', chrome.pid)
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
let tabs
for (let i = 0; i < 50; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.length) break } catch {} await sleep(200) }
const results = []
async function run(name, flag) {
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise(r => ws.onopen = r)
  let id = 0; const pending = new Map(); const exceptions = [], consoleErrors = []; let apiHits = 0
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ method, params, id: i })) })
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); return }
    if (d.method === 'Runtime.exceptionThrown') exceptions.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300))
    if (d.method === 'Fetch.requestPaused') {
      const { requestId, request } = d.params
      if (request.url.includes('/api/ztac/grafana/dashboards')) {
        apiHits++
        const c = cases[name]
        await send('Fetch.fulfillRequest', { requestId, responseCode: c.status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(c.body)).toString('base64') })
      } else if (request.url.startsWith('http://127.0.0.1:5199/d/')) {
        await send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from('<html>grafana stub</html>').toString('base64') })
      } else await send('Fetch.continueRequest', { requestId })
    }
  }
  await send('Runtime.enable'); await send('Page.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  await send('Page.navigate', { url: `${BASE}?newui=${flag ? 1 : 0}` })
  await sleep(3000)
  const ev = await send('Runtime.evaluate', { returnByValue: true, expression: `JSON.stringify({text: document.body.innerText, iframe: [...document.querySelectorAll('iframe')].map(f=>f.src), toasts: window.toasts, rootChildren: document.getElementById('root').children.length, unhandled: document.body.innerText.includes('Unhandled application error')})` })
  const page = JSON.parse(ev.result.value)
  results.push({ case: name, newUi: flag, apiHits, exceptions, consoleErrors, ...page })
  ws.close()
  await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`)
}
for (const n of Object.keys(cases)) for (const f of [false, true]) await run(n, f)
console.log(JSON.stringify(results, null, 1))
chrome.kill()
