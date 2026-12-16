// P10.9 · Present and Practice inside mille-X (not in the system browser).
// Two windows: the audience window (the deck itself, served by decks.ts with ?mode=audience, full screen on the second
// display when there is one) and the presenter view (a mille-X window, ?presenter=<deck>: this slide, the next, notes,
// timer, strip, ink, laser). The presenter view is in charge: it sends what to show (present:apply) and main hands it
// to the audience window's runtime (window.mxDeck.apply). Keys pressed on the audience window go to the presenter
// view; clicks there come back as console lines "mx:{…}" from the runtime.
// P10.9.1 · a jump link followed while presenting is a detour: the main mille-X window takes the audience's place
// (moved onto its display, or simply shown on one screen) at that place, with ◀ Back to presentation; back puts it
// where it was and the audience window returns at the same slide.
// P10.9.2 · Present (not Practice) saves what was shown when it ends: stage\<name>.deck\.presented\<date_time>\ with
// index.html, the live images frozen and the ink drawn (an svg per slide).
// P10.10 · the presenter view's feedback box is kept here as it changes; when the talk ends (Present or Practice) and
// something was written, it becomes a note in the deck's project: a section per slide (its thumbnail, drawn in a
// hidden window, and the ink as an SVG, in notes\images\feedback-…\), which opens beside the deck.
import { BrowserWindow, ipcMain, screen, shell, type Rectangle } from 'electron'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { quiet } from './quiet'
import { log } from './logger'
import * as D from './data'
import { broadcast } from './ipc-data'
import { deckDir, deckEvents, deckUrl, ensureServer, exportPdf, freezeLive, indexOf, liveFile, notCopied, writeAtomic } from './decks'
import { withInk, withRuntime } from '@shared/deckRuntime'
import { fedSlides, feedbackMd, feedbackTitle, hasFeedback, inkSvg, picFolder, type Feedback } from '@shared/feedback'

/** What the presenter view says the audience sees. */
export interface ShowState {
  i: number
  step: number
  veil?: 'black' | 'white' | null
  laser?: [number, number] | null
  ink?: string
}
interface Show {
  name: string
  practice: boolean
  audienceOnly: boolean
  audience: BrowserWindow
  presenter: BrowserWindow | null
  ext: boolean
  started: number
  /** the ink drawn on each slide (data-id → svg paths) */
  ink: Record<string, string>
  /** the furthest slide shown (1-based) */
  reached: number
  last: ShowState | null
  detour: { bounds: Rectangle; maximized: boolean; full: boolean; label: string } | null
  ended: boolean
  /** P10.10 · what's in the feedback box */
  feedback: Feedback | null
}

let show: Show | null = null
let mainWin: () => BrowserWindow | null = () => null

const alive = (w: BrowserWindow | null | undefined): w is BrowserWindow => !!w && !w.isDestroyed()
const toMain = (ch: string, v: unknown): void => {
  const m = mainWin()
  if (alive(m)) m.webContents.send(ch, v)
}
const toPresenter = (ch: string, v: unknown): void => {
  if (alive(show?.presenter)) show!.presenter!.webContents.send(ch, v)
}
/** What the main window shows about a running talk (the ◀ Back pill during a detour). */
const state = (): unknown =>
  show && !show.ended ? { name: show.name, practice: show.practice, slide: (show.last?.i ?? 0) + 1, detour: show.detour?.label ?? null } : null
const tell = (): void => {
  const s = state()
  toMain('present:state', s)
  toPresenter('present:state', s)
}

/** P10.9 pre-flight: live images whose file is gone (they show their last good copy, or nothing). */
export function preflight(name: string): { ref: string; file: string; good: boolean }[] {
  const html = readFileSync(indexOf(name), 'utf8')
  const out: { ref: string; file: string; good: boolean }[] = []
  for (const m of html.matchAll(/<img\b[^>]*\bdata-live="([^"]+)"[^>]*>/g)) {
    const f = liveFile(m[1])
    if (f && existsSync(f)) continue
    if (!out.some((o) => o.ref === m[1])) out.push({ ref: m[1], file: basename(m[1].split(':').slice(1).join(':')), good: /\bdata-good="/.test(m[0]) })
  }
  return out
}

function applyTo(w: BrowserWindow, st: ShowState): void {
  if (!alive(w)) return
  w.webContents.executeJavaScript(`window.mxDeck && window.mxDeck.apply(${JSON.stringify(st)})`).catch(() => undefined)
}

export async function present(name: string, o: { practice?: boolean; from?: number; audienceOnly?: boolean } = {}): Promise<void> {
  if (show) endShow()
  await ensureServer()
  const from = Math.max(1, o.from ?? 1)
  const primary = screen.getPrimaryDisplay()
  const ext = screen.getAllDisplays().find((d) => d.id !== primary.id) ?? null
  const base = { backgroundColor: '#000000', autoHideMenuBar: true, webPreferences: { backgroundThrottling: false, sandbox: true } }
  const title = basename(name, '.deck')
  const full = !quiet && (!!ext || !!o.audienceOnly)
  const at = ext ?? primary
  const audience = new BrowserWindow({
    ...base,
    title: `${title} · audience`,
    ...(full ? { x: at.bounds.x, y: at.bounds.y, width: at.bounds.width, height: at.bounds.height, fullscreen: true } : { width: 1280, height: 720 })
  })
  const s: Show = { name, practice: !!o.practice, audienceOnly: !!o.audienceOnly, audience, presenter: null, ext: !!ext, started: Date.now(), ink: {}, reached: from, last: null, detour: null, ended: false, feedback: null }
  show = s
  audience.setMenuBarVisibility(false)
  void audience.loadURL(`${deckUrl(name)}?mode=${o.audienceOnly ? 'present' : 'audience'}#${from}`)
  audience.webContents.on('did-finish-load', () => s.last && applyTo(audience, s.last))
  // the runtime's clicks (a link, or a click to advance) go to the presenter view
  audience.webContents.on('console-message', (e: unknown, ...rest: unknown[]) => {
    const msg = String((e as { message?: string }).message ?? rest[1] ?? '')
    if (!msg.startsWith('mx:') || show !== s) return
    try {
      toPresenter('present:audience', JSON.parse(msg.slice(3)))
    } catch {
      /* not ours */
    }
  })
  // a clicker or the keyboard on the audience window drives the presenter view
  audience.webContents.on('before-input-event', (e, input) => {
    if (show !== s || !s.presenter || input.type !== 'keyDown' || input.key === 'F12') return
    e.preventDefault()
    toPresenter('present:key', { key: input.key, shift: input.shift, ctrl: input.control || input.meta, alt: input.alt })
  })
  audience.on('closed', () => show === s && !s.detour && endShow())
  if (!o.audienceOnly) {
    const b = primary.workArea
    const presenter = new BrowserWindow({
      ...presenterOptions(),
      x: b.x + 20,
      y: b.y + 20,
      width: Math.min(1400, b.width - 40),
      height: Math.min(880, b.height - 40),
      title: `${title} · presenter`
    })
    s.presenter = presenter
    loadRenderer(presenter, { presenter: name, from: String(from), ...(o.practice ? { practice: '1' } : {}) })
    presenter.once('ready-to-show', () => {
      if (ext && !quiet) presenter.maximize()
      presenter.show()
    })
    presenter.on('closed', () => show === s && endShow())
  }
  tell()
  log('info', 'P10.9', `${o.practice ? 'practising' : 'presenting'} ${name}${ext ? ' on the second screen' : ''}`)
}

/** The talk ends (Esc, End, or a window closed): back from any detour, keep the presented copy, close the windows. */
export function endShow(): string | null {
  const s = show
  if (!s || s.ended) return null
  if (s.detour) back()
  s.ended = true
  show = null
  let copy: string | null = null
  if (!s.practice) {
    try {
      copy = savePresented(s)
    } catch (e) {
      log('warn', 'P10.9.2', `keeping the presented copy failed: ${(e as Error).message}`)
    }
  }
  for (const w of [s.audience, s.presenter]) if (alive(w)) w.destroy()
  if (hasFeedback(s.feedback)) {
    void writeFeedback(s, Date.now()).catch((e) => {
      log('warn', 'P10.10', `writing the feedback note failed: ${(e as Error).message}`)
      toMain('present:feedbackNote', { error: (e as Error).message })
    })
  }
  toMain('present:state', null)
  if (copy) toMain('present:saved', { name: s.name, stamp: copy })
  const m = mainWin()
  if (alive(m)) m.focus()
  return copy
}

/** The ink on a slide (data-id), as svg paths; empty: none. */
export function setInk(id: string, paths: string): void {
  if (!show) return
  if (paths) show.ink[id] = paths
  else delete show.ink[id]
}

// ------------------------------------------------------------------------------------------------ detours (P10.9.1)

function detour(label: string): void {
  const s = show
  const m = mainWin()
  if (!s || !alive(m)) return
  if (!s.detour) {
    s.detour = { bounds: m.getBounds(), maximized: m.isMaximized(), full: m.isFullScreen(), label }
    const d = screen.getDisplayMatching(s.audience.getBounds())
    s.audience.hide()
    if (s.ext) {
      if (m.isFullScreen()) m.setFullScreen(false)
      m.setBounds(d.workArea)
      m.maximize()
    }
    m.show()
    m.focus()
  } else s.detour.label = label
  tell()
}

function back(): void {
  const s = show
  const m = mainWin()
  if (!s?.detour) return
  const was = s.detour
  s.detour = null
  if (alive(m) && s.ext) {
    if (m.isMaximized()) m.unmaximize()
    m.setBounds(was.bounds)
    if (was.maximized) m.maximize()
    if (was.full) m.setFullScreen(true)
  }
  if (alive(s.audience)) {
    s.audience.show()
    if (s.ext && !quiet) s.audience.setFullScreen(true)
  }
  if (alive(s.presenter)) s.presenter.focus()
  else if (alive(s.audience)) s.audience.focus()
  tell()
}

// ------------------------------------------------------------------------------------------------ presented copies (P10.9.2)

const pad = (n: number): string => String(n).padStart(2, '0')
const stampOf = (t: number): string => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`
}
const presentedDir = (name: string): string => join(deckDir(name), '.presented')

function savePresented(s: Show): string {
  const root = presentedDir(s.name)
  let stamp = stampOf(s.started)
  for (let i = 2; existsSync(join(root, stamp)); i++) stamp = `${stampOf(s.started)}-${i}`
  const out = join(root, stamp)
  mkdirSync(out, { recursive: true })
  const dir = deckDir(s.name)
  if (existsSync(join(dir, 'assets'))) cpSync(join(dir, 'assets'), join(out, 'assets'), { recursive: true, filter: notCopied })
  const html = withInk(withRuntime(freezeLive(readFileSync(indexOf(s.name), 'utf8'), out)), s.ink)
  writeAtomic(join(out, 'index.html'), html)
  const ended = Date.now()
  writeAtomic(join(out, 'presented.json'), JSON.stringify({ at: new Date(s.started).toISOString(), ended: new Date(ended).toISOString(), minutes: Math.round((ended - s.started) / 6000) / 10, reached: s.reached, slides: (html.match(/<section\b[^>]*class="slide/g) ?? []).length }, null, 1))
  log('info', 'P10.9.2', `kept what was presented: ${s.name}\\.presented\\${stamp}`)
  return stamp
}

export interface Presented {
  stamp: string
  at: string
  minutes: number
  reached: number
  slides: number
}
export function presentedList(name: string): Presented[] {
  const root = presentedDir(name)
  if (!existsSync(root)) return []
  const out: Presented[] = []
  for (const stamp of readdirSync(root)) {
    try {
      const m = JSON.parse(readFileSync(join(root, stamp, 'presented.json'), 'utf8')) as Omit<Presented, 'stamp'>
      out.push({ stamp, ...m })
    } catch {
      if (existsSync(join(root, stamp, 'index.html'))) out.push({ stamp, at: '', minutes: 0, reached: 0, slides: 0 })
    }
  }
  return out.sort((a, b) => b.stamp.localeCompare(a.stamp))
}
const safeStamp = (stamp: string): string => basename(stamp).replace(/[^\w-]/g, '')

// ------------------------------------------------------------------------------------------------ feedback (P10.10)

/** The slides (1-based) drawn as they look with everything shown, in a hidden window: PNGs 640 px wide. */
async function thumbnails(name: string, ns: number[]): Promise<Map<number, Buffer>> {
  const out = new Map<number, Buffer>()
  if (!ns.length) return out
  await ensureServer()
  const w = new BrowserWindow({ show: false, width: 1280, height: 720, useContentSize: true, backgroundColor: '#ffffff', webPreferences: { offscreen: true, sandbox: true, backgroundThrottling: false } })
  try {
    await w.loadURL(`${deckUrl(name)}?mode=audience#1`)
    await w.webContents.executeJavaScript('document.fonts ? document.fonts.ready.then(() => 1) : 1')
    for (const n of ns) {
      await w.webContents.executeJavaScript(`window.mxDeck && window.mxDeck.apply({ i: ${n - 1}, step: 999, veil: null, laser: null, ink: '' }), 1`)
      await new Promise((r) => setTimeout(r, 300))
      const img = await w.webContents.capturePage()
      if (!img.isEmpty()) out.set(n, img.resize({ width: 640, quality: 'good' }).toPNG())
    }
  } catch (e) {
    log('warn', 'P10.10', `slide thumbnails for the feedback note: ${(e as Error).message}`)
  } finally {
    w.destroy()
  }
  return out
}

const shortWhen = (t: number): string => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** The feedback box as a note in the deck's project (the open one, when the deck is in it): its name. */
export async function writeFeedback(s: Pick<Show, 'name' | 'practice' | 'started' | 'reached' | 'feedback'>, ended: number): Promise<{ note: string; project: string; title: string }> {
  const f = s.feedback!
  const at = new Date(s.started)
  const deck = basename(s.name, '.deck')
  const projects = D.deckProjects(s.name)
  const open = D.currentProject().slug
  const project = !projects.length || projects.includes(open) ? open : projects[0]
  const folder = picFolder(deck, at)
  const dir = join(D.notesDir(project), 'images', folder)
  const ns = fedSlides(f)
  const thumbs = await thumbnails(s.name, ns)
  mkdirSync(dir, { recursive: true })
  const pics = new Map<number, { thumb?: string; ink?: string }>()
  for (const n of ns) {
    const p: { thumb?: string; ink?: string } = {}
    const png = thumbs.get(n)
    if (png) {
      writeAtomic(join(dir, `slide-${n}.png`), png)
      p.thumb = `images/${folder}/slide-${n}.png`
    }
    const ink = inkSvg(f.strokes.filter((x) => x.slide === n))
    if (ink) {
      writeAtomic(join(dir, `ink-${n}.svg`), ink.svg)
      p.ink = `images/${folder}/ink-${n}.svg`
    }
    pics.set(n, p)
  }
  const minutes = Math.max(1, Math.round((ended - s.started) / 60000))
  const about = `${s.practice ? 'Practice run' : 'Presented'} ${shortWhen(s.started)} · ${minutes} min · reached slide ${s.reached}`
  const title = feedbackTitle(deck, at, s.practice)
  const note = D.createNote(project, title, feedbackMd(f, about, (n) => pics.get(n) ?? {}))
  D.addDeckFeedback(s.name, { note, project, title, at: at.toISOString(), practice: s.practice })
  broadcast()
  toMain('present:feedbackNote', { deck: s.name, note, project, title })
  log('info', 'P10.10', `feedback from the talk: ${project}\\notes\\${note}`)
  return { note, project, title }
}

// ------------------------------------------------------------------------------------------------ windows

let loadRenderer: (w: BrowserWindow, q: Record<string, string>) => void = () => undefined
let presenterOptions: () => Electron.BrowserWindowConstructorOptions = () => ({})

export function registerPresent(main: () => BrowserWindow | null, load: (w: BrowserWindow, q: Record<string, string>) => void, options: () => Electron.BrowserWindowConstructorOptions): void {
  mainWin = main
  loadRenderer = load
  // a change saved during the talk: both windows show it (the audience page reloads where it was)
  let t: ReturnType<typeof setTimeout> | null = null
  deckEvents.on('saved', (name: string) => {
    if (show?.name !== name) return
    if (t) clearTimeout(t)
    t = setTimeout(() => {
      if (!show || show.name !== name) return
      if (alive(show.audience) && !show.audienceOnly) show.audience.webContents.reload()
      toPresenter('present:changed', name)
    }, 600)
  })
  presenterOptions = () => ({ ...options(), show: false, backgroundColor: '#0c0d10', minWidth: 900, minHeight: 560 })
  ipcMain.handle('deck:present', (_e, name: string, o?: number | { practice?: boolean; from?: number; audienceOnly?: boolean }) => present(name, typeof o === 'number' ? { from: o } : o ?? {}))
  ipcMain.handle('present:info', (e) => {
    const s = show
    if (!s || s.presenter?.webContents.id !== e.sender.id) return null
    return { name: s.name, practice: s.practice, ext: s.ext, started: s.started, missing: preflight(s.name) }
  })
  ipcMain.handle('present:apply', (_e, st: ShowState) => {
    const s = show
    if (!s) return
    s.last = st
    s.reached = Math.max(s.reached, st.i + 1)
    applyTo(s.audience, st)
    toMain('present:state', state())
  })
  ipcMain.handle('present:ink', (_e, id: string, paths: string) => setInk(id, paths))
  ipcMain.handle('present:feedback', (_e, f: Feedback) => void (show && (show.feedback = f)))
  ipcMain.handle('deck:feedback', (_e, name: string) => D.deckFeedback(name))
  ipcMain.handle('present:end', () => endShow())
  ipcMain.handle('present:state', () => state())
  ipcMain.handle('present:detour', (_e, href: string, label: string) => {
    if (!show) return false
    detour(label || href)
    toMain('present:go', href)
    return true
  })
  ipcMain.handle('present:back', () => back())
  ipcMain.handle('present:focusPresenter', () => alive(show?.presenter) && show!.presenter!.focus())
  // P10.9.2 · the presented copies: list, view, PDF, a new deck from one
  ipcMain.handle('deck:presented', (_e, name: string) => presentedList(name))
  ipcMain.handle('deck:presentedView', async (_e, name: string, stamp: string) => {
    await ensureServer()
    const w = new BrowserWindow({ width: 1400, height: 820, backgroundColor: '#111111', autoHideMenuBar: true, title: `${basename(name, '.deck')} · presented ${safeStamp(stamp)}`, webPreferences: { sandbox: true } })
    void w.loadURL(`${deckUrl(name)}.presented/${safeStamp(stamp)}/index.html`)
  })
  ipcMain.handle('deck:presentedPdf', async (_e, name: string, stamp: string) => {
    const out = await exportPdf(name, join(presentedDir(name), safeStamp(stamp)), `${basename(name, '.deck')} (presented ${safeStamp(stamp)})`)
    shell.showItemInFolder(out)
    broadcast()
    return out
  })
  ipcMain.handle('deck:presentedNew', (_e, name: string, stamp: string) => {
    const from = join(presentedDir(name), safeStamp(stamp))
    const to = D.freeDeckName(`${basename(name, '.deck').replace(/-\d+$/, '')}.deck`)
    cpSync(from, deckDir(to), { recursive: true })
    rmSync(join(deckDir(to), 'presented.json'), { force: true })
    for (const f of ['DECK.md']) if (existsSync(join(deckDir(name), f))) cpSync(join(deckDir(name), f), join(deckDir(to), f))
    // the ink stays on the copy that was presented, not on the new deck
    const title = basename(to, '.deck').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
    writeAtomic(indexOf(to), readFileSync(indexOf(to), 'utf8').replace(/<svg class="mx-ink"[\s\S]*?<\/svg>\n?/g, '').replace(/<title>[\s\S]*?<\/title>/, () => `<title>${title}</title>`))
    D.setDeckProjects(to, D.deckProjects(name))
    broadcast()
    return to
  })
}
