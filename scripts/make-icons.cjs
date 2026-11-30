// Renders the app icon SVGs to the raster files Windows and phones need. Run: npx electron scripts/make-icons.cjs
// Sources: src/renderer/public/icon.svg (full mark, logo H: X + 1/0/0/0 as IBM Plex Mono Bold outlines) and favicon.svg (X only, for 16 px,
// where the digits can't be read). Outputs: build/icon.ico + build/icon.png (electron-builder picks these up),
// src/renderer/public/icon-192.png, icon-512.png, apple-touch-icon.png (companion PWA).
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const pub = path.join(root, 'src/renderer/public')
const full = fs.readFileSync(path.join(pub, 'icon.svg'), 'utf8')
const small = fs.readFileSync(path.join(pub, 'favicon.svg'), 'utf8')
const svgFor = (size) => (size <= 16 ? small : full)

app.disableHardwareAcceleration()

async function render(win, svg, size) {
  const html = `<html><body style="margin:0;background:transparent"><img width="${size}" height="${size}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`
  win.setContentSize(size, size)
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'))
  await new Promise((r) => setTimeout(r, 150))
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size })
  return img.resize({ width: size, height: size, quality: 'best' }).toPNG()
}

/** ICO with PNG-encoded entries (supported since Windows Vista). */
function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(entries.length, 4)
  let offset = head.length
  entries.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i
    head.writeUInt8(size >= 256 ? 0 : size, o)
    head.writeUInt8(size >= 256 ? 0 : size, o + 1)
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(png.length, o + 8)
    head.writeUInt32LE(offset, o + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...entries.map((e) => e.png)])
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    webPreferences: { offscreen: true, zoomFactor: 1 }
  })
  const png = async (size) => render(win, svgFor(size), size)
  const icoSizes = [16, 24, 32, 48, 64, 128, 256]
  const entries = []
  for (const size of icoSizes) entries.push({ size, png: await png(size) })
  fs.mkdirSync(path.join(root, 'build'), { recursive: true })
  fs.writeFileSync(path.join(root, 'build/icon.ico'), ico(entries))
  fs.writeFileSync(path.join(root, 'build/icon.png'), await png(512))
  fs.writeFileSync(path.join(pub, 'icon-512.png'), await png(512))
  fs.writeFileSync(path.join(pub, 'icon-192.png'), await png(192))
  fs.writeFileSync(path.join(pub, 'apple-touch-icon.png'), await png(180))
  console.log('icons written')
  app.quit()
})
