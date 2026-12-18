import './quiet' // first: --hidden (tests) must patch windows, shell and clipboard before anything uses them
import { rememberDevRepo } from './claudeGuard'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir, release, tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowserWindow, Menu, app, dialog, globalShortcut, ipcMain, net, protocol, screen, session, shell } from 'electron'
import { pathToFileURL } from 'node:url'
import { isAllowedFile, migrateDecks, onLinkedChange, resetCache } from './data'
import { IPC, type EnvInfo, type LogEvent } from '@shared/api'
import { checkRoots, createRootFolders, ensureDefaultRoots, initConfig, readConfig, rootsHealth, suggestRoots, tilde, writeConfig } from './config'
import { initLogFile, log, onLog, recentLogs, write } from './logger'
import { broadcast, registerDataIpc } from './ipc-data'
import { registerTrash } from './trash'
import { watchResearchRoot } from './watch'
import { registerComputers } from './computers'
import { registerMathOcr } from './mathocr'
import { captureVisibleViews, registerViews } from './views'
import { registerLinks } from './links'
import { captureSpaces, registerWindows, restoreWindows } from './windows'
import { registerDecks } from './decks'
import { registerPresent } from './present'
import { registerTray } from './deckTray'
import { registerStage } from './stage'
import { registerTerminals } from './terminals'
import { registerVSCodeWeb } from './vscode-web'
import { registerOutputs, setNotePrinter } from './outputs'
import { serverInfo, startServer } from './server'
import { registerMerge } from './merge'
import { registerSearch } from './search'
import { registerBoard } from './board'
import { registerReminders } from './reminders'
import { registerCalendar } from './calendar'
import { registerMessages } from './messages'
import { registerTrack } from './track'

/** Window/taskbar icon: build/icon.ico from source, resources/icon.ico when packaged (the .exe itself isn't stamped,
 *  since signAndEditExecutable is off). Regenerate with `npm run icons`. */
const appIcon = (): string => (app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(app.getAppPath(), 'build', 'icon.ico'))

const isDev = !app.isPackaged

// millex-file://local/<encoded absolute path>: lets PDF.js and the UI read local files, limited to the research
// and code roots (and files an item points to). Must be registered before the app is ready.
protocol.registerSchemesAsPrivileged([{ scheme: 'millex-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }])
const shotsArg = process.argv.find((a) => a.startsWith('--shots'))
let win: BrowserWindow | null = null

// Dev and stable builds keep separate user-data folders (D23 / DV.5) but share the research root.
// --sandbox / --selftest use a throwaway research root in the temp folder, never the real one.
const selftest = process.argv.includes('--selftest')
const sandbox = selftest || process.argv.includes('--sandbox')
// npm run try -- <branch>: a branch being tried on purpose keeps its own settings, separate from main.
const trying = process.argv.includes('--try')
const tryBranch = process.argv.find((a) => a.startsWith('--try-branch='))?.split('=')[1]
if (sandbox) app.setPath('userData', join(tmpdir(), trying ? 'millex-try-sandbox' : 'millex-sandbox'))
else if (trying) app.setPath('userData', join(app.getPath('appData'), 'mille-x-try'))
else if (isDev) app.setPath('userData', join(app.getPath('appData'), 'mille-x-dev'))

function rendererUrl(page: 'index' | 'companion'): { url?: string; file?: string } {
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (isDev && dev) return { url: `${dev}/${page}.html` }
  return { file: join(__dirname, `../renderer/${page}.html`) }
}

function load(w: BrowserWindow, page: 'index' | 'companion', query?: Record<string, string>): void {
  const r = rendererUrl(page)
  if (r.url) w.loadURL(r.url + (query ? '?' + new URLSearchParams(query) : ''))
  else w.loadFile(r.file!, { query })
}

/** Options every mille-X window shares (main window and ST.6 workspace windows). */
function windowOptions(): Electron.BrowserWindowConstructorOptions {
  return {
    minWidth: 640,
    minHeight: 420,
    backgroundColor: '#0E1013',
    icon: appIcon(),
    // Integrated title bar: the top bar (T) is the drag region; window buttons sit at its right edge.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0B0D10', symbolColor: '#9AA3AE', height: 40 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true
    }
  }
}

function createWindow(): void {
  const work = screen.getPrimaryDisplay().workAreaSize
  win = new BrowserWindow({
    ...windowOptions(),
    width: Math.min(1920, work.width),
    height: Math.min(1080, work.height),
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: tryBranch ? `mille-X · trying ${tryBranch}` : 'mille-X'
  })
  win.once('ready-to-show', () => {
    if (shotsArg) return win!.show()
    win!.maximize()
    win!.show()
  })
  win.on('enter-full-screen', () => win?.webContents.send(IPC.command, 'window.enteredFullScreen'))
  win.on('leave-full-screen', () => win?.webContents.send(IPC.command, 'window.leftFullScreen'))
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // DevTools stay reachable (F12) even though the default menu is removed.
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win?.webContents.toggleDevTools()
  })
  win.webContents.on('render-process-gone', (_e, d) => log('error', 'main', `renderer gone: ${d.reason}`))
  const only = process.argv.find((x) => x.startsWith('--only='))?.split('=')[1]
  registerViews(win)
  // ST.6: extra windows on other monitors; they reopen once the main window has loaded.
  registerWindows(win, (w, q) => load(w, 'index', q), windowOptions)
  if ((!shotsArg || process.argv.includes('--restore-windows')) && !selftest) win.webContents.once('did-finish-load', () => setTimeout(restoreWindows, 300))
  load(win, 'index', shotsArg ? { shots: '1', ...(only ? { only } : {}) } : undefined)
}

declare const __COMMIT__: string

function commit(): string {
  if (app.isPackaged) return __COMMIT__
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: app.getAppPath(), encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.getConfig, () => readConfig())
  ipcMain.handle(IPC.suggestRoots, () => suggestRoots())
  ipcMain.handle(IPC.checkRoots, (_e, r: string, c: string) => checkRoots(r, c))
  ipcMain.handle(IPC.saveRoots, (_e, research: string, code: string) => {
    const check = checkRoots(research, code)
    if (!check.ok) throw new Error(check.errors.join(' '))
    createRootFolders(research, code)
    log('info', 'PR', `roots saved: research=${tilde(research)} code=${tilde(code)}`)
    const saved = writeConfig({ ...readConfig(), roots: { researchRoot: research, codeRoot: code, configuredAt: new Date().toISOString() }, skippedRoots: false, autoRoots: false })
    // T.6: changing one folder from Settings › Research › Directories shows the new research folder at once
    resetCache()
    moveDecks()
    watchResearchRoot(broadcast)
    broadcast()
    return saved
  })
  ipcMain.handle(IPC.skipRoots, () => writeConfig({ ...readConfig(), skippedRoots: true }))
  // PR: is the research folder one OneDrive syncs? (A Mac used to default to ~/Documents: nothing synced.)
  ipcMain.handle('roots:health', () => rootsHealth())
  // Switch to the mille-x folder OneDrive syncs (the one the other computers use); the old folder is left as it is.
  ipcMain.handle('roots:useSynced', () => {
    const h = rootsHealth()
    const code = readConfig().roots?.codeRoot
    if (!h.better || !code) throw new Error('No synced research folder found')
    log('info', 'PR', `research folder switched to the synced one: ${tilde(h.better)} (was ${h.root ? tilde(h.root) : 'none'})`)
    writeConfig({ ...readConfig(), roots: { researchRoot: h.better, codeRoot: code, configuredAt: new Date().toISOString() }, autoRoots: false })
    resetCache()
    moveDecks()
    watchResearchRoot(broadcast)
    broadcast()
    return rootsHealth()
  })
  ipcMain.handle(IPC.pickFolder, async (_e, defaultPath?: string) => {
    const r = await dialog.showOpenDialog(win!, { defaultPath, properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })
  const env: EnvInfo = {
    build: isDev ? 'Dev' : 'Stable',
    version: app.getVersion(),
    commit: commit(),
    os: `${process.platform === 'win32' ? 'Windows' : process.platform} ${release()}`,
    electron: process.versions.electron,
    repoPath: isDev ? app.getAppPath() : null,
    home: homedir()
  }
  ipcMain.handle(IPC.env, () => env)
  ipcMain.on(IPC.log, (_e, ev: LogEvent) => write(ev, true))
  ipcMain.handle(IPC.mainLogs, () => recentLogs())
  ipcMain.on(IPC.fullScreen, (_e, on: boolean) => win?.setFullScreen(on))
  // LK.2 · the window buttons (title-bar overlay) take the top bar's colour: the project tint, light or dark
  ipcMain.on('win:titleBar', (e, o: { color: string; symbol: string }) => {
    try {
      const w = BrowserWindow.fromWebContents(e.sender)
      if (w && /^#[0-9a-f]{6}$/i.test(o.color) && /^#[0-9a-f]{6}$/i.test(o.symbol)) {
        w.setTitleBarOverlay({ color: o.color, symbolColor: o.symbol })
        w.setBackgroundColor(o.color)
      }
    } catch {
      /* no overlay on this platform */
    }
  })
  ipcMain.handle(IPC.screenshot, async () => (await win!.webContents.capturePage()).toDataURL())
  ipcMain.handle(IPC.writeReport, (_e, slug: string, md: string, png?: string) => {
    // DV.2: reports go into the mille-X repo so Claude Code can read them. Stable builds fall back to user data.
    const dir = join(env.repoPath ?? app.getPath('userData'), '.millex', 'dev', 'reports')
    mkdirSync(dir, { recursive: true })
    const base = `${new Date().toISOString().slice(0, 10)}-${slug}`
    let screenshotPath: string | undefined
    if (png) {
      screenshotPath = join(dir, base + '.png')
      writeFileSync(screenshotPath, Buffer.from(png.split(',')[1], 'base64'))
      md = md.replace('{{SCREENSHOT}}', `${base}.png`)
    }
    const path = join(dir, base + '.md')
    writeFileSync(path, md)
    log('info', 'DV', `report written: ${tilde(path)}`)
    return { path, screenshotPath }
  })
  ipcMain.on(IPC.companionPreview, () => {
    const w = new BrowserWindow({ width: 1700, height: 1000, backgroundColor: '#0E1013', icon: appIcon(), title: 'mille-X companions (preview)', autoHideMenuBar: true })
    // Load it from the companion server so it talks to the real sync API, exactly as a phone would.
    const info = serverInfo()
    if (info) w.loadURL(`${info.localPairUrl}&frame=both`)
    else load(w, 'companion', { frame: 'both' })
  })
  ipcMain.on(IPC.showInFolder, (_e, p: string) => shell.showItemInFolder(p))
  ipcMain.on(IPC.shotScenes, (_e, ids: string[]) => runShots(ids))
}

/** npm run shots [-- --shots=1280x800]: renders every scene and saves shots/<size>/<scene>.png for visual review. */
async function runShots(ids: string[]): Promise<void> {
  if (!shotsArg || !win) return
  const [w, h] = (shotsArg.split('=')[1] ?? '1280x800').split('x').map(Number)
  win.setContentSize(w, h)
  const dir = join(app.isPackaged ? process.cwd() : app.getAppPath(), 'shots', `${w}x${h}`)
  mkdirSync(dir, { recursive: true })
  for (const id of ids) {
    const ready = new Promise<void>((res) => ipcMain.once(IPC.shotReady, () => res()))
    win.webContents.send(IPC.shot, id)
    await ready
    await new Promise((r) => setTimeout(r, Number(process.argv.find((x) => x.startsWith('--shot-delay='))?.split('=')[1] ?? 250)))
    writeFileSync(join(dir, `${id}.png`), (await win.webContents.capturePage()).toPNG())
    for (const v of await captureVisibleViews()) writeFileSync(join(dir, `${id}.view-${v.id}.png`), v.png)
    for (const w of await captureSpaces()) writeFileSync(join(dir, `${id}.window-${w.n}.png`), w.png)
  }
  console.log(`shots: ${ids.length} scenes → ${dir}`)
  app.quit()
}

// Stable runs once; a second launch focuses the existing window.
if (app.isPackaged && !app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => {
  if (win?.isMinimized()) win.restore()
  win?.focus()
})

/** P10.7: presentations from the research folder just chosen move into its stage\ (see data.ts migrateDecks). */
function moveDecks(): void {
  try {
    migrateDecks()
  } catch (e) {
    log('warn', 'P10.7', `moving presentations into stage failed: ${(e as Error).message}`)
  }
}

app.whenReady().then(() => {
  initConfig(app.getPath('userData'))
  rememberDevRepo()
  initLogFile(join(app.getPath('userData'), 'logs'))
  onLog((e) => win?.webContents.send(IPC.mainLog, e))
  log('info', 'main', `mille-X ${isDev ? 'Dev' : 'Stable'} starting (Electron ${process.versions.electron})`)
  Menu.setApplicationMenu(null)
  // mille-X's own links (ticket:, cite:, note:, event:) are never handed to Windows (which would ask for an app to open
  // them): a page of mille-X's that follows one by accident goes nowhere; web and mail links open as before
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, details) => {
    if (perm !== 'openExternal') return cb(true)
    const url = (details as { externalURL?: string }).externalURL ?? ''
    cb(/^(https?|mailto|vscode|obsidian|zotero):/i.test(url))
  })
  protocol.handle('millex-file', (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname.replace(/^\//, ''))
    if (!isAllowedFile(p)) return new Response('Not allowed', { status: 403 })
    return net.fetch(pathToFileURL(p).toString())
  })
  if (sandbox) {
    const base = app.getPath('userData')
    if (!readConfig().roots) {
      writeConfig({ version: 1, roots: { researchRoot: join(base, 'research'), codeRoot: join(base, 'code'), configuredAt: new Date().toISOString() } })
      createRootFolders(join(base, 'research'), join(base, 'code'))
    }
  }
  if (selftest) {
    registerDataIpc()
    registerOutputs()
    registerSearch()
    registerBoard()
    return runSelftest()
  }
  onLinkedChange(broadcast) // P5.16: a file linked into Notes changed on disk
  const cfg = ensureDefaultRoots()
  if (cfg.roots) log('info', 'PR', `roots: research=${tilde(cfg.roots.researchRoot)} code=${tilde(cfg.roots.codeRoot)}`)
  registerIpc()
  registerDataIpc()
  registerLinks()
  registerComputers()
  registerTerminals()
  registerVSCodeWeb()
  registerOutputs()
  registerDecks()
  registerPresent(() => win, (w, q) => load(w, 'index', q), windowOptions) // P10.9
  setNotePrinter((w, q) => load(w, 'index', q), windowOptions) // P5.5: a note's PDF
  registerTray()
  registerStage()
  registerMerge()
  registerSearch()
  registerBoard()
  registerCalendar()
  registerTrash()
  registerReminders(() => win)
  registerMessages(() => win)
  registerTrack()
  registerMathOcr()
  // Screenshots of the sandbox keep the API for tests, but on this computer only (no phones joining in).
  startServer(!shotsArg || sandbox, shotsArg ? '127.0.0.1' : '0.0.0.0')
  createWindow()
  // O2: quick capture works from any app.
  if (sandbox) return // the sandbox never grabs global shortcuts from the app you're using
  const ok = globalShortcut.register('CommandOrControl+Shift+Space', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send(IPC.command, 'capture.quick')
  })
  if (!ok) log('warn', 'main', 'Ctrl+Shift+Space is taken by another app; quick capture works inside mille-X only')
  // O9: New ticket from any app (the text you copied there is quoted); inside mille-X it quotes the selection, if any.
  const okTicket = globalShortcut.register('CommandOrControl+Alt+N', () => {
    if (!win) return
    // in mille-X: the selection (if any) is quoted; from another app: what was copied there
    const inApp = win.isFocused()
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send(IPC.command, inApp ? 'board.new' : 'board.newFromApp')
  })
  if (!okTicket) log('warn', 'main', 'Ctrl+Alt+N is taken by another app; New ticket works inside mille-X only')
})

/** npx electron . --selftest : ingest real sources into a temporary research root and print what happened. */
async function runSelftest(): Promise<void> {
  const { save } = await import('./ingest')
  {
    const D0 = await import('./data')
    if (D0.listProjects().some((p) => p.slug === 'my-research')) D0.setCurrentProject('my-research')
  }
  const { projectData } = await import('./data')
  const inputs = ['https://arxiv.org/abs/2212.12794', 'arXiv:2308.15560', '10.1038/s41586-025-08897-0', 'https://www.youtube.com/watch?v=PD1v5PCJs_o', 'https://github.com/google-deepmind/graphcast', 'https://deepmind.google/discover/blog/graphcast-ai-model-for-faster-and-more-accurate-global-weather-forecasting/']
  let prev: string | undefined
  for (const i of inputs) {
    try {
      const it = await save(i, { openedFrom: prev, how: 'link', why: { url: i } })
      prev = it.id
      console.log(`OK  ${it.type.padEnd(6)} ${it.key} | ${it.title.slice(0, 60)} | ${it.authors.slice(0, 2).join(', ')} | ${it.year} | file=${it.file ?? '-'}`)
    } catch (e) {
      console.log(`ERR ${i}: ${(e as Error).message}`)
    }
  }
  const d = projectData()
  console.log(`project=${d.project.slug} members=${d.items.length} trails=${d.trails.length}`)
  const D2 = await import('./data')
  const k = d.items.find((i) => i.key?.startsWith('lam'))?.key ?? ''
  const note = D2.createNote(d.project.slug, 'Toy test: L96, half sensors', `Question: can a learned model infer unobserved variables? @${k}

$$ \frac{dx_i}{dt} = (x_{i+1} - x_{i-2}) x_{i-1} - x_i + F $$

- [x] run it
- [ ] thin ERA5
`)
  const ipc = (await import('electron')).ipcMain as unknown as { _invokeHandlers?: Map<string, (e: unknown, ...a: unknown[]) => unknown> }
  const call = (ch: string, ...a: unknown[]): unknown => ipc._invokeHandlers?.get(ch)?.({}, ...a)
  console.log('note page:', await call('outputs:fromNote', note))
  const deck = (await call('outputs:deck', 'Selftest thread', d.items.slice(0, 3).map((i) => i.id))) as string
  console.log('deck:', deck)
  console.log('deck pdf:', await call('outputs:pdf', deck))
  console.log('outputs:', D2.listOutputs(d.project.slug).map((o) => o.name).join(', '))
  // P10.9 · a deck: present it (with ink), end → a presented copy; practice keeps nothing
  {
    const fs = await import('node:fs')
    const pth = await import('node:path')
    const K = await import('./decks')
    const P = await import('./present')
    const name = K.sampleDeck()
    const sid = /<section class="slide" data-id="([^"]+)"/.exec(fs.readFileSync(K.indexOf(name), 'utf8'))?.[1] ?? ''
    await P.present(name, { from: 2 })
    await new Promise((r) => setTimeout(r, 1500))
    P.setInk(sid, '<path d="M10 10 L200 200" stroke="red"/>')
    const stamp = P.endShow()
    const copy = stamp ? fs.readFileSync(pth.join(K.deckDir(name), '.presented', stamp, 'index.html'), 'utf8') : ''
    await P.present(name, { practice: true })
    await new Promise((r) => setTimeout(r, 800))
    const none = P.endShow()
    console.log(`deck: ${name} presented copy ${stamp} with ink ${copy.includes('mx-ink')} and builds ${copy.includes('data-build="1"')} · practice kept nothing ${none === null && P.presentedList(name).length === 1} · preflight ${P.preflight(name).length} missing`)
    // P10.10 · the feedback box → a note with the slide's thumbnail and the ink
    const fb = await P.writeFeedback(
      { name, practice: false, started: Date.now() - 600000, reached: 2, feedback: { titles: ['One', 'Two'], dividers: [{ slide: 2, y: 4 }], texts: [{ id: 't', slide: 2, x: 10, y: 30, text: 'TODO: bigger axis labels' }], strokes: [{ id: 's', slide: 2, pts: [[10, 60, 0.5], [80, 70, 0.5], [120, 60, 0.5]] }] } },
      Date.now()
    )
    const fbText = D2.readNote(fb.project, fb.note)
    const fbDir = pth.join(D2.notesDir(fb.project), 'images', /images\/([^/]+)\//.exec(fbText)?.[1] ?? '-')
    console.log(`deck: feedback note ${fb.note} · section ${fbText.includes('## Slide 2 · Two')} · thumbnail ${fs.existsSync(pth.join(fbDir, 'slide-2.png'))} · ink ${fs.existsSync(pth.join(fbDir, 'ink-2.svg'))} · listed ${D2.deckFeedback(name).length === 1}`)
    D2.deleteNote(fb.project, fb.note)
    fs.rmSync(fbDir, { recursive: true, force: true })
    // P10.5.11 · next week's deck: the footer's date and a date on a slide moved on, no tray, history or feedback
    const idx = K.indexOf(name)
    fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('</head>', '<style id="mx-foot" data-show="date" data-date="2026-12-15">section.slide::before { content: "15 Dec 2026"; }</style>\n</head>').replace('First point', 'Meeting 15 Dec'))
    const next = K.copyForNextWeek(name, new Date(2026, 11, 16))
    const nx = fs.readFileSync(K.indexOf(next), 'utf8')
    const extra = ['.history', '.presented', 'tray.json'].filter((f) => fs.existsSync(pth.join(K.deckDir(next), f)))
    console.log(`deck: next week ${next} · footer ${nx.includes('data-date="2026-12-22"') && nx.includes('"22 Dec 2026"')} · slide ${nx.includes('Meeting 22 Dec')} · fresh ${extra.length === 0}`)
    fs.rmSync(K.deckDir(next), { recursive: true, force: true })
    fs.rmSync(K.deckDir(name), { recursive: true, force: true })
  }
  {
    // P5.1 Recently deleted: delete → listed in the trash, not in notes; restore → back (renamed if taken); purge → gone.
    const s = d.project.slug
    const t = D2.createNote(s, 'Selftest trash note', 'body')
    D2.deleteNote(s, t)
    const inTrash = D2.listTrash(s).find((x) => x.name === t)
    const gone = !D2.listNotes(s).some((n) => n.name === t)
    D2.createNote(s, 'Selftest trash note', 'newer') // same name taken again
    const back = D2.restoreNote(s, inTrash!.id)
    const restoredText = D2.readNote(s, back).includes('body')
    D2.deleteNote(s, back)
    const again = D2.listTrash(s).find((x) => x.name === back)!
    D2.purgeNote(s, again.id)
    console.log(`trash: listed ${!!inTrash} (expires ${inTrash?.expires.slice(0, 10)}), hidden from notes ${gone}, restored as ${back} ${restoredText}, purged ${!D2.listTrash(s).some((x) => x.id === again.id)}`)
    D2.deleteNote(s, t)
    D2.purgeNote(s, D2.listTrash(s).find((x) => x.name === t)!.id)
  }
  // PR.5 acceptance: merge then undo restores both projects exactly.
  {
    const M = await import('./merge')
    const { createHash } = await import('node:crypto')
    const fs = await import('node:fs')
    const pth = await import('node:path')
    const snap = (slug: string): string => {
      const root = pth.join(D2.researchRoot(), 'projects', slug)
      const walk = (dir: string): string[] => fs.readdirSync(dir).flatMap((f) => (fs.statSync(pth.join(dir, f)).isDirectory() ? walk(pth.join(dir, f)) : [pth.join(dir, f)]))
      return createHash('sha1').update(walk(root).sort().map((f) => pth.relative(root, f) + ':' + createHash('sha1').update(fs.readFileSync(f)).digest('hex')).join('|')).digest('hex')
    }
    const smallP = D2.listProjects().find((p) => p.slug === 'weekend-merge-test') ?? D2.createProject('Weekend merge test', 'Small')
    D2.saveProject({ ...D2.getProject(smallP.slug), size: 'Small', members: d.items.slice(0, 2).map((i) => i.id) })
    if (!D2.listNotes(smallP.slug).length) D2.createNote(smallP.slug, 'Weekend idea', 'Koopman @' + k)
    if (!D2.shelf(smallP.slug).length) D2.addClip(smallP.slug, { tag: 'TEXT', text: 'weekend clip', src: 'test' })
    D2.saveProject({ ...D2.getProject(d.project.slug), size: 'Big' })
    const filesBefore = (slug: string): Record<string, string> => { const root = pth.join(D2.researchRoot(), 'projects', slug); const walk = (dir: string): string[] => fs.readdirSync(dir).flatMap((f) => (fs.statSync(pth.join(dir, f)).isDirectory() ? walk(pth.join(dir, f)) : [pth.join(dir, f)])); return Object.fromEntries(walk(root).map((f) => [pth.relative(root, f), fs.readFileSync(f, 'utf8')])) }
    const fb = [filesBefore(smallP.slug), filesBefore(d.project.slug)]
    const before = [snap(smallP.slug), snap(d.project.slug)]
    const mf = M.mergeProject(smallP.slug, d.project.slug)
    const big = D2.getProject(d.project.slug)
    console.log(`merge: moved ${mf.movedNotes.length} notes, theme ${mf.theme.name}, big has ${big.members.length} items, small archived: ${!fs.existsSync(pth.join(D2.researchRoot(), 'projects', smallP.slug))}`)
    M.undoMerge(smallP.slug)
    const after = [snap(smallP.slug), snap(d.project.slug)]
    const fa = [filesBefore(smallP.slug), filesBefore(d.project.slug)]
    for (const i of [0, 1]) for (const k2 of new Set([...Object.keys(fb[i]), ...Object.keys(fa[i])])) if (fb[i][k2] !== fa[i][k2]) console.log(`diff ${i ? 'big' : 'small'} ${k2}:
  before: ${String(fb[i][k2]).slice(0, 300)}
  after:  ${String(fa[i][k2]).slice(0, 300)}`)
    console.log(`undo restores both exactly: small ${before[0] === after[0]}, big ${before[1] === after[1]}`)
    const files = (slug: string): Record<string, string> => {
      const root = pth.join(D2.researchRoot(), 'projects', slug)
      const walk = (dir: string): string[] => fs.readdirSync(dir).flatMap((f) => (fs.statSync(pth.join(dir, f)).isDirectory() ? walk(pth.join(dir, f)) : [pth.join(dir, f)]))
      return Object.fromEntries(walk(root).map((f) => [pth.relative(root, f), fs.readFileSync(f, 'utf8').slice(0, 400)]))
    }
    ;(globalThis as Record<string, unknown>).__files = files
  }
  const S = await import('./search')
  S.indexDocs()
  const t0 = Date.now()
  while (Date.now() - t0 < 90000) {
    await new Promise((r) => setTimeout(r, 1000))
    const st = (ipc._invokeHandlers?.get('search:status')?.({}) ?? { pending: 0 }) as { pending: number; pdfs: number }
    if (!st.pending) break
  }
  for (const q of ['reservoir', 'graph neural', 'ERA5 reanalysis', 'thinned']) {
    const hits = S.search(q, 'all', 5)
    console.log(`search "${q}": ${hits.length} hits · ${hits.slice(0, 3).map((h) => `${h.kind}${h.page ? ' p.' + h.page : ''}: ${h.snippet.slice(0, 60)}`).join(' | ')}`)
  }
  // P11 acceptance: tickets as .md files, keys in commit messages link them, "fixes KEY" moves the ticket to Done.
  {
    const B = await import('./board')
    const fs = await import('node:fs')
    const pth = await import('node:path')
    const { execFileSync } = await import('node:child_process')
    const slug = D2.currentProject().slug
    const prefix = B.ticketPrefix(slug)
    const existing = D2.listTickets(slug)
    const mk = (title: string, extra: Partial<Parameters<typeof B.createTicket>[1]> = {}): string => (existing.find((t) => t.title === title) ?? B.createTicket(slug, { title, ...extra })).key
    const a = mk('Implement thinned ERA5 sensors', { body: '> Half the stations are enough\n>\n> — Lam 2023 p.4\n\n- [x] read the section\n- [ ] write the sampler', refs: [{ kind: 'item', label: 'Lam 2023 p.4', item: d.items[0]?.id, page: 4 }], star: true, status: 'doing', labels: ['l96'] })
    const b = mk('Compare against WeatherBench 2 baselines', { status: 'todo', type: 'idea' })
    const c = mk('Reader loses the page on reload', { type: 'bug', high: true })
    mk('Write up the half-sensor result', { status: 'backlog' })
    const ph = B.createTicket(slug, { title: 'from the phone', device: 'phone', capture: 'selftest-cap-1' })
    const ph2 = B.createTicket(slug, { title: 'from the phone', device: 'phone', capture: 'selftest-cap-1' })
    console.log(`board: prefix ${prefix} · ${D2.listTickets(slug).length} tickets · phone replay idempotent: ${ph.key === ph2.key}`)
    // A throwaway git repo as the project's code folder.
    const repo = pth.join(D2.researchRoot(), '..', 'code', 'selftest-board-repo')
    fs.rmSync(repo, { recursive: true, force: true })
    fs.mkdirSync(repo, { recursive: true })
    const g = (...args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
    g('init', '-q')
    g('config', 'user.email', 'selftest@example.invalid')
    g('config', 'user.name', 'selftest')
    fs.writeFileSync(pth.join(repo, 'a.txt'), '1')
    g('add', '.')
    g('commit', '-qm', `${a}: thinned sampler skeleton`)
    fs.writeFileSync(pth.join(repo, 'a.txt'), '2')
    g('commit', '-qam', `fixes ${c}: keep the page`)
    const p = D2.getProject(slug)
    D2.saveProject({ ...p, codeFolders: [...new Set([...p.codeFolders, repo])] })
    const found = await B.scanCommits(slug)
    const after = D2.listTickets(slug)
    console.log(`board: ${a} commits ${found[a]?.length ?? 0}, ${c} closed by commit: ${after.find((t) => t.key === c)?.status === 'done'}, ${b} untouched: ${after.find((t) => t.key === b)?.status}`)
    // Moving it back sticks (the closing commit is recorded on the ticket).
    B.updateTicket(slug, c, { status: 'todo' })
    await B.scanCommits(slug)
    console.log(`board: moved back stays: ${D2.listTickets(slug).find((t) => t.key === c)?.status === 'todo'} · file ${pth.join(D2.ticketsDir(slug), a + '.md')}`)
    console.log(fs.readFileSync(pth.join(D2.ticketsDir(slug), a + '.md'), 'utf8').split('\n').slice(0, 8).join('\n'))
    D2.saveProject({ ...D2.getProject(slug), codeFolders: p.codeFolders })
    B.deleteTicket(slug, ph.key)
  }
  app.quit()
}

process.on('uncaughtException', (err) => log('error', 'main', err.message, { stack: err.stack }))
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => {
  if (!selftest) app.quit()
})
