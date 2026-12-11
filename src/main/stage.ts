// P10.6 · Stage: talks as one world + a path of beats + a script (docs/04-stage.md). A talk is a `.deck` folder like a
// P10.5 slide deck, told apart by <meta name="mx-format" content="stage/…">: index.html, stage.js (the player, kept up
// to date here), STAGE.md (the format, for Claude), assets\, .history\ (versions).
import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, BrowserWindow, desktopCapturer, ipcMain, screen, session, shell } from 'electron'
import * as D from './data'
import { broadcast } from './ipc-data'
import { log } from './logger'
import { deckDir, deckUrl, ensureServer, indexOf, lastWritten, linkTo, onRecordingDone, outDir, selfContained, slugify, writeAtomic } from './decks'
import { STAGE_JS, STAGE_MD } from './stageAssets'

export const isStageHtml = (html: string): boolean => /<meta\s+name="mx-format"\s+content="stage\//i.test(html)
export const isStage = (name: string): boolean => {
  try {
    return isStageHtml(readFileSync(indexOf(name), 'utf8').slice(0, 4000))
  } catch {
    return false
  }
}

/** Put the current player and guide into a talk folder (a talk carries its own player so it works anywhere). */
function upgrade(dir: string): void {
  const js = join(dir, 'stage.js')
  if (!existsSync(js) || readFileSync(js, 'utf8') !== STAGE_JS) writeFileSync(js, STAGE_JS)
  const md = join(dir, 'STAGE.md')
  if (!existsSync(md) || readFileSync(md, 'utf8') !== STAGE_MD) writeFileSync(md, STAGE_MD)
  mkdirSync(join(dir, 'assets'), { recursive: true })
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** A new talk: an opening, a map of the argument (three ideas you can zoom into) and a close. */
function starter(title: string, who: string): string {
  const t = esc(title)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="mx-format" content="stage/1">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t}</title>
<style id="mx-theme">
:root{--bg:#0e1013;--ink:#f1ede4;--muted:#8b919b;--accent:#ff5a36;--panel:#171a1f;--display:'Segoe UI Variable Display','Segoe UI',system-ui,sans-serif;--text:'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;--mono:'Cascadia Code',Consolas,monospace}
body{font-family:var(--text);color:var(--ink)}
</style>
<style>
.frame{background:var(--bg)}
.kicker{font:700 22px var(--text);letter-spacing:.22em;text-transform:uppercase;color:var(--accent)}
.big{font:700 132px/1.02 var(--display);letter-spacing:-.02em;margin:0}
.idea{background:var(--panel);border-radius:28px;padding:56px;box-shadow:0 30px 80px rgba(0,0,0,.35)}
.idea h2{font:700 72px/1.05 var(--display);margin:0 0 24px}
.idea p{font-size:34px;line-height:1.4;color:var(--muted);margin:0}
.num{font:800 220px/1 var(--display);color:var(--accent);opacity:.9}
</style>
</head>
<body>
<div id="world">
  <section class="frame" id="f-open" data-label="Opening" style="left:0px;top:0px;width:1920px;height:1080px">
    <div class="el kicker" id="t-kicker" style="left:160px;top:330px;width:1200px">${esc(who)}</div>
    <h1 class="el big" id="t-title" style="left:160px;top:380px;width:1600px">${t}</h1>
    <div class="el" id="t-line" data-in="1.5" data-fx="wipe" style="left:160px;top:640px;width:520px;height:8px;background:var(--accent)"></div>
  </section>
  <section class="frame" id="f-map" data-label="The argument" style="left:2400px;top:-600px;width:5600px;height:2300px">
    <div class="el kicker" id="m-k" style="left:200px;top:160px;width:2000px;font-size:44px">The argument in three moves</div>
    <div class="el idea" id="i-1" data-dim style="left:200px;top:420px;width:1600px;height:1500px"><div class="num">1</div><h2>The problem</h2><p>Double-click to edit. Zoom in to add detail inside this idea; the camera will follow.</p></div>
    <div class="el idea" id="i-2" data-dim data-in="2.2" data-fx="rise" style="left:2000px;top:420px;width:1600px;height:1500px"><div class="num">2</div><h2>The insight</h2><p>Each idea is a place in the world. Beats fly the camera between places.</p></div>
    <div class="el idea" id="i-3" data-dim data-in="2.4" data-fx="rise" style="left:3800px;top:420px;width:1600px;height:1500px"><div class="num">3</div><h2>The result</h2><p>Make a short cut and a long cut of the same talk: Cut ▾ in the bar.</p></div>
  </section>
  <section class="frame" id="f-close" data-label="Close" style="left:0px;top:1700px;width:1920px;height:1080px">
    <h1 class="el big" id="c-title" data-fx="blur" data-in="4" style="left:160px;top:400px;width:1600px">Thank you.</h1>
  </section>
</div>
<script type="application/json" id="mx-path">
{
  "title": ${JSON.stringify(title)},
  "target": 600,
  "beats": [
    {"n":"1","view":"f-open","label":"Opening","say":"Say what the audience will get from the next ten minutes."},
    {"n":"1.5","say":"One line underneath: the promise."},
    {"n":"2","view":"f-map","label":"Map","say":"Here is the whole argument at once, so nobody gets lost."},
    {"n":"2.2","say":"The second move."},
    {"n":"2.4","say":"And the third."},
    {"n":"3","view":"i-1","dim":true,"label":"The problem","say":"Zoom into the first idea."},
    {"n":"3.5","view":"i-2","label":"The insight","say":"Then the second."},
    {"n":"3.8","view":"i-3","label":"The result","say":"Then the third."},
    {"n":"4","view":"f-close","dim":false,"t":"dip","label":"Close","say":"End on one sentence they will repeat to someone else."}
  ],
  "cuts": {
    "Short": ["1","2","2.2","2.4","4"]
  }
}
</script>
<script src="stage.js"></script>
</body>
</html>
`
}

function newStage(title: string, projects?: string[] | null): string {
  const name = D.freeDeckName(`${slugify(title)}.deck`)
  const dir = deckDir(name)
  mkdirSync(dir, { recursive: true })
  D.setDeckProjects(name, linkTo(projects))
  upgrade(dir)
  writeAtomic(indexOf(name), starter(title, D.currentProject().name))
  return name
}

// ------------------------------------------------------------------------------------------------ slides → talk

/** A classic slide deck (P10.5, or an imported PowerPoint) as a talk: each slide becomes a frame laid out on the canvas
 *  (five to a row), with one beat per slide; the deck's own styles keep working. Written as a new talk next to it. */
function fromSlides(name: string): string {
  const html = readFileSync(indexOf(name), 'utf8')
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? basename(name, '.deck')
  const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
  const slides = [...html.matchAll(/<section\b([^>]*\bclass="[^"]*\bslide\b[^"]*"[^>]*)>([\s\S]*?)<\/section>/g)]
  const W = 1920
  const H = 1080
  const frames: string[] = []
  const beats: string[] = []
  slides.forEach((m, i) => {
    const attrs = m[1]
    const style = /style="([^"]*)"/.exec(attrs)?.[1] ?? ''
    const x = (i % 5) * (W + 200)
    const y = Math.floor(i / 5) * (H + 240)
    const id = `s${i + 1}`
    const inner = m[2].replace(/class="box\b/g, 'class="el box')
    const label = (/<(?:h1|h2|p|div)[^>]*>([^<]{2,80})/.exec(inner)?.[1] ?? `Slide ${i + 1}`).trim()
    frames.push(`  <section class="frame slide" id="${id}" data-label="${esc(label)}" style="${esc(style)}${style && !style.trim().endsWith(';') ? ';' : ''}left:${x}px;top:${y}px;width:${W}px;height:${H}px">\n${inner.trim()}\n  </section>`)
    beats.push(`    {"n":"${i + 1}","view":"${id}","label":${JSON.stringify(label)}${i ? '' : ',"t":"cut"'}}`)
  })
  const out = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="mx-format" content="stage/1">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style id="mx-theme">
:root{--bg:#15181c;--ink:#1d2024;--muted:#6b7280;--accent:#c2410c}
body{background:#15181c}
</style>
<style>
${styles}
</style>
</head>
<body>
<div id="world">
${frames.join('\n')}
</div>
<script type="application/json" id="mx-path">
{
  "title": ${JSON.stringify(title)},
  "beats": [
${beats.join(',\n')}
  ],
  "cuts": {
  }
}
</script>
<script src="stage.js"></script>
</body>
</html>
`
  const nn = D.freeDeckName(`${slugify(title)}-talk.deck`)
  const dir = deckDir(nn)
  mkdirSync(dir, { recursive: true })
  D.setDeckProjects(nn, linkTo(D.deckProjects(name))) // linked where the slides are
  const assets = join(deckDir(name), 'assets')
  if (existsSync(assets)) cpSync(assets, join(dir, 'assets'), { recursive: true })
  upgrade(dir)
  writeAtomic(indexOf(nn), out)
  return nn
}

// ------------------------------------------------------------------------------------------------ versions (P10.6.10)

const lastSnap = new Map<string, number>()
const histDir = (name: string): string => join(deckDir(name), '.history')
/** Before overwriting, keep the previous index.html as a version (at most one per 90 s of editing; last 100 kept). */
function snapshot(name: string, force = false): void {
  const p = indexOf(name)
  if (!existsSync(p)) return
  const now = Date.now()
  if (!force && now - (lastSnap.get(name) ?? 0) < 90_000) return
  lastSnap.set(name, now)
  const dir = histDir(name)
  mkdirSync(dir, { recursive: true })
  copyFileSync(p, join(dir, `${now}.html`))
  const all = readdirSync(dir).filter((f) => /^\d+\.html$/.test(f)).sort()
  for (const f of all.slice(0, Math.max(0, all.length - 100))) rmSync(join(dir, f), { force: true })
}

// ------------------------------------------------------------------------------------------------ library (examples, tutorials)

// Example talks and tutorials live on the stage-library branch of the mille-X repo (scripts/stage-library.cjs), not in
// the app. Loading one is a shallow, sparse git clone of just that talk (your git sign-in; the repo may be private),
// copied into the project's outputs and then thrown away.
const LIB_REPO = process.env.MILLEX_STAGE_LIBRARY ?? 'https://github.com/Ben-Eze/mille-x.git'
const LIB_BRANCH = 'stage-library'
export interface LibraryItem {
  id: string
  title: string
  subtitle: string
  kind: 'example' | 'tutorial'
  beats: number
  bytes: number
}
/** Remove a temporary clone; git's read-only pack files can make Windows refuse at first, and leftovers in the temp
 *  folder must never fail a load. */
function dropClone(dir: string): void {
  try {
    for (const f of readdirSync(join(dir, '.git', 'objects', 'pack'))) chmodSync(join(dir, '.git', 'objects', 'pack', f), 0o666)
  } catch {
    /* no packs */
  }
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
  } catch (e) {
    log('warn', 'P10.6', `couldn't remove ${dir}: ${String(e)}`)
  }
}
const gitRun = (args: string[], cwd: string): Promise<string> =>
  new Promise((ok, fail) =>
    execFile('git', args, { cwd, timeout: 180_000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, out, errOut) =>
      err ? fail(new Error((errOut || err.message).trim().split('\n').slice(-2).join(' '))) : ok(out)
    )
  )
async function libClone(folders: string[]): Promise<string> {
  const dir = mkdtempSync(join(app.getPath('temp'), 'mx-stage-lib-'))
  await gitRun(['clone', '--depth', '1', '--branch', LIB_BRANCH, '--filter=blob:none', '--sparse', LIB_REPO, dir], app.getPath('temp'))
  if (folders.length) await gitRun(['sparse-checkout', 'add', ...folders], dir)
  return dir
}
let libCache: { at: number; items: LibraryItem[] } | null = null
async function libraryIndex(fresh = false): Promise<LibraryItem[]> {
  if (!fresh && libCache && Date.now() - libCache.at < 10 * 60_000) return libCache.items
  const dir = await libClone([])
  try {
    const idx = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as { items: LibraryItem[] }
    libCache = { at: Date.now(), items: idx.items.map(({ id, title, subtitle, kind, beats, bytes }) => ({ id, title, subtitle, kind, beats, bytes })) }
    return libCache.items
  } finally {
    dropClone(dir)
  }
}
/** Copies the given talks (all of them when ids is empty) into stage\, linked to the projects given (else this one);
 *  returns their names there. */
async function libraryLoad(ids: string[], projects?: string[] | null): Promise<string[]> {
  const items = await libraryIndex()
  const want = (ids.length ? ids : items.map((i) => i.id)).filter((id) => items.some((i) => i.id === id))
  if (!want.length) throw new Error('Nothing to load')
  const dir = await libClone(want)
  try {
    const names: string[] = []
    for (const id of want) {
      const from = join(dir, id)
      if (!existsSync(join(from, 'index.html'))) continue
      const name = D.freeDeckName(id)
      cpSync(from, deckDir(name), { recursive: true })
      D.setDeckProjects(name, linkTo(projects))
      upgrade(deckDir(name))
      names.push(name)
    }
    log('info', 'P10.6', `loaded from the Stage library: ${names.join(', ')}`)
    return names
  } finally {
    dropClone(dir)
  }
}

// ------------------------------------------------------------------------------------------------ present (P10.6.8)

let show: { audience: BrowserWindow | null; presenter: BrowserWindow | null } = { audience: null, presenter: null }
async function present(name: string, o: { cut?: string; beat?: string; presenter?: boolean; read?: boolean }): Promise<void> {
  await ensureServer()
  upgrade(deckDir(name))
  const base = deckUrl(name)
  const q = (mode: string): string => `${base}?mode=${mode}${o.cut && o.cut !== 'Full' ? `&cut=${encodeURIComponent(o.cut)}` : ''}${o.beat ? `#${o.beat}` : ''}`
  if (o.read) {
    const w = new BrowserWindow({ width: 1400, height: 900, backgroundColor: '#0e1013', autoHideMenuBar: true, title: 'Read' })
    void w.loadURL(q('read'))
    return
  }
  for (const w of [show.audience, show.presenter]) if (w && !w.isDestroyed()) w.close()
  const primary = screen.getPrimaryDisplay()
  const ext = screen.getAllDisplays().find((d) => d.id !== primary.id)
  const opts = { backgroundColor: '#000000', autoHideMenuBar: true, webPreferences: { backgroundThrottling: false } }
  const audience = new BrowserWindow(ext ? { ...opts, x: ext.bounds.x, y: ext.bounds.y, width: ext.bounds.width, height: ext.bounds.height, fullscreen: true } : { ...opts, width: 1280, height: 720, title: 'Audience' })
  void audience.loadURL(q('present'))
  show = { audience, presenter: null }
  if (o.presenter) {
    const b = primary.workArea
    const presenter = new BrowserWindow({ ...opts, backgroundColor: '#0c0d10', x: b.x + 20, y: b.y + 20, width: Math.min(1400, b.width - 40), height: Math.min(880, b.height - 40), title: 'Presenter' })
    void presenter.loadURL(q('presenter'))
    presenter.on('closed', () => {
      if (show.audience && !show.audience.isDestroyed() && ext) show.audience.close()
    })
    show.presenter = presenter
  } else if (!ext) audience.maximize()
  log('info', 'P10.6', `presenting ${name}${ext ? ' on the second screen' : ''}`)
}

// ------------------------------------------------------------------------------------------------ thumbnails (timeline, outputs)

let thumbWin: BrowserWindow | null = null
let thumbQueue: Promise<unknown> = Promise.resolve()
function thumbs(name: string, beats: string[], width = 320, size: [number, number] = [960, 540]): Promise<Record<string, string>> {
  const job = thumbQueue.then(async () => {
    await ensureServer()
    if (!thumbWin || thumbWin.isDestroyed()) {
      thumbWin = new BrowserWindow({ show: false, width: 960, height: 540, paintWhenInitiallyHidden: true, webPreferences: { offscreen: true, backgroundThrottling: false } })
      thumbWin.webContents.setAudioMuted(true)
    }
    const w = thumbWin
    w.setContentSize(size[0], size[1])
    await w.loadURL(`${deckUrl(name)}?mode=thumb&t=${Date.now()}`)
    const ready = async (): Promise<void> => {
      for (let i = 0; i < 60; i++) {
        if (await w.webContents.executeJavaScript('!!window.mxReady').catch(() => false)) return
        await new Promise((r) => setTimeout(r, 100))
      }
    }
    await ready()
    await new Promise((r) => setTimeout(r, 400)) // canvases draw their first frame
    const out: Record<string, string> = {}
    for (const n of beats) {
      await w.webContents.executeJavaScript(`window.__mx && window.__mx.go(${JSON.stringify(n)}, { instant: true }); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`).catch(() => {})
      await new Promise((r) => setTimeout(r, 60))
      const img = await w.webContents.capturePage()
      out[n] = (width >= size[0] ? img : img.resize({ width })).toDataURL()
    }
    return out
  })
  thumbQueue = job.catch(() => {})
  return job
}

// ------------------------------------------------------------------------------------------------ handout (P10.6.8)

interface PathJson {
  title?: string
  subtitle?: string
  beats?: { n: string; say?: string; label?: string }[]
  cuts?: Record<string, string[] | '*'>
}
const readPath = (html: string): PathJson => {
  const m = /<script[^>]*id="mx-path"[^>]*>([\s\S]*?)<\/script>/.exec(html)
  try {
    return m ? (JSON.parse(m[1]) as PathJson) : {}
  } catch {
    return {}
  }
}
/** A PDF to hand out: the title, then every beat of the cut as a picture with its script beside it. */
async function handout(name: string, cut = 'Full'): Promise<string> {
  const html = readFileSync(indexOf(name), 'utf8')
  const p = readPath(html)
  const all = (p.beats ?? []).map((b) => ({ ...b, n: String(b.n) })).sort((a, b) => +a.n - +b.n)
  const c = p.cuts?.[cut]
  const order = !c || c === '*' || cut === 'Full' ? all : c.map(String).map((n) => all.find((b) => +b.n === +n)).filter((b): b is (typeof all)[number] => !!b)
  const pics = await thumbs(name, order.map((b) => b.n), 1600, [1600, 900])
  const e = (t: string): string => t.replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[x]!)
  const md = (t: string): string => e(t).split(/\n{2,}/).map((x) => `<p>${x.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>')}</p>`).join('')
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4 landscape;margin:12mm}body{font:11pt/1.5 Georgia,serif;color:#1d1d1f;margin:0}
h1{font:700 30pt/1.1 'Segoe UI',system-ui,sans-serif;margin:40mm 0 6mm}.sub{font:13pt 'Segoe UI',sans-serif;color:#666}
.b{display:grid;grid-template-columns:62% 1fr;gap:8mm;break-inside:avoid;margin:0 0 7mm;align-items:start}
.b img{width:100%;border-radius:2mm;box-shadow:0 0 0 .3mm #ccc}.n{font:700 9pt 'Segoe UI',sans-serif;color:#c2410c;letter-spacing:.08em}
.l{font:600 11pt 'Segoe UI',sans-serif;margin:1mm 0 2mm}p{margin:0 0 2.4mm}.f{font:9pt 'Segoe UI',sans-serif;color:#999;margin-top:30mm}
</style></head><body><h1>${e(p.title ?? basename(name, '.deck'))}</h1><div class="sub">${e(p.subtitle ?? '')}${cut !== 'Full' ? ` · ${e(cut)}` : ''}</div>
<div class="f">${order.length} beats · made with mille-X Stage</div><div style="break-after:page"></div>
${order.map((b) => `<div class="b"><img src="${pics[b.n] ?? ''}"><div><div class="n">${e(b.n)}</div>${b.label ? `<div class="l">${e(b.label)}</div>` : ''}${md(b.say ?? '')}</div></div>`).join('\n')}
</body></html>`
  const tmp = join(app.getPath('temp'), `mx-handout-${Date.now()}.html`)
  writeFileSync(tmp, page)
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  try {
    await w.loadFile(tmp)
    const pdf = await w.webContents.printToPDF({ landscape: true, pageSize: 'A4', printBackground: true })
    const out = join(outDir(), `${basename(name, '.deck')}${cut !== 'Full' ? ' (' + cut.replace(/[<>:"/\\|?*]/g, '') + ')' : ''} handout.pdf`)
    writeFileSync(out, pdf)
    return out
  } finally {
    w.destroy()
    rmSync(tmp, { force: true })
  }
}

// ------------------------------------------------------------------------------------------------ video (P10.6.8)

/** Plays the cut in a 1920×1080 window, paced by the last rehearsal (or the script's planned times), records it with
 *  the screen-capture API and saves a .webm next to the talk. The window must stay visible while it records. */
async function recordVideo(name: string, cut: string): Promise<string> {
  await ensureServer()
  upgrade(deckDir(name))
  const title = `mx-record-${Date.now()}`
  const w = new BrowserWindow({ width: 1920, height: 1080, useContentSize: true, show: true, backgroundColor: '#000000', autoHideMenuBar: true, title, webPreferences: { backgroundThrottling: false } })
  w.on('page-title-updated', (e) => e.preventDefault())
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
    const mine = sources.find((s) => s.name === title) ?? sources.find((s) => s.id.startsWith('window:') && s.name.includes('mx-record'))
    cb(mine ? { video: mine } : {})
  })
  const done = new Promise<string>((ok, fail) => {
    onRecordingDone((f) => ok(f))
    w.on('closed', () => setTimeout(() => fail(new Error('The recording window was closed')), 1500))
  })
  void w.loadURL(`${deckUrl(name)}?mode=present&record=1&nohud=1${cut && cut !== 'Full' ? `&cut=${encodeURIComponent(cut)}` : ''}`)
  try {
    const out = await done
    log('info', 'P10.6', `video recorded: ${basename(out)}`)
    return out
  } finally {
    onRecordingDone(null)
    session.defaultSession.setDisplayMediaRequestHandler(null)
    if (!w.isDestroyed()) w.close()
  }
}

// ------------------------------------------------------------------------------------------------ IPC

export function registerStage(): void {
  ipcMain.handle('stage:new', (_e, title: string, projects?: string[]) => {
    const n = newStage(title || 'Untitled talk', projects)
    broadcast()
    return n
  })
  ipcMain.handle('stage:kind', (_e, name: string) => (isStage(name) ? 'stage' : 'slides'))
  ipcMain.handle('stage:open', async (_e, name: string) => {
    await ensureServer()
    const dir = deckDir(name)
    upgrade(dir)
    return { url: deckUrl(name), dir, index: indexOf(name) }
  })
  ipcMain.handle('stage:read', (_e, name: string) => readFileSync(indexOf(name), 'utf8'))
  ipcMain.handle('stage:write', (_e, name: string, html: string, o?: { snapshot?: boolean }) => {
    if (!isStageHtml(html)) throw new Error('Not a Stage talk (missing <meta name="mx-format">)')
    snapshot(name, !!o?.snapshot)
    lastWritten.set(name, html)
    writeAtomic(indexOf(name), html)
  })
  ipcMain.handle('stage:versions', (_e, name: string) => {
    const dir = histDir(name)
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter((f) => /^\d+\.html$/.test(f))
      .map((f) => ({ ts: +f.slice(0, -5), size: statSync(join(dir, f)).size }))
      .sort((a, b) => b.ts - a.ts)
  })
  ipcMain.handle('stage:version', (_e, name: string, ts: number) => readFileSync(join(histDir(name), `${Math.floor(ts)}.html`), 'utf8'))
  ipcMain.handle('stage:present', (_e, name: string, o: { cut?: string; beat?: string; presenter?: boolean; read?: boolean }) => present(name, o ?? {}))
  ipcMain.handle('stage:thumbs', (_e, name: string, beats: string[], width?: number) => thumbs(name, beats, width))
  ipcMain.handle('stage:exportHtml', (_e, name: string) => {
    const html = selfContained(name).replace(/<script src="stage\.js"><\/script>/, () => `<script>\n${STAGE_JS.replace(/<\/script/gi, '<\\/script')}\n</script>`)
    const out = join(outDir(), `${basename(name, '.deck')}.html`)
    writeFileSync(out, html)
    shell.showItemInFolder(out)
    broadcast()
    return out
  })
  ipcMain.handle('stage:rehearsal', (_e, name: string) => {
    const f = join(deckDir(name), 'rehearsal.json')
    try {
      return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { runs: [] }
    } catch {
      return { runs: [] }
    }
  })
  ipcMain.handle('stage:handout', async (_e, name: string, cut?: string) => {
    const out = await handout(name, cut)
    shell.showItemInFolder(out)
    broadcast()
    return out
  })
  ipcMain.handle('stage:fromSlides', (_e, name: string) => {
    const n = fromSlides(name)
    broadcast()
    return n
  })
  ipcMain.handle('stage:video', async (_e, name: string, cut?: string) => {
    const out = await recordVideo(name, cut ?? 'Full')
    shell.showItemInFolder(out)
    broadcast()
    return out
  })
  ipcMain.handle('stage:library', (_e, fresh?: boolean) => libraryIndex(!!fresh))
  ipcMain.handle('stage:libraryLoad', async (_e, ids: string[], projects?: string[]) => {
    const names = await libraryLoad(ids ?? [], projects)
    broadcast()
    return names
  })
  ipcMain.handle('stage:endShow', () => {
    for (const w of [show.audience, show.presenter]) if (w && !w.isDestroyed()) w.close()
  })
}
