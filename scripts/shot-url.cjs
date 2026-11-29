// Screenshot a built renderer page at a given size: used to review the companion apps at device sizes.
// Usage: npx electron-vite build && npx electron scripts/shot-url.cjs companion.html "device=phone" 390x844 shots/phone.png
const { app, BrowserWindow } = require('electron')
const { mkdirSync, writeFileSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')

const [page, query, size, out] = process.argv.slice(2)
const [w, h] = size.split('x').map(Number)

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: w, height: h, useContentSize: true, webPreferences: { offscreen: false } })
  await win.loadFile(join(__dirname, '..', 'out', 'renderer', page), { search: query })
  await new Promise((r) => setTimeout(r, 900))
  const img = await win.webContents.capturePage()
  mkdirSync(dirname(resolve(out)), { recursive: true })
  writeFileSync(resolve(out), img.toPNG())
  app.quit()
})
