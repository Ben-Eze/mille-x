// D1/D2/DS · companion server: serves the iPad/phone web app and a small sync API on the local network.
// Pairing: the QR code carries a random token; every API call must send it. The laptop is the master copy.
// (HTTPS via Tailscale, needed for offline mode and iOS clipboard, is the next step; this is plain HTTP on your LAN.)
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { BrowserWindow, app, ipcMain } from 'electron'
import type { AnnObject, DeviceInfo, Highlight, InkStroke } from '@shared/types'
import type { Place, Snapshot } from '@shared/companion'
import * as D from './data'
import { readConfig, writeConfig, writeJsonAtomic } from './config'
import { createBlankPdf, save } from './ingest'
import { PAPER_STYLES, type PaperStyle } from '@shared/blankPdf'
import { broadcast } from './ipc-data'
import { createTicket, updateTicket } from './board'
import { STATUSES } from '@shared/tickets'
import { log } from './logger'
import { registerTailscale, secureUrl } from './tailscale'
import { setLookupListener, startMdns } from './mdns'
import { checkCode, openCode, type PairCode } from './pairCode'
import * as C from './companionApi'
import { trackRoute } from './track'
import { buildVsix } from './vsix'
import { agenda, pressing, runway, weekLine } from '@shared/widget'
import { widgetScript, widgetScriptVersion } from './widgetScript'
import { calendarData } from './calendar'
import { execFile } from 'node:child_process'

// The sandbox (testing) uses its own port so it never clashes with the app you're using.
// Stable (installed) = 4321, the port phones and VS Code use; Dev (npm run dev) = 4331; sandbox/selftest = 4322.
export const PORT = process.argv.includes('--try') ? 4341 : process.argv.includes('--sandbox') || process.argv.includes('--selftest') ? 4322 : app.isPackaged ? 4321 : 4331
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf' }

let current: string | null = null
let gotoPlace: Snapshot['goto'] | undefined
const devices = new Map<string, DeviceInfo>()
let devicesFile = ''
let started = false
/** DS.3 · mille-x-<computer>.local when multicast DNS is answering */
let localName: string | null = null

function token(): string {
  const c = readConfig() as ReturnType<typeof readConfig> & { pairToken?: string }
  if (c.pairToken) return c.pairToken
  const t = randomBytes(12).toString('hex')
  writeConfig({ ...c, pairToken: t } as never)
  return t
}

export function lanAddress(): string {
  for (const list of Object.values(networkInterfaces())) for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal && !/^169\.254/.test(n.address)) return n.address
  return '127.0.0.1'
}

function notifyDevices(): void {
  const list = [...devices.values()]
  writeJsonAtomic(devicesFile, list)
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('devices:changed', list)
}

/** DS.2 · The device behind a request. Only the app's own calls say who they are (a PDF or picture fetched by the
 *  page doesn't): those don't count. One device can come with several ids: the app keeps its id per address, and
 *  Safari and each Home Screen icon have separate storage. So a new id with the same name and kind replaces the old
 *  entry rather than adding "another iPad". */
function seen(req: IncomingMessage): string {
  const header = req.headers['x-device-id']
  if (!header) return 'unknown'
  const id = String(header)
  const name = decodeURIComponent(String(req.headers['x-device-name'] ?? 'Device'))
  const kind = (String(req.headers['x-device-kind'] ?? 'other') as DeviceInfo['kind'])
  const queued = Number(req.headers['x-device-queued'] ?? 0)
  if (!devices.has(id)) for (const [other, d] of devices) if (d.name === name && d.kind === kind) devices.delete(other)
  const prev = devices.get(id)
  if (!prev || Date.now() - Date.parse(prev.lastSeen) > 10 * 60000) {
    log('info', 'DS', `device connected: ${name} (${kind}) from ${req.socket.remoteAddress?.replace(/^::ffff:/, '') ?? '?'}`)
    note(`${name} connected and synced`)
  }
  devices.set(id, { id, name, kind, lastSeen: new Date().toISOString(), queued })
  if (!prev || prev.queued !== queued || Date.now() - Date.parse(prev.lastSeen) > 30000) notifyDevices()
  return id
}

async function rawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function body<T>(req: IncomingMessage): Promise<T> {
  return JSON.parse((await rawBody(req)) || '{}') as T
}

const json = (res: ServerResponse, code: number, v: unknown): void => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(v))
}

function serveStatic(res: ServerResponse, rel: string): void {
  const root = join(app.getAppPath(), 'out', 'renderer')
  const p = normalize(join(root, rel === '/' ? 'companion.html' : rel))
  if (!p.startsWith(root) || !existsSync(p) || statSync(p).isDirectory()) {
    res.writeHead(404)
    return void res.end(existsSync(root) ? 'Not found' : 'Run "npm run build" once so the companion app can be served.')
  }
  if (p.endsWith('companion.html')) {
    // DS.7: the page carries the build it came from; the app reloads itself when the laptop's build changes
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' })
    return void res.end(readFileSync(p, 'utf8').replace('</head>', `<meta name="millex-build" content="${build()}" />
  </head>`))
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(p)] ?? 'application/octet-stream', 'Cache-Control': extname(p) === '.html' ? 'no-cache' : 'max-age=3600' })
  createReadStream(p).pipe(res)
}

/** DS.7 · The companion build this laptop serves: a hash of companion.html (its asset names change with every
 *  build) plus the app version, recomputed when the file changes (Dev rebuilds, promote). */
let buildCache: { mtime: number; id: string } | null = null
export function build(): string {
  const p = join(app.getAppPath(), 'out', 'renderer', 'companion.html')
  try {
    const mtime = statSync(p).mtimeMs
    if (buildCache?.mtime !== mtime) buildCache = { mtime, id: `${app.getVersion()}-${createHash('sha1').update(readFileSync(p)).digest('hex').slice(0, 8)}` }
    return buildCache.id
  } catch {
    return app.getVersion()
  }
}

/** DS.4 · The web app manifest, with the pairing token in start_url for a page that already has it. On iOS an app
 *  added to the Home Screen gets its own storage, apart from Safari's: without the token in its start address it
 *  would open unpaired every time (and scanning the QR again only pairs Safari). The token is only echoed back to a
 *  request that already carries it, so the manifest never gives it away. */
function serveManifest(res: ServerResponse, t: string | null): void {
  const p = join(app.getAppPath(), 'out', 'renderer', 'manifest.webmanifest')
  let m: Record<string, unknown> = { name: 'mille-X', short_name: 'mille-X', display: 'standalone' }
  try {
    m = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
  } catch {
    /* not built: the defaults above */
  }
  if (t && t === token()) m = { ...m, start_url: `./companion.html?t=${encodeURIComponent(t)}`, id: './companion.html' }
  res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(m))
}

/** DS.6 · What reaches the server, in the log: the first visit from each address, and rejected (unpaired) calls,
 *  so "the iPad can't connect" can be told apart from "the iPad connects but isn't paired". */
const visited = new Set<string>()
/** The same events, for Devices › Recent (this session). */
const recent: { t: string; text: string; bad?: boolean }[] = []
function note(text: string, bad = false): void {
  recent.push({ t: new Date().toISOString(), text, bad })
  if (recent.length > 30) recent.shift()
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('devices:recent', recent.slice(-6))
}
const rejected = new Map<string, number>()
const who = (req: IncomingMessage): string => `${req.socket.remoteAddress?.replace(/^::ffff:/, '') ?? '?'} (${describeAgent(String(req.headers['user-agent'] ?? ''))})`
export function describeAgent(ua: string): string {
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua))) return 'iPad'
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/Android/.test(ua)) return 'Android'
  if (/Macintosh/.test(ua)) return 'Mac or iPad'
  if (/Windows/.test(ua)) return 'Windows'
  return 'browser'
}
function noteVisit(req: IncomingMessage, t: string | null): void {
  const w = who(req)
  if (visited.has(w)) return
  visited.add(w)
  const how = t ? (t === token() ? 'with the pairing code' : 'with an old pairing code') : 'without a pairing code'
  log('info', 'DS', `companion page opened from ${w} ${how}`)
  note(`Page opened from ${w} ${how}`, !!t && t !== token())
}
function noteRejected(req: IncomingMessage): void {
  const w = who(req)
  const n = (rejected.get(w) ?? 0) + 1
  rejected.set(w, n)
  if (n === 1 || n % 50 === 0) log('warn', 'DS', `unpaired request from ${w} (${n}): it needs the QR code from Devices › Pair new device`)
  if (n === 1) note(`${w} reached the laptop but isn't paired: scan the QR code again`, true)
}

// ------------------------------------------------------------------------------------------------ pairing code (DS.4)

/** The open 6-digit code (pairCode.ts), if any. */
let pairing: PairCode | null = null
export function newPairCode(): { code: string; until: number } {
  pairing = openCode()
  return { code: pairing.code, until: pairing.until }
}
function tryPairCode(code: string, from: string): { token?: string; error?: string } {
  const r = checkCode(pairing, code)
  pairing = r.next
  if (!r.ok) {
    log('warn', 'DS', `pairing code refused for ${from}: ${r.error}`)
    return { error: r.error }
  }
  log('info', 'DS', `paired with the code: ${from}`)
  note(`${from} paired with the code`)
  return { token: token() }
}
let logWindow = { start: 0, n: 0 }
function clientLogBudget(): boolean {
  if (Date.now() - logWindow.start > 60000) logWindow = { start: Date.now(), n: 0 }
  return ++logWindow.n <= 20
}

/** What a companion needs: reading list, shelf, current item, project. */
function state(): unknown {
  const d = D.projectData()
  const reading = d.items.filter((i) => i.file && (i.tags.includes('ipad') || i.id === current || i.status === 'reading')).slice(0, 30)
  return {
    build: build(),
    project: d.project.name,
    current,
    goto: gotoPlace && Date.now() - Date.parse(gotoPlace.at) < 10 * 60000 ? gotoPlace : undefined,
    reading: reading.map((i) => ({ id: i.id, title: i.title, short: i.paper ? `${PAPER_STYLES.find((p) => p.id === i.paper!.style)?.label ?? ''} paper` : `${i.authors[0]?.split(/\s+/).pop() ?? ''} ${i.year ?? ''}`.trim(), page: i.page, pages: i.pages, sent: i.tags.includes('ipad') })),
    shelf: d.shelf.slice(0, 40),
    trail: (d.trails.slice(-1)[0]?.item && D.getItem(d.trails.slice(-1)[0].item)?.title) ?? null,
    items: d.items.slice(0, 50).map((i) => ({ id: i.id, title: i.title }))
  }
}

// ------------------------------------------------------------------------------------------------ VS Code bridge (P6)

interface VSCodeActive {
  workspace: string
  file?: string
  relative?: string
  line?: number
  language?: string
  at: string
}
let vscodeActive: VSCodeActive | null = null
const toWindows = (ch: string, v: unknown): void => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(ch, v))

interface EmbeddedOpen {
  file: string
  line?: number
}
const embeddedQueue: EmbeddedOpen[] = []
const embeddedWaiters = new Set<(o: EmbeddedOpen) => void>()

/** Opens a file (at a line) in the VS Code inside the Code pane; queued until it asks. */
export function openInEmbedded(file: string, line?: number): void {
  const o = { file, line }
  const w = embeddedWaiters.values().next().value
  if (w) {
    embeddedWaiters.delete(w)
    w(o)
  } else {
    embeddedQueue.splice(0, embeddedQueue.length, o) // only the latest request matters
  }
}

function starredTickets(): { key: string; title: string; status: string }[] {
  try {
    return D.listTickets(D.currentProject().slug).filter((t) => t.star && t.status !== 'done').map((t) => ({ key: t.key, title: t.title, status: t.status }))
  } catch {
    return []
  }
}

async function handleVSCode(route: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Only VS Code on this computer may talk to these endpoints.
  const ip = req.socket.remoteAddress ?? ''
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) return json(res, 403, { error: 'localhost only' })
  const b = req.method === 'POST' ? await body<{ text?: string; file?: string; relative?: string; workspace?: string; line?: number; endLine?: number; language?: string }>(req) : {}
  if (route === 'active') {
    vscodeActive = { workspace: b.workspace ?? '', file: b.file, relative: b.relative, line: b.line, language: b.language, at: new Date().toISOString() }
    toWindows('vscode:active', vscodeActive)
    return json(res, 200, { ok: true, project: D.currentProject().name, tickets: starredTickets() })
  }
  // P11 from VS Code: the starred ticket(s) in its status bar, new ticket from a selection, promote, show.
  if (route === 'ticket') {
    const where = `${b.relative ?? b.file?.split(/[\\/]/).pop()}:${b.line}${b.endLine && b.endLine > (b.line ?? 0) ? '-' + b.endLine : ''}`
    const title = String((b as { title?: string }).title ?? '').trim() || `Look at ${where}`
    const fence = b.text ? '```' + (b.language ?? '') + '\n' + b.text.replace(/\s+$/, '') + '\n```\n\n— ' + where + '\n' : ''
    const t = createTicket(D.currentProject().slug, { title, body: fence, refs: b.file ? [{ kind: 'code', label: where, file: b.file, line: b.line }] : [], device: 'laptop' })
    log('info', 'P11', `ticket ${t.key} from VS Code: ${where}`)
    broadcast()
    return json(res, 200, { ok: true, key: t.key })
  }
  if (route === 'promote') {
    const key = String((b as { key?: string }).key ?? '')
    const t = D.listTickets(D.currentProject().slug).find((x) => x.key === key)
    if (!t) return json(res, 404, { error: `No ticket ${key}` })
    const next = STATUSES[STATUSES.indexOf(t.status) + 1]
    if (next) updateTicket(D.currentProject().slug, key, { status: next })
    broadcast()
    return json(res, 200, { ok: true, status: next ?? t.status, tickets: starredTickets() })
  }
  if (route === 'showTicket') {
    toWindows('board:show', String((b as { key?: string }).key ?? ''))
    return json(res, 200, { ok: true })
  }
  if (route === 'clip') {
    const where = `${b.relative ?? b.file?.split(/[\\/]/).pop()}:${b.line}${b.endLine && b.endLine > (b.line ?? 0) ? '-' + b.endLine : ''}`
    const clip = D.addClip(D.currentProject().slug, { tag: b.text ? 'CODE' : 'LINK', text: b.text || where, src: `VS Code · ${where}`, locator: `${b.file}:${b.line}`, srcPane: 'code' })
    log('info', 'P6', `clip from VS Code: ${where}`)
    broadcast()
    toWindows('vscode:clip', clip)
    return json(res, 200, { ok: true })
  }
  if (route === 'open') {
    toWindows('vscode:open', { file: b.file, line: b.line })
    return json(res, 200, { ok: true })
  }
  if (route === 'next') {
    // P6.6: the VS Code inside the Code pane long-polls here for "open this file at this line" requests.
    const ready = embeddedQueue.shift()
    if (ready) return json(res, 200, ready)
    const timer = setTimeout(() => {
      embeddedWaiters.delete(waiter)
      json(res, 200, { none: true })
    }, 25_000)
    const waiter = (o: EmbeddedOpen): void => {
      clearTimeout(timer)
      json(res, 200, o)
    }
    embeddedWaiters.add(waiter)
    res.on('close', () => { // the connection, not the request body (which ends at once for a GET)
      clearTimeout(timer)
      embeddedWaiters.delete(waiter)
    })
    return
  }
  return json(res, 404, { error: 'unknown' })
}

/** Folder holding the extension: the repo in Dev, resources\ in the packaged app. */
function extensionSource(): string {
  const packaged = join(process.resourcesPath ?? '', 'vscode-extension')
  return existsSync(packaged) ? packaged : join(app.getAppPath(), 'vscode-extension')
}

/** Installs the extension into your normal VS Code with its own installer (`code --install-extension x.vsix`):
 *  VS Code ignores extension folders that are only copied in. */
export async function installVSCodeExtension(): Promise<string> {
  const src = extensionSource()
  const vsix = join(app.getPath('userData'), 'mille-x.vsix')
  const version = buildVsix(src, vsix)
  const local = process.env.LOCALAPPDATA ?? ''
  const launchers =
    process.platform === 'win32'
      ? [join(local, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'), join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft VS Code', 'bin', 'code.cmd'), 'code.cmd']
      : ['/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code', '/usr/local/bin/code', '/usr/bin/code', 'code']
  const q = (a: string): string => (/\s/.test(a) ? `"${a}"` : a)
  for (const bin of launchers.filter((b) => !b.includes('/') && !b.includes('\\') ? true : existsSync(b))) {
    const ok = await new Promise<boolean>((resolve) =>
      execFile(q(bin), ['--install-extension', q(vsix), '--force'], { shell: process.platform === 'win32', timeout: 120_000, windowsHide: true }, (err) => resolve(!err))
    )
    if (ok) {
      log('info', 'P6', `VS Code extension ${version} installed with ${bin}`)
      return version
    }
  }
  throw new Error('VS Code not found (is it installed?)')
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
  if (url.pathname.startsWith('/api/vscode/')) return handleVSCode(url.pathname.slice(12), req, res)
  if (url.pathname === '/manifest.webmanifest') return serveManifest(res, url.searchParams.get('t'))
  // DS.3: "can this device reach the laptop by name?" (the page fetches http://<name>:<port>/ping); nothing private
  if (url.pathname === '/ping') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' })
    return void res.end()
  }
  // DS.4: pair by typing the 6-digit code from Devices › Pair new device (no camera needed)
  if (url.pathname === '/api/pair' && req.method === 'POST') {
    const b = await body<{ code?: string }>(req).catch(() => ({}) as { code?: string })
    return json(res, 200, tryPairCode(String(b.code ?? ''), who(req)))
  }
  // D1/D2: errors on a device, into this log (an iPad has no console to read). Unpaired devices may report too
  // (pairing problems are what most needs seeing), a few a minute.
  if (url.pathname === '/api/clientlog' && req.method === 'POST') {
    if (!clientLogBudget()) return json(res, 429, { error: 'Later' })
    const b = await body<{ where?: string; msg?: string; stack?: string; ua?: string; secure?: boolean }>(req).catch(() => ({ where: 'clientlog', msg: 'unreadable report' }) as { where?: string; msg?: string; stack?: string; ua?: string; secure?: boolean })
    const paired = (req.headers['x-token'] ?? '') === token()
    const name = paired ? devices.get(String(req.headers['x-device-id'] ?? ''))?.name ?? 'device' : `unpaired ${who(req)}`
    log('warn', 'D1', `${name}: ${String(b.where ?? '?').slice(0, 80)}: ${String(b.msg ?? '').slice(0, 500)}`, { stack: b.stack?.slice(0, 800), data: { ua: b.ua?.slice(0, 300), secure: b.secure } })
    return json(res, 200, { ok: true })
  }
  if (!url.pathname.startsWith('/api/')) {
    if (url.pathname === '/' || url.pathname === '/companion.html') noteVisit(req, url.searchParams.get('t'))
    return serveStatic(res, url.pathname)
  }
  if ((req.headers['x-token'] ?? url.searchParams.get('t')) !== token()) {
    noteRejected(req)
    return json(res, 401, { error: 'Not paired: scan the QR code in mille-X › Devices' })
  }
  const device = seen(req)
  try {
    // D1.8 live follow (long poll + start/update/stop from the iPad)
    if (url.pathname === '/api/track') return void (await trackRoute(req, res, url, () => body(req), json))
    if (url.pathname === '/api/state') {
      // D1/D2: one snapshot for both apps; unchanged since the device's last one → 204 (it keeps what it has)
      const s = JSON.stringify({ ...(state() as object), ...C.snapshotExtras() })
      const tag = C.etag(s)
      if (req.headers['x-have'] === tag) {
        res.writeHead(204, { 'X-Etag': tag, 'Cache-Control': 'no-store' })
        return void res.end()
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Etag': tag })
      return void res.end(s)
    }
    // DS.2 outbox: one operation from a device, applied once
    if (url.pathname === '/api/op' && req.method === 'POST') {
      const op = await body<C.Op>(req)
      if (!op?.id || !op.kind) return json(res, 400, { error: 'Not an operation' })
      const out = C.applyOp(op, devices.get(device)?.kind ?? 'phone')
      broadcast()
      return json(res, 200, { ok: true, result: out ?? null })
    }
    // D2 · iOS Shortcuts "Send to mille-X" (share sheet → POST text here with ?t=): plain text or {text, title, link}
    if (url.pathname === '/api/share' && req.method === 'POST') {
      const raw = (await rawBody(req)).trim()
      let b: { text?: string; title?: string; link?: string } = {}
      try {
        b = raw.startsWith('{') ? (JSON.parse(raw) as typeof b) : { text: raw }
      } catch {
        b = { text: raw }
      }
      const text = (b.text ?? '').trim()
      if (!text) return json(res, 400, { error: 'Nothing to save' })
      const link = b.link ?? text.match(/https:\/\/claude\.ai\/(share|chat)\/\S+/)?.[0]
      const kind = url.searchParams.get('kind') ?? 'claude'
      const id = `share-${C.etag(text)}`
      const out =
        kind === 'note'
          ? C.applyOp({ id, kind: 'note.new', title: b.title ?? text.split('\n')[0].slice(0, 60), body: text }, 'phone')
          : kind === 'ticket'
            ? C.applyOp({ id, kind: 'ticket.new', title: b.title ?? text.split('\n')[0].slice(0, 120), body: text.split('\n').slice(1).join('\n').trim() }, 'phone')
            : C.applyOp({ id, kind: 'claude.save', title: b.title ?? '', text, link }, 'phone')
      broadcast()
      return json(res, 200, { ok: true, result: out })
    }
    // DS.9 · the Home Screen widget: what's pressing on every project's board, and the Scriptable script that draws it
    if (url.pathname === '/api/widget') {
      const cur = D.currentProject().slug
      const projects = D.listProjects().map((p) => ({ name: p.name, slug: p.slug, colour: p.colour, tickets: D.listTickets(p.slug) }))
      // the calendar's next two weeks (P12), for a widget with Parameter "calendar"; the board's week runway
      let days: ReturnType<typeof agenda> = []
      let week: ReturnType<typeof runway> = []
      try {
        const cal = calendarData()
        days = agenda(cal)
        week = runway(cal)
      } catch (e) {
        log('warn', 'DS.9', `widget: calendar unreadable: ${(e as Error).message}`)
      }
      return json(res, 200, { ...pressing(projects, cur), days, week, weekLine: week.length ? weekLine(week) : '', script: widgetScriptVersion() })
    }
    if (url.pathname === '/api/widget.js') {
      // the address this device reached the laptop at (Tailscale's ….ts.net is HTTPS)
      const host = String(req.headers.host ?? `127.0.0.1:${PORT}`)
      const proto = String(req.headers['x-forwarded-proto'] ?? (host.endsWith('.ts.net') ? 'https' : 'http'))
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': 'inline; filename="mille-X.js"' })
      return void res.end(widgetScript(`${proto}://${host}`, token()))
    }
    if (url.pathname.startsWith('/api/ticket/')) {
      const t = C.ticket(decodeURIComponent(url.pathname.slice(12)))
      return t ? json(res, 200, t) : json(res, 404, { error: 'No such ticket' })
    }
    if (url.pathname.startsWith('/api/note/')) {
      const n = C.note(decodeURIComponent(url.pathname.slice(10)))
      return n ? json(res, 200, n) : json(res, 404, { error: 'No such note' })
    }
    if (url.pathname.startsWith('/api/bib/')) return json(res, 200, { bibtex: C.bibtex(url.pathname.slice(9)) })
    // Pictures in notes (notes/images/… or a path relative to the research root), only from inside the project's notes
    if (url.pathname.startsWith('/api/noteimg/')) {
      const rel = decodeURIComponent(url.pathname.slice(13))
      const notes = join(D.researchRoot(), 'projects', D.currentProject().slug, 'notes')
      const p = normalize(/^(inbox|papers|web|projects)[\\/]/.test(rel) ? join(D.researchRoot(), rel) : join(notes, rel))
      if (!p.startsWith(normalize(D.researchRoot())) || !existsSync(p) || !/\.(png|jpe?g|gif|webp|svg)$/i.test(p)) return json(res, 404, { error: 'No picture' })
      res.writeHead(200, { 'Content-Type': { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }[extname(p).toLowerCase()] ?? 'image/jpeg', 'Cache-Control': 'max-age=3600' })
      return void createReadStream(p).pipe(res)
    }
    if (url.pathname.startsWith('/api/ann/')) return json(res, 200, C.highlights(url.pathname.slice(9)))
    // D1.3: a paper's ink, page objects (graph, text boxes, inserted pages) and highlights in one go
    if (url.pathname.startsWith('/api/annot/')) {
      // Asked again every few seconds while a paper is open: unchanged since the iPad's copy → 204
      const a = D.annotations(url.pathname.slice(11))
      // …and the highlights (the laptop's text highlights), so one made while the paper is open on the iPad shows there
      const s = JSON.stringify({ ink: a.ink, objects: a.objects ?? [], highlights: C.highlights(url.pathname.slice(11)) })
      const tag = C.etag(s)
      if (req.headers['x-have'] === tag) {
        res.writeHead(204, { 'X-Etag': tag, 'Cache-Control': 'no-store' })
        return void res.end()
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Etag': tag })
      return void res.end(s)
    }
    if (url.pathname === '/api/claude/tail') return json(res, 200, C.claudeTail())
    if (url.pathname === '/api/capture' && req.method === 'POST') {
      const b = await body<{ id: string; text: string; attach: string; item?: string }>(req)
      const slug = D.currentProject().slug
      if (b.attach === 'Ticket') {
        // P11 from the phone: a Backlog ticket (idempotent by capture id). First line = title, the rest = description.
        const text = b.text.trim()
        const [first, ...rest] = text.split('\n')
        const url = first.match(/^https?:\/\/\S+/)?.[0]
        const kind = devices.get(device)?.kind === 'ipad' ? 'ipad' : 'phone'
        const t = createTicket(slug, {
          title: url ? `Look at ${new URL(url).hostname.replace(/^www\./, '')}` : first.slice(0, 140),
          body: url ? text : rest.join('\n').trim(),
          refs: url ? [{ kind: 'url', label: new URL(url).hostname.replace(/^www\./, ''), url }] : [],
          device: kind,
          capture: b.id
        })
        log('info', 'D2', `ticket ${t.key} from ${devices.get(device)?.name}`)
        broadcast()
        return json(res, 200, { ok: true, ticket: t.key })
      }
      if (D.shelf(slug).some((c) => c.locator === `capture:${b.id}`)) return json(res, 200, { ok: true, duplicate: true }) // idempotent replay
      const isUrl = /^(https?:\/\/|10\.\d{4,}|arxiv:|\d{4}\.\d{4,5})/i.test(b.text.trim())
      D.addClip(slug, { tag: isUrl ? 'LINK' : 'PHONE', text: b.text.slice(0, 4000), src: `From ${devices.get(device)?.name ?? 'phone'}`, device: devices.get(device)?.kind === 'ipad' ? 'ipad' : 'phone', locator: `capture:${b.id}`, srcItem: b.attach === 'Pick item' ? b.item : undefined })
      if (isUrl) {
        // links-v2: only an item you picked on the phone links it; never what happens to be open on the laptop
        const picked = b.attach === 'Pick item' ? b.item : undefined
        save(b.text.trim(), { openedFrom: picked, how: picked ? 'picked' : 'phone', tags: ['phone', ...(b.attach === 'Inbox' ? ['inbox'] : [])] }).then(broadcast).catch((e) => log('warn', 'D2', `capture ingest failed: ${(e as Error).message}`))
      }
      log('info', 'D2', `capture from ${devices.get(device)?.name}: ${b.text.slice(0, 40)}`)
      broadcast()
      return json(res, 200, { ok: true })
    }
    if (url.pathname === '/api/upload' && req.method === 'POST') {
      // D2.2 / D2.3: voice notes and photos from the phone → research root inbox\ + a shelf card. Idempotent by id.
      const b = await body<{ id: string; kind: 'photo' | 'voice'; mime: string; data: string; caption?: string; transcript?: string; seconds?: number }>(req)
      const slug = D.currentProject().slug
      if (D.shelf(slug).some((c) => c.locator?.endsWith(`${b.id}.${b.kind === 'photo' ? 'jpg' : 'm4a'}`) || c.locator?.includes(b.id))) return json(res, 200, { ok: true, duplicate: true })
      const ext = b.kind === 'photo' ? 'jpg' : /webm/.test(b.mime) ? 'webm' : /ogg/.test(b.mime) ? 'ogg' : 'm4a'
      const dir = join(D.researchRoot(), 'inbox')
      mkdirSync(dir, { recursive: true })
      const file = join(dir, `${b.id}.${ext}`)
      writeFileSync(file, Buffer.from(b.data, 'base64'))
      const who = devices.get(device)
      const secs = b.seconds ? ` (${Math.floor(b.seconds / 60)}:${String(Math.round(b.seconds % 60)).padStart(2, '0')})` : ''
      D.addClip(slug, {
        tag: b.kind === 'photo' ? 'IMG' : 'PHONE',
        text: b.kind === 'photo' ? b.caption || 'Photo from phone' : b.transcript || `Voice note${secs}`,
        src: `${b.kind === 'photo' ? 'Photo' : 'Voice note' + secs} · ${who?.name ?? 'phone'}`,
        device: who?.kind === 'ipad' ? 'ipad' : 'phone',
        locator: file
      })
      log('info', 'D2', `${b.kind} from ${who?.name ?? 'phone'} → inbox\${b.id}.${ext}`)
      broadcast()
      return json(res, 200, { ok: true })
    }
    // P2.6 · the iPad's "Add iPad note": blank paper to write on (its id: the iPad opens it)
    if (url.pathname === '/api/blank' && req.method === 'POST') {
      const b = await body<{ style?: PaperStyle; title?: string }>(req)
      const style = PAPER_STYLES.some((p) => p.id === b?.style) ? b!.style! : 'lined'
      const it = createBlankPdf(style, { title: b?.title, device: devices.get(device)?.kind === 'ipad' ? 'ipad' : 'phone' })
      broadcast()
      return json(res, 200, { ok: true, id: it.id, title: it.title })
    }
    if (url.pathname.startsWith('/api/pdf/')) {
      const f = C.pdfFor(url.pathname.slice(9))
      if (!f) return json(res, 404, { error: 'No PDF' })
      // Named by citation key, so a copy saved or shared from the iPad is recognisable
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': statSync(f.path).size, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}` })
      return void createReadStream(f.path).pipe(res)
    }
    if (url.pathname === '/api/inklog' && req.method === 'POST') {
      // D1.3 diagnostics: the Pencil's raw samples for a few strokes (the iPad sends the first ones after the reader
      // opens), kept on this computer (not in the research folder), the last 20, to tune drawing on real input
      const b = await body<{ rows?: unknown[]; kind?: string; why?: string }>(req)
      if (!Array.isArray(b.rows) || b.rows.length > 5000) return json(res, 400, { error: 'Bad samples' })
      if (b.kind === 'miss') log('warn', 'D1.3', `Pencil dropout: ${String(b.why).slice(0, 200)} (trace in ink-samples/)`)
      const dir = join(app.getPath('userData'), 'ink-samples')
      mkdirSync(dir, { recursive: true })
      const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${b.kind === 'miss' ? 'miss-' : ''}${String(devices.get(String(req.headers['x-device-id'] ?? ''))?.kind ?? 'device')}.json`
      writeFileSync(join(dir, name), JSON.stringify(b))
      // the last 20 samples, and (apart) the last 30 dropout traces
      const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
      for (const old of [...files.filter((f) => !f.includes('-miss-')).slice(0, -20), ...files.filter((f) => f.includes('-miss-')).slice(0, -30)]) rmSync(join(dir, old), { force: true })
      return json(res, 200, { ok: true })
    }
    if (url.pathname.startsWith('/api/ink/')) {
      const id = url.pathname.slice(9)
      if (req.method === 'GET') return json(res, 200, D.annotations(id).ink)
      // DS.2: ink and page objects are lists merged by id: add/upsert puts a stroke/object in (replacing the one with
      // that id: a move or an edit), erase/remove takes it out. Removing a node removes its edges.
      // D1.3: text highlights made on the iPad come the same way (hlAdd / hlRemove), merged by id into the highlights
      const b = await body<{ add?: InkStroke[]; erase?: string[]; upsert?: AnnObject[]; remove?: string[]; hlAdd?: Highlight[]; hlRemove?: string[] }>(req)
      const a = D.annotations(id)
      const merge = <T extends { id: string }>(cur: T[], put: T[] = [], drop: string[] = []): T[] => {
        const gone = new Set(drop)
        const next = new Map(put.filter((x) => !gone.has(x.id)).map((x) => [x.id, x]))
        const out = cur.filter((x) => !gone.has(x.id)).map((x) => next.get(x.id) ?? x)
        const had = new Set(cur.map((x) => x.id))
        return [...out, ...[...next.values()].filter((x) => !had.has(x.id))]
      }
      const ink = merge(a.ink, b.add, b.erase)
      let objects = merge(a.objects ?? [], b.upsert, b.remove)
      const nodes = new Set(objects.filter((o) => o.kind === 'node').map((o) => o.id))
      objects = objects.filter((o) => o.kind !== 'edge' || (nodes.has(o.from) && nodes.has(o.to)))
      // a highlight from the iPad keeps what the laptop added to it (groups, a note)
      const hlPut = (b.hlAdd ?? []).map((h) => ({ ...a.highlights.find((x) => x.id === h.id), ...h }))
      const highlights = b.hlAdd || b.hlRemove ? merge(a.highlights, hlPut, b.hlRemove) : a.highlights
      D.saveAnnotations(id, { ...a, ink, objects, highlights })
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('ink:changed', id)
      return json(res, 200, { ok: true, count: ink.length })
    }
    return json(res, 404, { error: 'Unknown endpoint' })
  } catch (e) {
    log('error', 'DS', (e as Error).message)
    return json(res, 500, { error: (e as Error).message })
  }
}

export type AddressMode = 'name' | 'number'
const addressMode = (): AddressMode => ((readConfig() as { companionAddress?: AddressMode }).companionAddress === 'number' ? 'number' : 'name')

export interface ServerInfo {
  url: string
  port: number
  pairUrl: string
  secure: boolean
  localPairUrl: string
  recent: { t: string; text: string; bad?: boolean }[]
  /** DS.3: the plain-HTTP addresses: by name (same on every Wi-Fi) and by number (this Wi-Fi only) */
  byName: string | null
  byNumber: string
  mode: AddressMode
  build: string
}

export function serverInfo(): ServerInfo | null {
  if (!started) return null
  const byNumber = `http://${lanAddress()}:${PORT}`
  const byName = localName ? `http://${localName}:${PORT}` : null
  const mode = addressMode()
  // Prefer the Tailscale HTTPS address when it's on: offline mode and the iOS clipboard need HTTPS. Otherwise the
  // name, so the iPad's Home Screen app stays the same app (and stays paired) on every Wi-Fi.
  const secure = secureUrl()
  const base = secure ?? (mode === 'name' && byName ? byName : byNumber)
  // The QR code opens the number (it always works on this Wi-Fi) with the name as a hint: the page moves to the name
  // when the device can reach it there, and stays on the number on networks that block names (DS.3).
  const pairUrl = secure ? `${secure}/companion.html?t=${token()}` : mode === 'name' && byName ? `${byNumber}/companion.html?t=${token()}&name=${encodeURIComponent(localName!)}` : `${byNumber}/companion.html?t=${token()}`
  return { url: base, port: PORT, pairUrl, secure: base.startsWith('https'), localPairUrl: `http://127.0.0.1:${PORT}/companion.html?t=${token()}`, recent: recent.slice(-6), byName, byNumber, mode, build: build() }
}

export function startServer(listen = true, host = '0.0.0.0'): void {
  devicesFile = join(app.getPath('userData'), 'devices.json')
  try {
    // Newest first; one entry per name and kind (see seen()); none unseen for 60 days
    const saved = (JSON.parse(readFileSync(devicesFile, 'utf8')) as DeviceInfo[]).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
    for (const d of saved) {
      if (Date.now() - Date.parse(d.lastSeen) > 60 * 86400000 || d.id === 'unknown') continue
      if ([...devices.values()].some((x) => x.name === d.name && x.kind === d.kind)) continue
      devices.set(d.id, d)
    }
  } catch {
    /* none yet */
  }
  ipcMain.on('state:current', (_e, id: string | null) => (current = id))
  // D1.7: "show this on the iPad": kept in the snapshot; the iPad goes there once (by id)
  ipcMain.handle('companion:showOnIpad', (_e, p: Place) => {
    gotoPlace = { ...p, id: `${Date.now().toString(36)}`, at: new Date().toISOString() }
    log('info', 'D1.7', `asked the iPad to show ${p.item} p.${p.page}`)
    return true
  })
  ipcMain.handle('devices:list', () => [...devices.values()])
  ipcMain.handle('devices:forget', (_e, id: string) => {
    devices.delete(id)
    notifyDevices()
    return [...devices.values()]
  })
  ipcMain.handle('server:info', () => serverInfo())
  ipcMain.handle('server:pairCode', () => newPairCode())
  ipcMain.handle('server:addressMode', (_e, m: AddressMode) => {
    writeConfig({ ...readConfig(), companionAddress: m } as never)
    return serverInfo()
  })
  ipcMain.handle('vscode:status', () => vscodeActive)
  registerTailscale(PORT)
  ipcMain.handle('vscode:install', () => installVSCodeExtension())
  if (!listen) return
  const srv = createServer((req, res) => void handle(req, res))
  srv.on('error', (e) => log('warn', 'DS', `companion server not started: ${(e as Error).message}`))
  srv.listen(PORT, host, () => {
    started = true
    log('info', 'DS', `companion server on port ${PORT}`)
    // DS.3: a name that's the same on every Wi-Fi (not for local-only test servers)
    if (host === '0.0.0.0') {
      localName = startMdns()
      setLookupListener((from) => note(`${from} looked up ${localName}`))
    }
  })
}
