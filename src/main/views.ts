// Embedded web views (P3 Browser tabs, P8.3 claude.ai, P7.1 Overleaf): WebContentsViews in one persistent session
// (persist:mille-x) so sign-ins (university SSO, Overleaf, claude.ai) survive restarts. The renderer positions each
// view over a placeholder element and hides it while overlays are open.
import { join } from 'node:path'
import { BrowserWindow, WebContentsView, app, ipcMain, session, shell, type Rectangle } from 'electron'
import type { DownloadEvent, ViewState } from '@shared/types'
import { log } from './logger'

const PARTITION = 'persist:mille-x'
const views = new Map<string, WebContentsView>()
/** The page an app key last came from (SH: the clipboard history pastes back into it). */
let lastKeyFrom: { id: string; at: number } | null = null

/** SH · paste the clipboard into the page whose Ctrl+Shift+V opened the history (within the last minute). */
export function pasteIntoLastView(): boolean {
  const v = lastKeyFrom && Date.now() - lastKeyFrom.at < 60_000 ? views.get(lastKeyFrom.id) : undefined
  if (!v || v.webContents.isDestroyed()) return false
  v.webContents.focus()
  v.webContents.paste()
  return true
}
/** ST.6: the window each view is attached to (views move with their pane between windows) */
const owner = new Map<string, BrowserWindow>()
let win: BrowserWindow | null = null

// Reads the meta tags the ingest uses (citation_*, og:, DC) plus video time, from inside the page.
const META_JS = `(() => {
  const m = {};
  for (const el of document.querySelectorAll('meta[name], meta[property]')) {
    const k = (el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase();
    const v = el.getAttribute('content'); if (!k || !v) continue;
    (m[k] = m[k] || []).push(v);
  }
  return { meta: m, title: document.title, hasVideo: !!document.querySelector('video') };
})()`

// P3.5 · reads YouTube's own transcript panel (direct caption downloads now need a token YouTube only gives its player).
const TRANSCRIPT_JS = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const segsNow = () => [...document.querySelectorAll('transcript-segment-view-model, ytd-transcript-segment-renderer')]
  if (!segsNow().length) {
    const find = () => document.querySelector('ytd-video-description-transcript-section-renderer button, button[aria-label="Show transcript"]')
    for (let i = 0; i < 20 && !find(); i++) { document.querySelector('#description #expand, #expand')?.click(); await sleep(400) }
    const btn = find()
    if (!btn) return { error: 'This video has no transcript.' }
    btn.click()
    for (let i = 0; i < 30 && !segsNow().length; i++) await sleep(400)
  }
  const toSec = (ts) => ts.split(':').map(Number).reduce((a, b) => a * 60 + b, 0)
  const lines = segsNow().map((s) => {
    const ts = (s.querySelector('[class*="Timestamp"]:not([class*="A11y"]), .segment-timestamp')?.textContent || '').trim()
    const text = (s.querySelector('[role="text"], .segment-text')?.textContent || '').replace(/\\s+/g, ' ').trim()
    return { t: toSec(ts), text }
  }).filter((l) => l.text && !isNaN(l.t))
  return { lines }
})()`

function send(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}
/** Send a view's event to the window it is in. */
function sendFor(id: string, channel: string, payload: unknown): void {
  const w = owner.get(id)
  if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
  else send(channel, payload)
}
/** Attach a view to a window, moving it from the window it was in (the page keeps running, no reload). */
function attach(id: string, v: WebContentsView, to: BrowserWindow): void {
  const from = owner.get(id)
  if (from === to) return
  if (from && !from.isDestroyed()) from.contentView.removeChildView(v)
  to.contentView.addChildView(v)
  owner.set(id, to)
}

async function detect(id: string, v: WebContentsView): Promise<ViewState['detected']> {
  const url = v.webContents.getURL()
  try {
    const r = (await v.webContents.executeJavaScript(META_JS, true)) as { meta: Record<string, string[]>; title: string; hasVideo: boolean }
    const one = (k: string): string | undefined => r.meta[k]?.[0]
    const arxiv = url.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/)?.[1] ?? one('citation_arxiv_id')
    const doi = one('citation_doi') ?? one('dc.identifier')?.match(/10\.\d{4,9}\/\S+/)?.[0]
    if (arxiv || doi || one('citation_title')) return { kind: 'paper', arxiv, doi, title: one('citation_title') ?? r.title, pdf: one('citation_pdf_url') }
    if (/youtube\.com\/watch|youtu\.be\//.test(url) || (r.hasVideo && /vimeo\.com/.test(url))) return { kind: 'video', title: r.title }
    if (/github\.com\/[^/]+\/[^/]+/.test(url)) return { kind: 'repo', title: r.title }
    return { kind: 'web', title: r.title }
  } catch {
    log('debug', 'P3', `detect failed in ${id}`)
    return { kind: 'web' }
  }
}

function state(id: string, v: WebContentsView, detected?: ViewState['detected']): ViewState {
  const wc = v.webContents
  return { id, url: wc.getURL(), title: wc.getTitle(), loading: wc.isLoading(), canBack: wc.navigationHistory.canGoBack(), canForward: wc.navigationHistory.canGoForward(), detected }
}

export interface ViewOpts {
  /** 'editor': the page keeps almost every key (VS Code); only pane switching, F11 and capture go to mille-X */
  keys?: 'app' | 'editor'
  partition?: string
  background?: string
}

function ensure(id: string, url: string, opts: ViewOpts = {}, target: BrowserWindow = win!): WebContentsView {
  let v = views.get(id)
  if (v) {
    attach(id, v, target)
    return v
  }
  v = new WebContentsView({ webPreferences: { partition: opts.partition ?? PARTITION, sandbox: true, contextIsolation: true } })
  v.setBackgroundColor(opts.background ?? '#FFFFFF')
  views.set(id, v)
  attach(id, v, target)
  v.setVisible(false)
  const wc = v.webContents
  const push = (): void => sendFor(id, 'view:state', state(id, v!))
  wc.on('did-start-loading', push)
  wc.on('did-stop-loading', async () => sendFor(id, 'view:state', state(id, v!, await detect(id, v!))))
  wc.on('page-title-updated', push)
  wc.on('did-navigate', push)
  wc.on('did-navigate-in-page', push)
  wc.on('did-fail-load', (_e, code, desc, failedUrl) => code !== -3 && log('warn', 'P3', `${failedUrl}: ${desc}`))
  // Links that open a new window become a new tab "opened from" this one (the trail rule).
  wc.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/.test(target)) sendFor(id, 'view:open', { from: id, url: target })
    else shell.openExternal(target)
    return { action: 'deny' }
  })
  wc.on('before-input-event', (e, input) => {
    // FM.4: holding Alt shows the keys in focus mode, so Alt going down and up is passed on (the page still gets it)
    if (input.key === 'Alt' && !input.isAutoRepeat) sendFor(id, 'view:alt', input.type === 'keyDown')
    // Let the app's shortcuts work while a page has focus.
    if (input.type !== 'keyDown') return
    const mod = input.control || input.meta
    const editorKey = (input.alt && !mod && /^(Digit[0-9]|Minus)$/.test(input.code)) || input.key === 'F11' || (mod && input.shift && input.code === 'Space')
    const appKey = opts.keys === 'editor' ? editorKey : (mod && ['k', 's', 'm', 'i', '.', '[', ']', 'w', '1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(input.key.toLowerCase()) && !input.alt) || (mod && input.shift) || (input.alt && /^[0-9-]$/.test(input.key)) || input.key === 'F11' || (mod && input.alt)
    if (appKey) {
      e.preventDefault()
      lastKeyFrom = { id, at: Date.now() }
      sendFor(id, 'view:key', { key: input.key, code: input.code, ctrl: input.control || input.meta, shift: input.shift, alt: input.alt })
    }
  })
  wc.loadURL(url).catch((e) => log('warn', 'P3', `load ${url}: ${(e as Error).message}`))
  return v
}

/** For screenshots (npm run shots): images of the visible embedded pages, which window captures don't include. */
export async function captureVisibleViews(): Promise<{ id: string; png: Buffer }[]> {
  const out: { id: string; png: Buffer }[] = []
  for (const [id, v] of views) {
    if (!v.getVisible()) continue
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        // capturePage can hang (not fail) while the surface is busy, so give each try a time limit.
        const img = await Promise.race([v.webContents.capturePage(), new Promise<never>((_r, rej) => setTimeout(() => rej(new Error('timeout')), 4000))])
        out.push({ id, png: img.toPNG() })
        break
      } catch {
        await new Promise((r) => setTimeout(r, 1000)) // "display surface not available" right after a repaint
      }
    }
  }
  return out
}

export function registerViews(w: BrowserWindow): void {
  win = w
  const ses = session.fromPartition(PARTITION)
  // P3.4 download catch: save to Downloads as normal, then offer to file PDFs.
  ses.on('will-download', (_e, item) => {
    const dest = join(app.getPath('downloads'), item.getFilename())
    item.setSavePath(dest)
    item.once('done', (_ev, st) => {
      if (st !== 'completed') return
      const ev: DownloadEvent = { path: dest, name: item.getFilename(), url: item.getURL(), pdf: item.getMimeType() === 'application/pdf' || /\.pdf$/i.test(dest) }
      log('info', 'P3.4', `downloaded ${item.getFilename()}`)
      send('download:done', ev)
    })
  })

  const senderWin = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): BrowserWindow => BrowserWindow.fromWebContents(e.sender) ?? win!
  ipcMain.handle('view:ensure', (e, id: string, url: string, opts?: ViewOpts) => state(id, ensure(id, url, opts, senderWin(e))))
  ipcMain.on('view:bounds', (e, id: string, r: Rectangle | null) => {
    const v = views.get(id)
    if (!v) return
    // Hiding only counts from the window the view is in (the old window hides it after it has moved on).
    if (!r || r.width < 2 || r.height < 2) return owner.get(id) === senderWin(e) && v.setVisible(false)
    attach(id, v, senderWin(e))
    v.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })
    v.setVisible(true)
  })
  ipcMain.on('view:hideAll', (e) => views.forEach((v, id) => owner.get(id) === senderWin(e) && v.setVisible(false)))
  ipcMain.on('view:navigate', (_e, id: string, url: string) => views.get(id)?.webContents.loadURL(url).catch(() => undefined))
  ipcMain.on('view:back', (_e, id: string) => views.get(id)?.webContents.navigationHistory.goBack())
  ipcMain.on('view:forward', (_e, id: string) => views.get(id)?.webContents.navigationHistory.goForward())
  ipcMain.on('view:reload', (_e, id: string) => views.get(id)?.webContents.reload())
  // P8.3 sign out: clears the cookies and site data of the given sites only (other sign-ins in the shared session stay),
  // then loads `home`. Used to switch claude.ai accounts; `sites` may add the Microsoft / Google sign-in pages.
  ipcMain.handle('view:signOut', async (_e, id: string, sites: string[], home: string) => {
    const v = views.get(id)
    const s = v?.webContents.session ?? ses
    const ours = (domain: string): boolean => sites.some((d) => domain.replace(/^\./, '') === d || domain.endsWith('.' + d))
    const cookies = (await s.cookies.get({})).filter((c) => c.domain && ours(c.domain))
    for (const c of cookies) {
      const url = `http${c.secure ? 's' : ''}://${c.domain!.replace(/^\./, '')}${c.path ?? '/'}`
      await s.cookies.remove(url, c.name).catch(() => undefined)
    }
    const origins = sites.flatMap((d) => [`https://${d}`, `https://www.${d}`])
    for (const origin of origins) await s.clearStorageData({ origin, storages: ['localstorage', 'indexdb', 'cachestorage', 'serviceworkers', 'shadercache', 'filesystem'] }).catch(() => undefined)
    log('info', 'P8.3', `signed out of ${sites.join(', ')} (${cookies.length} cookies)`)
    v?.webContents.navigationHistory.clear()
    await v?.webContents.loadURL(home).catch(() => undefined)
    return cookies.length
  })
  ipcMain.on('view:focus', (_e, id: string) => views.get(id)?.webContents.focus())
  ipcMain.on('view:destroy', (_e, id: string) => {
    const v = views.get(id)
    if (!v) return
    const w = owner.get(id)
    if (w && !w.isDestroyed()) w.contentView.removeChildView(v)
    v.webContents.close()
    views.delete(id)
    owner.delete(id)
  })
  ipcMain.handle('view:exec', (_e, id: string, js: string) => views.get(id)?.webContents.executeJavaScript(js, true))
  ipcMain.handle('view:meta', (_e, id: string) => views.get(id)?.webContents.executeJavaScript(META_JS, true))
  ipcMain.handle('view:insertText', async (_e, id: string, text: string) => {
    const wc = views.get(id)?.webContents
    if (!wc) return false
    wc.focus()
    await wc.insertText(text)
    return true
  })
  ipcMain.handle('view:transcript', async (_e, id: string) => views.get(id)?.webContents.executeJavaScript(TRANSCRIPT_JS, true))
  // a thumbnail for the side columns; full: as big as it is (FM.4: shown in its place while the Alt notch is over it)
  ipcMain.handle('view:capture', async (_e, id: string, full?: boolean) => {
    const v = views.get(id)
    if (!v || !v.getVisible()) return null
    const img = await v.webContents.capturePage()
    return (full ? img : img.resize({ width: 480 })).toDataURL()
  })
}
