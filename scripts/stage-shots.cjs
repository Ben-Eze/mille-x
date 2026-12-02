// P10.6 · Render a Stage talk to pictures: every beat (or some), a contact sheet, console errors.
// Usage: npx electron scripts/stage-shots.cjs <talk folder> [out folder] [--beats=1,2.5] [--size=1280x720]
//        [--mode=thumb|present|read] [--settle=900] [--sheet-only] [--overview]
// Serves the folder on a local port (like mille-X does), uses this repo's src/stage/stage.js as the player.
const { app, BrowserWindow } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const args = process.argv.slice(2)
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? true] }))
const [dir, outArg] = args.filter((a) => !a.startsWith('--'))
if (!dir) {
  console.error('usage: npx electron scripts/stage-shots.cjs <talk folder> [out folder] [--beats=…] [--size=WxH] [--mode=…]')
  process.exit(2)
}
const talk = path.resolve(dir)
const out = path.resolve(outArg || path.join(talk, '..', '_shots', path.basename(talk)))
const [W, H] = String(flags.size || '1280x720').split('x').map(Number)
const settle = +(flags.settle || 900)
const repo = path.join(__dirname, '..')
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.woff2': 'font/woff2' }

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  let f
  if (u.pathname === '/talk/stage.js' || u.pathname === '/@stage/stage.js') f = path.join(repo, 'src', 'stage', 'stage.js')
  else if (u.pathname === '/@stage/stage-edit.js') f = path.join(repo, 'src', 'stage', 'stage-edit.js')
  else if (u.pathname.startsWith('/talk/')) f = path.join(talk, decodeURIComponent(u.pathname.slice(6)) || 'index.html')
  if (u.pathname === '/talk/' ) f = path.join(talk, 'index.html')
  if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404)
    return res.end()
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' })
  res.end(fs.readFileSync(f))
})

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('force-device-scale-factor', '1')
app.whenReady().then(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  const base = `http://127.0.0.1:${port}/talk/`
  fs.mkdirSync(out, { recursive: true })
  const win = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, paintWhenInitiallyHidden: true, webPreferences: { backgroundThrottling: false } })
  const errors = []
  win.webContents.on('console-message', (e) => {
    const { level: lv, message, lineNumber: line, sourceId: source } = e
    const level = { info: 1, warning: 2, error: 3 }[lv] ?? lv
    if (level >= 2) errors.push(`${level === 3 ? 'error' : 'warn'}: ${message} (${path.basename(source || '')}:${line})`)
  })
  const mode = flags.mode || 'thumb'
  await win.loadURL(base + '?mode=' + mode + (flags.cut ? '&cut=' + encodeURIComponent(flags.cut) : ''))
  for (let i = 0; i < 80; i++) {
    if (await win.webContents.executeJavaScript('!!window.mxReady || !!document.querySelector(".mx-read-text")').catch(() => false)) break
    await new Promise((r) => setTimeout(r, 100))
  }
  await new Promise((r) => setTimeout(r, settle))
  const shots = []
  if (mode === 'read') {
    const hgt = await win.webContents.executeJavaScript('document.documentElement.scrollHeight')
    for (let y = 0, i = 0; y < hgt && i < 12; y += Math.round(H * 0.9), i++) {
      await win.webContents.executeJavaScript(`scrollTo(0, ${y}); new Promise(r => setTimeout(r, 500))`)
      const img = await win.webContents.capturePage()
      const f = path.join(out, `read-${String(i).padStart(2, '0')}.png`)
      fs.writeFileSync(f, img.toPNG())
      shots.push({ n: 'read ' + i, f, url: img.resize({ width: 480 }).toDataURL() })
    }
  } else {
    const all = await win.webContents.executeJavaScript('window.__mx ? window.__mx.order.slice() : []')
    const beats = flags.beats ? String(flags.beats).split(',') : all
    if (flags.overview) {
      await win.webContents.executeJavaScript(`(() => { const m = window.__mx; m.drawPath(); m.applyCam(m.camFor('all', 0.05, 0)); })()`)
      await new Promise((r) => setTimeout(r, 300))
      const img = await win.webContents.capturePage()
      const f = path.join(out, `overview.png`)
      fs.writeFileSync(f, img.toPNG())
      shots.push({ n: 'overview', f, url: img.resize({ width: 480 }).toDataURL() })
      await win.webContents.executeJavaScript(`document.querySelector('.mx-pathsvg') && (document.querySelector('.mx-pathsvg').style.display='none')`)
    }
    for (const n of beats) {
      await win.webContents.executeJavaScript(`window.__mx.go(${JSON.stringify(n)}, { instant: ${mode === 'thumb'} }); new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), ${mode === 'thumb' ? 350 : 2600}))`)
      const img = await win.webContents.capturePage()
      const f = path.join(out, `beat-${n.replace(/\./g, '_')}.png`)
      if (!flags['sheet-only']) fs.writeFileSync(f, img.toPNG())
      shots.push({ n, f, url: img.resize({ width: 480 }).toDataURL() })
    }
  }
  // contact sheet
  const cols = 4
  const cw = 360
  const ch = Math.round((cw * H) / W)
  const rows = Math.ceil(shots.length / cols)
  const sheet = new BrowserWindow({ show: false, width: cols * (cw + 8) + 8, height: rows * (ch + 30) + 8, useContentSize: true, paintWhenInitiallyHidden: true, enableLargerThanScreen: true })
  const html = `<body style="margin:0;overflow:hidden;background:#222;font:600 13px system-ui;color:#eee;display:grid;grid-template-columns:repeat(${cols},${cw}px);gap:8px;padding:8px">${shots.map((s) => `<div><div style="height:22px">${s.n}</div><img src="${s.url}" width="${cw}" height="${ch}" style="display:block"></div>`).join('')}</body>`
  const sheetHtml = path.join(out, '_sheet.html')
  fs.writeFileSync(sheetHtml, html)
  await sheet.loadFile(sheetHtml)
  await new Promise((r) => setTimeout(r, 500))
  const img = await sheet.webContents.capturePage()
  const sheetFile = path.join(out, mode === 'read' ? 'sheet-read.png' : 'sheet.png')
  fs.writeFileSync(sheetFile, img.toPNG())
  let problems = []
  if (mode !== 'read') problems = await win.webContents.executeJavaScript('window.__mx && window.__mx.lint ? window.__mx.lint().filter(p => p.level !== "info").map(p => p.level + ": " + p.msg) : []').catch(() => [])
  console.log(JSON.stringify({ out, sheet: sheetFile, beats: shots.map((s) => s.n), errors: errors.filter((e) => !/Electron Security Warning/.test(e)), problems }, null, 1))
  app.quit()
})
