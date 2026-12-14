// Embedded web views (P3 Browser tabs, P8.3 claude.ai, P7.1 Overleaf): WebContentsViews in one persistent session
// (persist:mille-x) so sign-ins (university SSO, Overleaf, claude.ai) survive restarts. The renderer positions each
// view over a placeholder element and hides it while overlays are open.
import { join } from 'node:path'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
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
  return { id, url: wc.getURL(), title: wc.getTitle(), loading: wc.isLoading(), canBack: wc.navigationHistory.canGoBack(), canForward: wc.navigationHistory.canGoForward(), zoom: wc.getZoomFactor(), detected }
}

// ------------------------------------------------------------------ P3.2 · zoom
// Ctrl+= / Ctrl+- / Ctrl+0 (and Ctrl+wheel, a pinch) zoom a page in Chrome's steps. Each site keeps its zoom, on this
// computer, across restarts (web-zoom.json in the app's data; never in the research root).
const ZOOMS = [0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
let zooms: Record<string, number> | null = null
const zoomFile = (): string => join(app.getPath('userData'), 'web-zoom.json')
function siteZooms(): Record<string, number> {
  if (zooms) return zooms
  try {
    zooms = existsSync(zoomFile()) ? (JSON.parse(readFileSync(zoomFile(), 'utf8')) as Record<string, number>) : {}
  } catch {
    zooms = {}
  }
  return zooms
}
const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}
function saveZoom(url: string, z: number): void {
  const host = hostOf(url)
  if (!host) return
  const all = siteZooms()
  if (z === 1) delete all[host]
  else all[host] = z
  try {
    writeFileSync(zoomFile() + '.tmp', JSON.stringify(all))
    renameSync(zoomFile() + '.tmp', zoomFile())
  } catch (e) {
    log('warn', 'P3.2', `zoom not saved: ${(e as Error).message}`)
  }
}
/** Zoom a view in, out or back to 100%. */
export function zoomView(id: string, dir: 'in' | 'out' | 'reset'): void {
  const v = views.get(id)
  if (!v) return
  const wc = v.webContents
  const cur = wc.getZoomFactor()
  const z = dir === 'reset' ? 1 : dir === 'in' ? (ZOOMS.find((s) => s > cur + 0.001) ?? ZOOMS[ZOOMS.length - 1]) : ([...ZOOMS].reverse().find((s) => s < cur - 0.001) ?? ZOOMS[0])
  wc.setZoomFactor(z)
  saveZoom(wc.getURL(), z)
  sendFor(id, 'view:state', state(id, v))
}

// P3.6 · when a page's size changes for any reason (zoom, the window, the layout, a split) the point at the middle of
// what you were reading stays in the middle. The page's own scroll anchoring keeps the top; this keeps the centre.
// Runs in an isolated world, so the page can't see or break it.
const CENTRE_JS = `(() => {
  if (window.__mxCentre) return; window.__mxCentre = 1;
  let anchor = null, locked = 0, queued = false, unlock = 0;
  const pinned = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true } return false };
  const scrolls = (e) => { const o = getComputedStyle(e).overflowY; return (o === 'auto' || o === 'scroll' || o === 'overlay') && e.scrollHeight > e.clientHeight + 1 };
  const scrollerOf = (el) => { for (let e = el; e && e.nodeType === 1 && e !== document.body && e !== document.documentElement; e = e.parentElement) if (scrolls(e)) return e; return null };
  // the middle of a scroller's visible box (the window's when it is the page that scrolls)
  const middle = (sc) => { if (!sc) return [innerWidth / 2, innerHeight / 2]; const r = sc.getBoundingClientRect(); return [Math.max(0, r.left) / 2 + Math.min(innerWidth, r.right) / 2, Math.max(0, r.top) / 2 + Math.min(innerHeight, r.bottom) / 2] };
  const boxOf = (a) => {
    if (a.node) {
      if (!a.node.isConnected) return null;
      const r = document.createRange(), n = a.node.length;
      r.setStart(a.node, Math.min(a.off, Math.max(0, n - 1))); r.setEnd(a.node, Math.min(n, Math.max(1, a.off + 1)));
      const b = r.getBoundingClientRect();
      return b.height ? b : null;
    }
    if (!a.el.isConnected) return null;
    const b = a.el.getBoundingClientRect();
    return b.height ? b : null;
  };
  const pick = () => {
    queued = false;
    if (locked || document.hidden || !innerHeight) return;
    let [x, y] = [innerWidth / 2, innerHeight / 2];
    const top = document.elementFromPoint(x, y);
    const sc = top && scrollerOf(top);
    if (sc) [x, y] = middle(sc);
    let a = null;
    const c = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    if (c && c.startContainer.nodeType === 3 && !pinned(c.startContainer.parentElement)) {
      a = { node: c.startContainer, off: c.startOffset };
      const b = boxOf(a);
      if (!b || Math.abs(b.top + b.height / 2 - y) > b.height * 2 + 24) a = null;
    }
    if (!a) {
      const el = document.elementsFromPoint(x, y).find((e) => e !== document.documentElement && e !== document.body && !pinned(e));
      if (el) a = { el };
    }
    if (!a) { anchor = null; return }
    const b = boxOf(a);
    if (!b) { anchor = null; return }
    a.fy = (y - b.top) / b.height; a.fx = b.width ? (x - b.left) / b.width : 0.5; a.sc = sc;
    anchor = a;
  };
  const later = () => { if (!queued) { queued = true; setTimeout(pick, 60) } };
  const fix = () => {
    const a = anchor;
    if (!a) return;
    const b = boxOf(a);
    if (!b) return;
    const sc = a.sc && a.sc.isConnected ? a.sc : null;
    const [x, y] = middle(sc);
    const dx = b.left + a.fx * b.width - x, dy = b.top + a.fy * b.height - y;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    (sc || window).scrollBy({ left: Math.round(dx), top: Math.round(dy), behavior: 'instant' });
  };
  addEventListener('resize', () => {
    // keep the same point through a whole drag or zoom; look for a new one once it settles
    locked = 1;
    fix(); setTimeout(fix, 16); setTimeout(fix, 120);
    clearTimeout(unlock);
    unlock = setTimeout(() => { fix(); locked = 0; later() }, 400);
  });
  addEventListener('scroll', later, { capture: true, passive: true });
  addEventListener('load', later);
  document.addEventListener('visibilitychange', later);
  later();
})()`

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
  // a site's own zoom (P3.2) as it opens
  wc.on('did-navigate', () => {
    const z = siteZooms()[hostOf(wc.getURL())] ?? 1
    if (Math.abs(wc.getZoomFactor() - z) > 0.001) wc.setZoomFactor(z)
    push()
  })
  wc.on('zoom-changed', (_e, dir) => zoomView(id, dir))
  wc.on('did-navigate-in-page', push)
  if (opts.keys !== 'editor') wc.on('dom-ready', () => wc.executeJavaScriptInIsolatedWorld(1012, [{ code: CENTRE_JS }]).catch(() => {}))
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
    // P3.2: Ctrl+= (or Ctrl++) / Ctrl+- / Ctrl+0 zoom the page (an editor such as VS Code keeps its own)
    if (opts.keys !== 'editor' && mod && !input.alt) {
      const dir = /^(Equal|NumpadAdd)$/.test(input.code) ? 'in' : /^(Minus|NumpadSubtract)$/.test(input.code) ? 'out' : /^(Digit0|Numpad0)$/.test(input.code) && !input.shift ? 'reset' : null
      if (dir) {
        e.preventDefault()
        return zoomView(id, dir)
      }
    }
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
  ipcMain.on('view:zoom', (_e, id: string, dir: 'in' | 'out' | 'reset') => zoomView(id, dir))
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
