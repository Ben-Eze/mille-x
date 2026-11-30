// P6.6 · VS Code inside the Code pane. Runs the user's own VS Code as a local web app (`code serve-web`, part of
// every VS Code install) and shows it in a WebContentsView like Overleaf. mille-X doesn't ship VS Code: it uses
// the copy you have, so people without it keep the simple editor.
//
// - Its own settings and extensions (userData\vscode\server), separate from your normal VS Code, set up as a
//   simplified layout: Explorer on the left, editor, terminal below; no activity bar, minimap or menus.
// - Python + Jupyter extensions are installed on first start (notebooks); the mille-X extension too, so
//   clip-to-shelf, "active file" and open-at-line work inside the pane.
// - Listens on 127.0.0.1 only, with a random connection token.
import { spawn, execFile, execFileSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { app, ipcMain, BrowserWindow } from 'electron'
import { log } from './logger'
import { buildVsix } from './vsix'
import { PORT, openInEmbedded } from './server'
import { projectCodeFolder } from './terminals'
import { codeRoot, currentProject } from './data'

export const VS_PORT = PORT + 5
const EXTENSIONS = ['ms-python.python', 'ms-toolsai.jupyter']

export interface VSCodeWebStatus {
  available: boolean
  accepted: boolean
  phase: 'idle' | 'starting' | 'downloading' | 'installing' | 'ready' | 'error'
  url?: string
  error?: string
  cli?: string
}

let child: ChildProcess | null = null
let phase: VSCodeWebStatus['phase'] = 'idle'
let lastError: string | undefined
let starting: Promise<string> | null = null

const dir = (): string => join(app.getPath('userData'), 'vscode')
const serverData = (): string => join(dir(), 'server')
// The downloaded VS Code server (~60 MB) is a cache shared by every mille-X instance (stable, Dev, try, sandbox).
const cliData = (): string => join(process.env.LOCALAPPDATA ?? join(app.getPath('home'), '.cache'), 'mille-x', 'vscode-cli')
const acceptedFile = (): string => join(dir(), 'licence-accepted')

function token(): string {
  const f = join(dir(), 'token')
  if (existsSync(f)) return readFileSync(f, 'utf8').trim()
  mkdirSync(dir(), { recursive: true })
  const t = randomBytes(16).toString('hex')
  writeFileSync(f, t)
  return t
}

/** The VS Code CLI that has `serve-web`: code-tunnel.exe on Windows, the `code` launcher elsewhere. */
export function findCli(): string | null {
  const local = process.env.LOCALAPPDATA ?? ''
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files'
  const candidates =
    process.platform === 'win32'
      ? [join(local, 'Programs', 'Microsoft VS Code', 'bin', 'code-tunnel.exe'), join(pf, 'Microsoft VS Code', 'bin', 'code-tunnel.exe')]
      : process.platform === 'darwin'
        ? ['/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code-tunnel', '/usr/local/bin/code']
        : ['/usr/share/code/bin/code-tunnel', '/usr/bin/code', '/snap/bin/code']
  return candidates.find((c) => existsSync(c)) ?? null
}

export function status(): VSCodeWebStatus {
  const cli = findCli()
  return { available: !!cli, accepted: existsSync(acceptedFile()), phase, url: phase === 'ready' ? workbenchUrl() : undefined, error: lastError, cli: cli ?? undefined }
}

function push(): void {
  BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('vscodeWeb:status', status()))
}

function setPhase(p: VSCodeWebStatus['phase'], err?: string): void {
  phase = p
  lastError = err
  push()
}

/** A multi-root workspace with the project's code folders and snippets; rewritten when the project changes. */
function workspaceFile(): string {
  const p = currentProject()
  const folders = p.codeFolders.length ? p.codeFolders : [projectCodeFolder()]
  const snippets = join(codeRoot(), 'snippets')
  mkdirSync(snippets, { recursive: true })
  const f = join(dir(), 'workspaces', `${p.slug}.code-workspace`)
  mkdirSync(join(dir(), 'workspaces'), { recursive: true })
  writeFileSync(f, JSON.stringify({ folders: [...folders.map((path) => ({ path })), { path: snippets, name: 'snippets' }], settings: {} }, null, 2))
  return f
}

function workbenchUrl(): string {
  const ws = workspaceFile().replace(/\\/g, '/')
  // serve-web addresses local files as /<drive>:/path on Windows.
  const path = ws.startsWith('/') ? ws : `/${ws}`
  return `http://127.0.0.1:${VS_PORT}/?tkn=${token()}&workspace=${encodeURIComponent(path)}`
}

/** The simplified layout. Written as the server's Machine settings, which apply to this instance only. */
function writeSettings(): void {
  const settings = {
    'workbench.activityBar.location': 'hidden',
    'workbench.layoutControl.enabled': false,
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'workbench.startupEditor': 'none',
    'workbench.tips.enabled': false,
    'workbench.welcomePage.walkthroughs.openOnInstall': false,
    'workbench.editor.empty.hint': 'hidden',
    'workbench.panel.defaultLocation': 'bottom',
    'workbench.colorTheme': 'Default Dark Modern',
    'window.menuBarVisibility': 'hidden',
    'window.commandCenter': false,
    'chat.commandCenter.enabled': false,
    'editor.minimap.enabled': false,
    'extensions.ignoreRecommendations': true,
    'security.workspace.trust.enabled': false,
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    'jupyter.askForKernelRestart': false,
    'notebook.cellToolbarLocation': { default: 'right' },
    'millex.port': PORT,
    'millex.embedded': true
  }
  for (const scope of ['Machine', 'User']) {
    const d = join(serverData(), 'data', scope)
    mkdirSync(d, { recursive: true })
    const f = join(d, 'settings.json')
    let cur: Record<string, unknown> = {}
    try {
      cur = JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>
    } catch {
      /* new */
    }
    // Ours are defaults: anything you change inside the pane (also written here) wins on the next start.
    writeFileSync(f, JSON.stringify(scope === 'Machine' ? { ...cur, ...settings } : { ...settings, ...cur }, null, 2))
  }
}

// Extensions (~100 MB with Python + Jupyter) are also shared by every mille-X instance: each instance's
// extensions folder is a link to this one, so a slow connection downloads them once.
const sharedExtensions = (): string => join(cliData(), '..', 'vscode-extensions')

function linkExtensions(): void {
  const shared = sharedExtensions()
  const own = join(serverData(), 'extensions')
  mkdirSync(shared, { recursive: true })
  mkdirSync(serverData(), { recursive: true })
  if (!existsSync(own)) symlinkSync(shared, own, 'junction')
}

/** The mille-X extension's folder: resources\ in the packaged app, the repo in Dev. */
function extensionSource(): string {
  const packaged = join(process.resourcesPath ?? '', 'vscode-extension')
  return existsSync(packaged) ? packaged : join(app.getAppPath(), 'vscode-extension')
}

/** Installed extensions as "id@version", from VS Code's own registry (extensions.json). */
function registered(): string[] {
  try {
    const list = JSON.parse(readFileSync(join(sharedExtensions(), 'extensions.json'), 'utf8')) as { identifier: { id: string }; version: string }[]
    return list.map((e) => `${e.identifier.id.toLowerCase()}@${e.version}`)
  } catch {
    return []
  }
}

const quote = (a: string): string => (process.platform === 'win32' && /[\s&()]/.test(a) ? `"${a}"` : a)

/** Python + Jupyter from the marketplace (once), and this version of the mille-X extension (as a .vsix). */
async function installExtensions(serverFolder: string): Promise<void> {
  const bin = join(serverFolder, 'bin', process.platform === 'win32' ? 'code-server.cmd' : 'code-server')
  if (!existsSync(bin)) return
  const have = registered()
  const targets: string[] = EXTENSIONS.filter((id) => !have.some((h) => h.startsWith(id + '@')))
  const marketplace = targets.length > 0
  const src = extensionSource()
  if (existsSync(join(src, 'package.json'))) {
    const version = (JSON.parse(readFileSync(join(src, 'package.json'), 'utf8')) as { version: string }).version
    if (!have.includes(`mille-x.mille-x@${version}`)) {
      const vsix = join(dir(), 'mille-x.vsix')
      buildVsix(src, vsix)
      targets.push(vsix)
    }
  }
  if (!targets.length) return
  if (marketplace) setPhase('installing')
  const args = ['--server-data-dir', serverData(), '--extensions-dir', sharedExtensions(), ...targets.flatMap((t) => ['--install-extension', t]), '--force'].map(quote)
  await new Promise<void>((resolve) =>
    execFile(quote(bin), args, { shell: process.platform === 'win32', timeout: 15 * 60_000, windowsHide: true }, (err, out, errOut) => {
      if (err) log('warn', 'P6.6', `extension install: ${err.message} ${errOut}`)
      else log('info', 'P6.6', `extensions: ${out.trim().split('\n').slice(-3).join(' · ')}`)
      resolve()
    })
  )
}

async function ping(): Promise<number> {
  try {
    const r = await fetch(`http://127.0.0.1:${VS_PORT}/?tkn=${token()}`, { redirect: 'manual', signal: AbortSignal.timeout(4000) })
    return r.status
  } catch {
    return 0
  }
}

/** Waits until the server answers with the workbench (200, or 302 = token accepted, redirecting to it). */
async function waitReady(c: ChildProcess, maxMs: number, onWaiting?: (code: number) => void): Promise<void> {
  const t0 = Date.now()
  while (Date.now() - t0 < maxMs) {
    if (c.exitCode !== null) throw new Error(lastError ?? `VS Code server exited (code ${c.exitCode})`)
    const code = await ping()
    if (code === 200 || code === 302) return
    onWaiting?.(code)
    await new Promise((r) => setTimeout(r, 1200))
  }
  throw new Error(`VS Code server did not answer within ${Math.round(maxMs / 60_000)} minutes`)
}

function logLines(c: ChildProcess, onText?: (s: string) => void): void {
  const on = (b: Buffer): void => {
    const s = b.toString()
    onText?.(s)
    for (const l of s.split('\n').filter((x) => x.trim())) log('debug', 'P6.6', l.trim().slice(0, 300))
  }
  c.stdout?.on('data', on)
  c.stderr?.on('data', on)
}

function killTree(c: ChildProcess | null): void {
  if (!c?.pid || c.exitCode !== null) return
  if (process.platform !== 'win32') return void c.kill()
  try {
    execFileSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 10_000 })
  } catch {
    /* already gone */
  }
}

/** Commit of the installed VS Code: its web server must be the same version. */
function installedCommit(cli: string): string | null {
  const root = join(cli, '..', '..') // <VS Code>\bin\code-tunnel.exe → <VS Code>
  const files = [join(root, 'product.json'), join(root, 'resources', 'app', 'product.json')]
  if (existsSync(root)) for (const d of readdirSync(root).filter((x) => /^[0-9a-f]{10}$/.test(x))) files.push(join(root, d, 'resources', 'app', 'product.json'))
  for (const f of files) {
    try {
      const c = (JSON.parse(readFileSync(f, 'utf8')) as { commit?: string }).commit
      if (c) return c
    } catch {
      /* next */
    }
  }
  return null
}

/** The downloaded server for this commit (or the newest one if the commit is unknown). */
function serverDir(commit: string | null): string | null {
  const base = join(cliData(), 'serve-web')
  if (!existsSync(base)) return null
  const ok = (d: string): boolean => existsSync(join(base, d, 'out', 'server-main.js'))
  if (commit) return ok(commit) ? join(base, commit) : null
  const all = readdirSync(base).filter((d) => /^[0-9a-f]{40}$/.test(d) && ok(d))
  all.sort((a, b) => statSync(join(base, b)).mtimeMs - statSync(join(base, a)).mtimeMs)
  return all[0] ? join(base, all[0]) : null
}

/** First run (or after VS Code updates): `code serve-web` downloads the matching server; then it is stopped. */
async function download(cli: string, commit: string | null): Promise<string> {
  setPhase('downloading')
  const args = [
    'serve-web', '--host', '127.0.0.1', '--port', String(VS_PORT), '--connection-token', token(), '--accept-server-license-terms',
    '--server-data-dir', serverData(), '--cli-data-dir', cliData(), '--disable-telemetry'
  ]
  const c = spawn(cli, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  child = c
  logLines(c)
  try {
    await waitReady(c, 20 * 60_000) // the first request triggers the download
  } finally {
    killTree(c)
    child = null
  }
  const d = serverDir(commit) ?? serverDir(null)
  if (!d) throw new Error('The VS Code server download did not complete')
  return d
}

/** Starts the server (if needed) and returns the workbench URL once it serves pages. */
export function start(): Promise<string> {
  if (phase === 'ready' && child) return Promise.resolve(workbenchUrl())
  if (starting) return starting
  starting = (async () => {
    const cli = findCli()
    if (!cli) throw new Error('VS Code is not installed')
    killStragglers() // a previous run that crashed may still hold the port
    mkdirSync(dir(), { recursive: true })
    writeFileSync(acceptedFile(), new Date().toISOString())
    setPhase('starting')
    writeSettings()
    linkExtensions()
    const commit = installedCommit(cli)
    const d = serverDir(commit) ?? (await download(cli, commit))
    // Run the server directly (not via serve-web) so workspace trust can be switched off: these are your own folders.
    const node = join(d, process.platform === 'win32' ? 'node.exe' : 'node')
    const args = [
      join(d, 'out', 'server-main.js'), '--host', '127.0.0.1', '--port', String(VS_PORT), '--connection-token', token(),
      '--accept-server-license-terms', '--server-data-dir', serverData(), '--disable-workspace-trust', '--telemetry-level', 'off'
    ]
    const c = spawn(node, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MILLEX_PORT: String(PORT), ELECTRON_RUN_AS_NODE: undefined } })
    child = c
    logLines(c)
    c.on('exit', (code) => {
      if (child !== c) return
      child = null
      starting = null
      if (phase !== 'idle') setPhase('error', `VS Code server stopped (exit ${code})`)
    })
    await waitReady(c, 2 * 60_000)
    await installExtensions(d)
    setPhase('ready')
    log('info', 'P6.6', `VS Code (web) ${commit?.slice(0, 7) ?? ''} ready on 127.0.0.1:${VS_PORT}`)
    return workbenchUrl()
  })().catch((e: Error) => {
    starting = null
    setPhase('error', e.message)
    throw e
  })
  return starting

}

/** Ends this instance's VS Code server: the whole process tree (server, terminals, Jupyter kernels), then any
 *  stragglers whose command line names this instance's data folder (e.g. left by a crash). Never touches your
 *  normal VS Code or another mille-X's. */
export function stop(): void {
  const c = child
  child = null
  starting = null
  if (phase !== 'idle') setPhase('idle')
  killTree(c)
  killStragglers()
}

function killStragglers(): void {
  if (process.platform !== 'win32') return
  const needle = serverData().replace(/'/g, "''")
  const ps = `Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='cmd.exe' OR Name='code-tunnel.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${needle}') } | ForEach-Object { & taskkill /PID $_.ProcessId /T /F 2>&1 | Out-Null }`
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, stdio: 'ignore', timeout: 20_000 })
  } catch {
    /* nothing to do */
  }
}

export function registerVSCodeWeb(): void {
  ipcMain.handle('vscodeWeb:status', () => status())
  ipcMain.handle('vscodeWeb:start', () => start())
  ipcMain.handle('vscodeWeb:stop', () => stop())
  ipcMain.handle('vscodeWeb:open', (_e, file: string, line?: number) => openInEmbedded(file, line))
  ipcMain.handle('vscodeWeb:url', () => (phase === 'ready' ? workbenchUrl() : null))
  app.on('will-quit', () => {
    if (child || phase !== 'idle') stop()
  })
}
