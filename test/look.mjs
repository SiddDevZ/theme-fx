// node test/look.mjs <effect> <out.png> : both ways on the plain page, as a sheet of frames
import { createRequire } from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path'
const { chromium } = createRequire(process.env.PW || import.meta.url)('playwright'), [fx, out, query = ''] = process.argv.slice(2), root = path.resolve(import.meta.dirname, '..')
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.wasm': 'application/wasm' }
const server = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }).end(d)) }).listen(0)
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--use-mock-keychain', '--password-store=basic'] }), p = await b.newPage({ viewport: { width: 1280, height: 800 } }), errors = []
p.on('pageerror', e => errors.push(e.message)); p.on('console', m => ['error', 'warning'].includes(m.type()) && errors.push(m.text()))
await p.goto(`http://localhost:${server.address().port}/demo/plain.html?fx=${fx}${query}`); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 15000 }); await p.waitForTimeout(1500)
const shots = [], left = () => p.evaluate(() => [document.documentElement.className || document.documentElement.dataset.theme || 'light', document.querySelectorAll('[data-theme-fx]').length])
for (const way of ['dark', 'light']) {
  await p.evaluate(() => { globalThis.F = []; let l = performance.now(); const f = t => { F.push(t - l); l = t; if (F.length < 260) requestAnimationFrame(f) }; requestAnimationFrame(f) })
  await p.click('#theme'); const t0 = Date.now(); for (let i = 0; i < 8; i++) { await p.waitForTimeout(Math.max(0, i * 330 + 60 - (Date.now() - t0))); shots.push(await p.screenshot({ type: 'jpeg', quality: 70, scale: 'css' })) }
  await p.waitForTimeout(2600); console.log(way, JSON.stringify(await left()), await p.evaluate(() => { const s = F.slice(2).sort((a, b) => a - b); return `frames median ${s[s.length >> 1].toFixed(1)} slow ${s.filter(v => v > 34).length} of ${s.length}` }))
}
console.log('errors', errors.length, errors.slice(0, 4)); const q = await b.newPage({ viewport: { width: 1920, height: 1200 } }); await q.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;background:#888">${shots.map(s => `<img style="width:100%" src="data:image/jpeg;base64,${s.toString('base64')}">`).join('')}`); await q.screenshot({ path: out }); await b.close(); server.close()
