// DS.3 · secure address via Tailscale (free for personal use): `tailscale serve` puts the companion server behind
// https://<laptop>.<tailnet>.ts.net with a real certificate, reachable only by your own devices (never public).
// HTTPS is what lets the companion work offline (service worker) and use the iOS clipboard.
//
// Two ways to have Tailscale (Devices › Secure address, remembered in config.json):
//  · 'app'       the installed Tailscale app (needs admin to install); mille-X only talks to its CLI.
//  · 'userspace' no admin: mille-X runs its own tailscaled as you, in userspace networking mode (no network
//                extension or driver), with its state in mille-X's own settings folder. Inbound connections (the
//                iPad reaching this laptop) and `tailscale serve` work the same. The two programs are built with Go
//                (`go install`, into that folder) or taken from a folder you choose.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { app, dialog, ipcMain } from 'electron'
import { log } from './logger'
import { readConfig, writeConfig } from './config'

export type TailscaleMode = 'app' | 'userspace'

export type TailscaleState = { mode: TailscaleMode } & (
  | { state: 'missing'; go?: boolean; building?: boolean; buildLog?: string }
  | { state: 'stopped'; detail: string }
  | { state: 'login'; url: string | null }
  | { state: 'ready'; host: string; serving: boolean; httpsEnabled: boolean }
)

let cached: TailscaleState | null = null
const EXE = process.platform === 'win32' ? '.exe' : ''

// ------------------------------------------------------------------------------------------------ where things are

const mode = (): TailscaleMode => readConfig().tailscale?.mode ?? 'app'
const stateDir = (): string => join(app.getPath('userData'), 'tailscale-userspace')
const binDir = (): string => join(stateDir(), 'bin')
const socket = (): string => (process.platform === 'win32' ? '\\\\.\\pipe\\millex-tailscaled' : join(stateDir(), 'tailscaled.sock'))

/** The installed Tailscale app's CLI (the existing method). */
function appCli(): string {
  const candidates = process.platform === 'win32' ? ['C:\\Program Files\\Tailscale\\tailscale.exe', 'C:\\Program Files (x86)\\Tailscale\\tailscale.exe'] : ['/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']
  return candidates.find(existsSync) ?? 'tailscale'
}

/** The folder holding the userspace `tailscale` and `tailscaled`: the one you chose, mille-X's own, or Go's. */
function userspaceBins(): { cli: string; daemon: string } | null {
  const dirs = [readConfig().tailscale?.dir, binDir(), process.env.GOBIN, join(process.env.GOPATH ?? join(homedir(), 'go'), 'bin'), join(homedir(), '.local', 'bin')].filter(Boolean) as string[]
  for (const d of dirs) {
    const cli = join(d, `tailscale${EXE}`)
    const daemon = join(d, `tailscaled${EXE}`)
    if (existsSync(cli) && existsSync(daemon)) return { cli, daemon }
  }
  return null
}

/** Go, for building the two programs (installable without admin from go.dev/dl). */
function goBin(): string | null {
  const candidates = process.platform === 'win32'
    ? [join(homedir(), 'go-sdk', 'bin', 'go.exe'), join(homedir(), 'sdk', 'go', 'bin', 'go.exe'), 'C:\\Program Files\\Go\\bin\\go.exe']
    : [join(homedir(), 'go-sdk', 'bin', 'go'), join(homedir(), 'sdk', 'go', 'bin', 'go'), '/usr/local/go/bin/go', '/usr/local/bin/go', '/opt/homebrew/bin/go']
  return candidates.find(existsSync) ?? null
}

function run(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    let bin = appCli()
    if (mode() === 'userspace') {
      const b = userspaceBins()
      if (!b) return resolve({ ok: false, out: 'ENOENT userspace tailscale not found' })
      bin = b.cli
      args = [`--socket=${socket()}`, ...args]
    }
    execFile(bin, args, { timeout: 15000, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}${stderr}` }))
  })
}

// ------------------------------------------------------------------------------------------------ userspace daemon

let daemon: ChildProcess | null = null
let building: { log: string } | null = null
let loginUrl: string | null = null

function startDaemon(): boolean {
  if (daemon && daemon.exitCode === null) return true
  const b = userspaceBins()
  if (!b) return false
  mkdirSync(stateDir(), { recursive: true })
  const out = createWriteStream(join(stateDir(), 'tailscaled.log'), { flags: 'a' })
  // --port=0: any free UDP port; no admin, no TUN device, nothing outside mille-X's folder.
  daemon = spawn(b.daemon, ['--tun=userspace-networking', `--statedir=${stateDir()}`, `--socket=${socket()}`, '--port=0'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  daemon.stdout?.pipe(out)
  daemon.stderr?.pipe(out)
  daemon.on('exit', (code) => {
    log(code ? 'warn' : 'info', 'DS.3', `userspace tailscaled stopped (${code ?? 'signal'}); log: ${join(stateDir(), 'tailscaled.log')}`)
    daemon = null
  })
  log('info', 'DS.3', 'userspace tailscaled started')
  return true
}

function stopDaemon(): void {
  daemon?.kill()
  daemon = null
}

/** Sign in: `tailscale up` waits for the login and prints the URL to open; keep it running in the background. */
function beginLogin(): void {
  const b = userspaceBins()
  if (!b) return
  const p = spawn(b.cli, [`--socket=${socket()}`, 'up', `--hostname=${hostname().replace(/\.local$/, '').replace(/[^A-Za-z0-9-]/g, '-')}`], { windowsHide: true })
  const scan = (d: Buffer): void => {
    const m = String(d).match(/https:\/\/login\.tailscale\.com\/\S+/)
    if (m) loginUrl = m[0]
  }
  p.stdout.on('data', scan)
  p.stderr.on('data', scan)
  p.on('exit', () => void (loginUrl = null))
}

/** Build tailscale + tailscaled with Go into mille-X's folder (a few minutes; needs internet, not admin). */
function build(): void {
  const go = goBin()
  if (!go || building) return
  mkdirSync(binDir(), { recursive: true })
  building = { log: '' }
  const p = spawn(go, ['install', 'tailscale.com/cmd/tailscale@latest', 'tailscale.com/cmd/tailscaled@latest'], { env: { ...process.env, GOBIN: binDir(), CGO_ENABLED: '0' }, windowsHide: true })
  const add = (d: Buffer): void => void (building && (building.log = (building.log + String(d)).slice(-2000)))
  p.stdout.on('data', add)
  p.stderr.on('data', add)
  p.on('exit', (code) => {
    log(code ? 'warn' : 'info', 'DS.3', code ? `building Tailscale failed: ${building?.log.trim().split('\n').slice(-2).join(' ')}` : 'built Tailscale (userspace) into mille-X')
    building = null
    if (!code && mode() === 'userspace') startDaemon()
  })
}

// ------------------------------------------------------------------------------------------------ state

export async function tailscaleState(port: number): Promise<TailscaleState> {
  const m = mode()
  if (m === 'userspace') {
    if (building) return (cached = { mode: m, state: 'missing', go: true, building: true, buildLog: building.log.split('\n').filter(Boolean).slice(-1)[0] })
    if (!userspaceBins()) return (cached = { mode: m, state: 'missing', go: !!goBin() })
    if (!daemon) return (cached = { mode: m, state: 'stopped', detail: 'not started' })
  }
  const st = await run(['status', '--json'])
  if (!st.ok && /ENOENT|not recognized|not found/i.test(st.out)) return (cached = { mode: m, state: 'missing', go: !!goBin() })
  let j: { BackendState?: string; AuthURL?: string; Self?: { DNSName?: string }; CertDomains?: string[] | null }
  try {
    j = JSON.parse(st.out.slice(st.out.indexOf('{')))
  } catch {
    // The daemon is starting (its socket isn't there yet).
    return (cached = m === 'userspace' ? { mode: m, state: 'stopped', detail: 'starting…' } : { mode: m, state: 'missing' })
  }
  if (m === 'userspace' && (j.BackendState === 'NeedsLogin' || j.BackendState === 'NoState')) return (cached = { mode: m, state: 'login', url: j.AuthURL || loginUrl })
  if (j.BackendState !== 'Running' || !j.Self?.DNSName) return (cached = { mode: m, state: 'stopped', detail: j.BackendState ?? 'not running' })
  const host = j.Self.DNSName.replace(/\.$/, '')
  const serve = await run(['serve', 'status'])
  const serving = serve.ok && serve.out.includes(`:${port}`)
  return (cached = { mode: m, state: 'ready', host, serving, httpsEnabled: !!j.CertDomains?.length })
}

export const secureUrl = (): string | null => (cached?.state === 'ready' && cached.serving ? `https://${cached.host}` : null)

export function registerTailscale(port: number): void {
  ipcMain.handle('tailscale:state', () => tailscaleState(port))
  ipcMain.handle('tailscale:enable', async () => {
    // HTTPS on 443 of your tailnet name → this computer's companion server. Tailnet-only (not Funnel).
    const r = await run(['serve', '--bg', String(port)])
    log(r.ok ? 'info' : 'warn', 'DS.3', r.ok ? `secure address on: tailscale serve → ${port}` : `tailscale serve failed: ${r.out.trim()}`)
    if (!r.ok) throw new Error(r.out.trim().split('\n').slice(-2).join(' ') || 'tailscale serve failed')
    return tailscaleState(port)
  })
  ipcMain.handle('tailscale:disable', async () => {
    await run(['serve', '--https=443', 'off'])
    return tailscaleState(port)
  })
  // Which Tailscale to use. Leaving userspace stops mille-X's own tailscaled; the app's Tailscale is never touched.
  ipcMain.handle('tailscale:mode', async (_e, m: TailscaleMode) => {
    const c = readConfig()
    writeConfig({ ...c, tailscale: { ...c.tailscale, mode: m } })
    if (m === 'userspace') startDaemon()
    else stopDaemon()
    return tailscaleState(port)
  })
  ipcMain.handle('tailscale:userspace', async (_e, action: 'build' | 'start' | 'stop' | 'login' | 'folder', dir?: string) => {
    if (action === 'build') build()
    if (action === 'start') startDaemon()
    if (action === 'stop') stopDaemon()
    if (action === 'login') beginLogin()
    if (action === 'folder' && !dir) {
      const r = await dialog.showOpenDialog({ title: 'The folder with tailscale and tailscaled', properties: ['openDirectory'] })
      dir = r.canceled ? undefined : r.filePaths[0]
    }
    if (action === 'folder' && dir) {
      const c = readConfig()
      writeConfig({ ...c, tailscale: { mode: 'userspace', ...c.tailscale, dir } })
      startDaemon()
    }
    if (action === 'login') await new Promise((r) => setTimeout(r, 2500)) // the URL arrives within a moment
    return tailscaleState(port)
  })
  app.on('will-quit', stopDaemon)
  // Userspace: start mille-X's tailscaled with the app (its serve setting is kept in its state, so the address
  // comes back by itself).
  if (mode() === 'userspace') startDaemon()
  void tailscaleState(port)
}
