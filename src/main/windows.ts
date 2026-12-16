// ST.6 · Workspace windows: undock panes onto other monitors.
// Each extra window is the same renderer opened with ?workspace=<id>: its own focus area (layouts, dividers,
// drag-and-drop), no side columns / top bar / shelf. Panes move between windows by *claiming*: the window that wants
// a pane asks main; main asks the window that has it to hand it over (with its state); main delivers it. Main keeps
// where every pane is (each window reports its panes) and saves the extra windows (bounds, layout, pane states) so
// they reopen with the app. Closing an extra window yourself sends its panes back to the main window's side column.
import { BrowserWindow, app, ipcMain, screen, shell, type Rectangle } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './logger'

/** What a window says it holds: its pane ids; workspaces also send their layout and pane states (for restore). */
interface Report {
  panes: string[]
  layout?: unknown
  states?: Record<string, unknown>
}
interface Space {
  id: string
  n: number
  win: BrowserWindow
  report?: Report
  /** panes to claim once the window has loaded, or a saved workspace to restore */
  init: { claim: { id: string; mode: string }[]; restore?: { layout: unknown; states: Record<string, unknown> } }
}
interface Saved {
  n: number
  bounds: Rectangle
  maximized: boolean
  layout: unknown
  states: Record<string, unknown>
}

const MAIN = 'main'
const spaces = new Map<string, Space>()
/** pane id → window id ('main' or a workspace id) */
const where = new Map<string, string>()
let mainWin: BrowserWindow | null = null
let quitting = false
let open: (w: BrowserWindow, query: Record<string, string>) => void = () => undefined
let windowOptions: () => Electron.BrowserWindowConstructorOptions = () => ({})
let savePath = ''
let saveTimer: ReturnType<typeof setTimeout> | null = null

const winOf = (wid: string): BrowserWindow | null => (wid === MAIN ? mainWin : spaces.get(wid)?.win ?? null)
const sendTo = (wid: string, ch: string, v: unknown): void => {
  const w = winOf(wid)
  if (w && !w.isDestroyed()) w.webContents.send(ch, v)
}
const widOf = (sender: Electron.WebContents): string => {
  for (const s of spaces.values()) if (!s.win.isDestroyed() && s.win.webContents.id === sender.id) return s.id
  return MAIN
}

/** Tell the main window which panes live in other windows (it leaves them out of its columns, shows them as away). */
function announce(): void {
  const away: Record<string, number> = {}
  for (const [pane, wid] of where) if (wid !== MAIN && spaces.has(wid)) away[pane] = spaces.get(wid)!.n
  sendTo(MAIN, 'win:away', away)
}

function save(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    if (quitting && !spaces.size) return
    const list: Saved[] = [...spaces.values()]
      .filter((s) => !s.win.isDestroyed() && s.report?.panes.length)
      .map((s) => ({ n: s.n, bounds: s.win.getNormalBounds(), maximized: s.win.isMaximized(), layout: s.report!.layout, states: s.report!.states ?? {} }))
    try {
      writeFileSync(savePath + '.tmp', JSON.stringify(list, null, 2))
      renameSync(savePath + '.tmp', savePath)
    } catch (e) {
      log('warn', 'ST.6', `could not save windows: ${(e as Error).message}`)
    }
  }, 400)
}

/** Where a new window goes: at the drop point if there is one (clamped to that screen), else on another screen. */
function placeFor(at?: { x: number; y: number }): Rectangle {
  const w = 1280
  const h = 860
  if (at) {
    const d = screen.getDisplayNearestPoint(at).workArea
    return { x: Math.max(d.x, Math.min(at.x - 240, d.x + d.width - w)), y: Math.max(d.y, Math.min(at.y - 20, d.y + d.height - h)), width: Math.min(w, d.width), height: Math.min(h, d.height) }
  }
  const mainDisplay = mainWin ? screen.getDisplayMatching(mainWin.getBounds()) : screen.getPrimaryDisplay()
  const other = screen.getAllDisplays().find((d) => d.id !== mainDisplay.id) ?? mainDisplay
  const a = other.workArea
  const off = other.id === mainDisplay.id ? 60 * (spaces.size + 1) : 0
  return { x: a.x + Math.max(0, (a.width - w) / 2) + off, y: a.y + Math.max(0, (a.height - h) / 2) + off, width: Math.min(w, a.width), height: Math.min(h, a.height) }
}

function createSpace(init: Space['init'], bounds: Rectangle, n?: number, maximized = false): Space {
  const id = `ws-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const num = n ?? Math.max(1, ...[...spaces.values()].map((s) => s.n)) + 1
  const win = new BrowserWindow({ ...windowOptions(), ...bounds, title: `mille-X · window ${num}`, show: false })
  const space: Space = { id, n: num, win, init }
  spaces.set(id, space)
  win.once('ready-to-show', () => {
    if (maximized) win.maximize()
    win.show()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools()
  })
  win.on('move', save)
  win.on('resize', save)
  win.on('close', () => {
    if (quitting) return
    // Closed by you: its panes go back to the main window's side column, with their state.
    const r = space.report
    for (const pane of r?.panes ?? []) {
      where.set(pane, MAIN)
      sendTo(MAIN, 'win:receive', { id: pane, state: r?.states?.[pane], mode: 'column' })
    }
  })
  win.on('closed', () => {
    spaces.delete(id)
    for (const [pane, wid] of where) if (wid === id) where.delete(pane)
    announce()
    save()
  })
  open(win, { workspace: id })
  log('info', 'ST.6', `window ${num} opened`)
  return space
}

/** Called once from index.ts with the main window. */
export function registerWindows(main: BrowserWindow, loader: typeof open, options: typeof windowOptions): void {
  mainWin = main
  open = loader
  windowOptions = options
  savePath = join(app.getPath('userData'), 'windows.json')

  app.on('before-quit', () => {
    quitting = true
    save()
  })
  // Closing the main window closes the app; the extra windows are kept for next time.
  main.on('close', () => {
    quitting = true
    if (saveTimer) clearTimeout(saveTimer)
    const list: Saved[] = [...spaces.values()]
      .filter((s) => !s.win.isDestroyed() && s.report?.panes.length)
      .map((s) => ({ n: s.n, bounds: s.win.getNormalBounds(), maximized: s.win.isMaximized(), layout: s.report!.layout, states: s.report!.states ?? {} }))
    try {
      writeFileSync(savePath, JSON.stringify(list, null, 2))
    } catch {
      /* best effort */
    }
    for (const s of spaces.values()) if (!s.win.isDestroyed()) s.win.destroy()
  })

  // A workspace asks what it should hold when it has loaded.
  ipcMain.handle('win:init', (e) => {
    const s = spaces.get(widOf(e.sender))
    return s ? { id: s.id, n: s.n, claim: s.init.claim, restore: s.init.restore ?? null } : null
  })

  // Every window reports its panes (and workspaces their layout + states) whenever they change.
  ipcMain.on('win:report', (e, r: Report) => {
    const wid = widOf(e.sender)
    for (const [pane, w] of where) if (w === wid && !r.panes.includes(pane)) where.delete(pane)
    for (const pane of r.panes) where.set(pane, wid)
    const s = spaces.get(wid)
    if (s) {
      s.report = r
      if (r.panes.length) s.init.restore = undefined
      // An emptied workspace closes itself (not while it's still waiting for its first pane or restoring).
      // Wait a moment and check again: a pane may be on its way.
      if (!r.panes.length && !s.init.claim.length && !s.init.restore)
        setTimeout(() => !s.win.isDestroyed() && !s.report?.panes.length && !s.init.claim.length && s.win.close(), 1500)
      save()
    }
    announce()
  })

  // Open a new window and move a pane into it. `at`: where the pane was dropped outside mille-X.
  ipcMain.handle('win:new', (_e, pane: string, at?: { x: number; y: number }) => {
    const s = createSpace({ claim: [{ id: pane, mode: 'focus' }] }, placeFor(at))
    return s.n
  })

  // A window wants a pane: ask the window that has it to hand it over.
  ipcMain.on('win:claim', (e, c: { id: string; mode: string }) => {
    const to = widOf(e.sender)
    const from = where.get(c.id) ?? MAIN
    if (from === to) return sendTo(to, 'win:receive', { id: c.id, state: undefined, mode: c.mode, local: true })
    sendTo(from, 'win:give', { id: c.id, to, mode: c.mode })
  })
  // "Move to window N" from a pane's menu: the window that has it hands it to that window.
  ipcMain.on('win:moveTo', (_e, m: { id: string; to: string }) => {
    const from = where.get(m.id) ?? MAIN
    if (from !== m.to && winOf(m.to)) sendTo(from, 'win:give', { id: m.id, to: m.to, mode: 'focus' })
  })
  // The giving window sends the pane (with its state) on; deliver it.
  ipcMain.on('win:handover', (_e, h: { id: string; state: unknown; to: string; mode: string }) => {
    where.set(h.id, h.to)
    const sp = spaces.get(h.to)
    if (sp) sp.init.claim = sp.init.claim.filter((c) => c.id !== h.id)
    sendTo(h.to, 'win:receive', { id: h.id, state: h.state, mode: h.mode })
    winOf(h.to)?.focus()
    announce()
  })

  // State changes / focusing addressed to a pane that lives in another window.
  ipcMain.on('win:setPane', (_e, m: { id: string; patch: unknown }) => sendTo(where.get(m.id) ?? MAIN, 'win:setPane', m))
  ipcMain.on('win:focusPane', (_e, id: string) => {
    const wid = where.get(id) ?? MAIN
    const w = winOf(wid)
    if (w) {
      if (w.isMinimized()) w.restore()
      w.focus()
    }
    sendTo(wid, 'win:focusPane', id)
  })

  ipcMain.handle('win:list', () => [...spaces.values()].map((s) => ({ id: s.id, n: s.n })))
  ipcMain.on('win:close', (e) => winOf(widOf(e.sender))?.close())

  // After a drag ends: was the pane dropped outside every mille-X window? Then it should get a window of its own.
  ipcMain.handle('win:dragOut', () => {
    const p = screen.getCursorScreenPoint()
    const inside = [mainWin, ...[...spaces.values()].map((s) => s.win)].some((w) => {
      if (!w || w.isDestroyed() || w.isMinimized()) return false
      const b = w.getBounds()
      return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
    })
    return { outside: !inside, at: p }
  })
}

/** Reopen the windows that were open when the app last closed (after the main window has loaded). */
export function restoreWindows(): void {
  if (!existsSync(savePath)) return
  try {
    const list = JSON.parse(readFileSync(savePath, 'utf8')) as Saved[]
    for (const s of list) {
      const visible = screen.getAllDisplays().some((d) => s.bounds.x < d.bounds.x + d.bounds.width && s.bounds.x + s.bounds.width > d.bounds.x && s.bounds.y < d.bounds.y + d.bounds.height && s.bounds.y + s.bounds.height > d.bounds.y)
      createSpace({ claim: [], restore: { layout: s.layout, states: s.states } }, visible ? s.bounds : placeFor(), s.n, s.maximized)
    }
  } catch (e) {
    log('warn', 'ST.6', `could not reopen windows: ${(e as Error).message}`)
  }
}

/** The window a renderer belongs to (for web views attached to the right window). */
export function windowFor(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender)
}

/** For screenshots (npm run shots): an image of each extra window. */
export async function captureSpaces(): Promise<{ n: number; png: Buffer }[]> {
  const out: { n: number; png: Buffer }[] = []
  for (const sp of spaces.values()) {
    if (sp.win.isDestroyed()) continue
    try {
      const img = await Promise.race([sp.win.webContents.capturePage(), new Promise<never>((_r, rej) => setTimeout(() => rej(new Error('timeout')), 4000))])
      out.push({ n: sp.n, png: img.toPNG() })
    } catch {
      /* skip */
    }
  }
  return out
}
