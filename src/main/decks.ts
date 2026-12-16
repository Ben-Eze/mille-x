// P10 · Decks: presentations as plain HTML that both the deck editor and Claude Code edit.
// A deck is a folder stage\<name>.deck\ in the research root (P10.7: shared between projects; deck.json names the
// projects it's linked to) with index.html (one <section class="slide"> per 1920×1080 slide, a
// presenter script inline), assets\ (frozen images) and DECK.md (conventions, for Claude). Images are either frozen
// (copied into assets\) or live (data-live="code:…" / "research:…", served from the file as it is now, so a re-run
// figure updates). A small local server (127.0.0.1) serves decks and live files for the editor and for presenting.
import { quiet } from './quiet'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { copyFileSync, cpSync, createWriteStream, existsSync, type Dirent, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { copyFile, readdir, readFile, rename, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { BrowserWindow, app, clipboard, dialog, ipcMain, nativeImage, shell } from 'electron'
import * as D from './data'
import { broadcast } from './ipc-data'
import { readZip } from './zip'
import { log } from './logger'
import { readConfig } from './config'
import { DECK_RUNTIME, withRuntime } from '@shared/deckRuntime'
import { dayIn, dayIso, fmtDay, nextWeekly, shiftDates } from '@shared/deckWeekly'
import { stageAsset } from './stageAssets'
import type { Item } from '@shared/types'

// ------------------------------------------------------------------------------------------------ the format

export const THEME = `:root { --bg: #ffffff; --fg: #1d2024; --muted: #6b7280; --accent: #c2410c; --font: 'Inter', 'Segoe UI', system-ui, sans-serif; }
section.slide { width: 1920px; height: 1080px; position: relative; overflow: hidden; background: var(--bg); color: var(--fg); font-family: var(--font); }
section.slide .box { position: absolute; box-sizing: border-box; }
section.slide .text { font-size: 44px; line-height: 1.3; }
section.slide .text p { margin: 0 0 0.4em; }
section.slide .text ul { margin: 0; padding-left: 1.1em; }
section.slide .title { font-size: 84px; font-weight: 700; line-height: 1.1; }
section.slide .muted { color: var(--muted); }
section.slide img.box { object-fit: contain; }`

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
let idn = 0
const nid = (p: string): string => `${p}${Date.now().toString(36).slice(-4)}${(idn++).toString(36)}`

const textBox = (html: string, l: number, t: number, w: number, h: number, cls = 'text', style = ''): string =>
  `  <div class="box ${cls}" data-id="${nid('b')}" style="left:${l}px;top:${t}px;width:${w}px;height:${h}px;${style}">${html}</div>`
const slide = (inner: string[], style = ''): string => `<section class="slide" data-id="${nid('s')}"${style ? ` style="${style}"` : ''}>\n${inner.join('\n')}\n</section>`

function deckHtml(title: string, slides: string[], theme = THEME): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style id="theme">
${theme}
</style>
</head>
<body>
${slides.join('\n\n')}

<script id="mx-runtime">
${DECK_RUNTIME}
</script>
</body>
</html>
`
}

const DECK_MD = `# Slide deck (made in mille-X)

\`index.html\` is the whole presentation: plain HTML, CSS and JavaScript. Edit it freely (layouts, styles, charts,
animations, extra scripts). mille-X's editor reads the same file and only touches what you change there.

A few conventions keep it editable in mille-X (please keep them):

- Each slide is \`<section class="slide" data-id="…">\`, 1920 × 1080 px.
- Things meant to be moved / resized in the editor are direct children of a slide with \`class="box"\` and an inline
  \`style\` with \`left\`, \`top\`, \`width\`, \`height\` in px. Text boxes also have \`class="text"\`.
- Give new slides and boxes a unique \`data-id\` (any short string).
- Images: frozen ones are in \`assets/\` (\`src="assets/…"\`). Live ones have \`data-live="code:path/in/code/root"\` or
  \`data-live="research:path"\` and \`src="/@live/code/…"\`: they show the file as it is now (e.g. a figure your script
  regenerates). Keep \`data-live\` on them. \`data-good="assets/live/…"\` is mille-X's last good copy of a live image
  (shown if the file is deleted); leave it.
- Markdown text boxes (\`data-md\`) keep their source in \`<script type="text/x-mx-md">\` and its rendering in
  \`<div class="mx-md">\`. To change one, **edit the script** (markdown, \`$maths$\`, lists, tables): mille-X renders it
  again when it opens the deck. Leave the \`data-md\` value and the rendered HTML as they are; if only the HTML is
  changed, the box becomes a plain HTML box (your HTML is kept). For a new one, add
  \`<div class="box text" data-md data-fit data-id="…" style="…"><script type="text/x-mx-md">…</script></div>\`.
  \`<style id="mx-md">\` styles them; \`assets/katex/\` is KaTeX for the maths.
- Shapes and lines: a shape is \`<div class="box shape text" data-shape="rect|round|ellipse|tri|callout" data-md …>\`,
  its drawing an inline \`<svg class="mx-shape">\` behind its markdown text. Its look is in CSS variables on the box:
  \`--fill\`, \`--stroke\`, \`--sw\` (outline width, px), and \`data-dash="dash|dot"\`. mille-X draws the svg again from
  these and the box's size when it opens the deck, so change those, not the svg. A line or arrow is
  \`<div class="box conn" data-p="x1,y1 x2,y2" data-heads="none|end|start|both" data-route="straight|elbow">\` (ends in
  px, like left/top); \`data-from="<data-id>:<anchor>"\` / \`data-to\` stick an end to an object (anchors: n ne e se s sw w
  nw), or \`"<data-id>:@0.25,0.6"\` pins it to that point of the object (fractions of its box), and it follows that
  object. \`<style id="mx-shape">\` styles them.
- Cropped images: \`object-view-box: inset(top right bottom left)\` (percentages of the picture) in the img's style.
- Where things came from: \`data-source\` on an object says where it was taken from, so the user can go back there:
  \`paper:<library item id>#<page>\`, \`note:<note name>\`, \`ticket:<key>\`, \`file:<absolute path>\` or \`url:<address>\`,
  with \`data-source-label\` (shown to the user) and, for a region cut from a page, \`data-source-region="x,y,w,h"\`
  (fractions of the page). A live image's \`data-live\` is its source already. Keep these when you change an object;
  add them when you put something on a slide that came from somewhere.
- Builds: \`data-build="1"\`, \`"2"\`… on an object makes it appear on click while presenting, in that order (several
  with the same number appear together).
- Links to places in mille-X (followed while presenting): a link's \`href\` / \`data-go\` can be
  \`cite:<key>#page=7\`, \`note:<note name>\`, \`ticket:<key>\`, \`event:<id>\` or \`#slide-5\`.
- Theme variables are in \`<style id="theme">\` (\`:root\`: \`--bg\`, \`--fg\`, \`--muted\`, \`--accent\`, \`--font\`, \`--font-head\`).
- Layouts and slides: \`data-layout="title|content|two|section|picture"\` on a slide says which layout placed its
  placeholders, each a box with \`data-ph="title|sub|body|left|right|pic|caption"\` (keep them: changing the layout moves
  the ones still in their place). \`data-hidden\` on a slide skips it when presenting; \`data-section="Results"\` starts
  a named section at that slide. \`data-n\` is the slide's number (mille-X keeps it), shown by the footer.
- Footer and logo: \`<style id="mx-foot" data-show="number date text" data-date="2026-12-15" data-text="…"
  data-logo="assets/…" data-corner="tr">\`; mille-X makes the CSS inside it from those attributes, so change them.
- Speaker notes: \`<aside class="notes">\` in a slide, markdown like a text box (\`data-md\`, its source in the script).
- Snapshots: \`data-snap="tickets:doing|week|deadlines|note:<note>#<heading>|refs"\` on a markdown box says what it
  was made from, \`data-snap-at\` when; mille-X's ↻ Refresh makes it again (refs: the papers cited in the deck).
- \`<script id="mx-runtime">\` at the end is the presenter (keys, scaling, live images). Leave it last; you can add
  your own scripts before it.

Present: open it from mille-X (local server), or open index.html in a browser.
`

export const slugify = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'deck'

// ------------------------------------------------------------------------------------------------ files

/** Where exports (PDF, web page, video, handout) go: the current project's outputs\. */
export const outDir = (): string => D.outputsDir(D.currentProject().slug)
/** P10.7 · a presentation's folder: stage\<name>.deck, whichever project it's linked to. */
export const deckDir = (name: string): string => join(D.stageDir(), basename(name))
/** The projects a new presentation is linked to: the ones picked, else the current project. */
export const linkTo = (projects?: string[] | null): string[] => (projects?.length ? projects : [D.currentProject().slug])
export const indexOf = (name: string): string => join(deckDir(name), 'index.html')
/** What mille-X last wrote, so the watcher can ignore its own saves (and notice Claude's). */
export const lastWritten = new Map<string, string>()
/** 'saved' (name): a deck's index.html was written, here or outside (a running talk shows the change). */
export const deckEvents = new EventEmitter()

function newDeckFolder(title: string, slides: string[], projects?: string[] | null, theme?: string): string {
  const name = D.freeDeckName(`${slugify(title)}.deck`)
  mkdirSync(join(deckDir(name), 'assets'), { recursive: true })
  D.setDeckProjects(name, linkTo(projects))
  writeFileSync(join(deckDir(name), 'DECK.md'), DECK_MD)
  writeAtomic(indexOf(name), deckHtml(title, slides, theme))
  return name
}

/** P10.5.11 · next week's deck from this one: a copy (slides, theme, pictures, the projects it's linked to) with its
 *  date moved on to the next meeting on the same weekday (in its name, title, footer and slides); no tray, history,
 *  feedback or presented copies. The deck's date: the footer's, else one in its title or name, else when it was saved. */
export function copyForNextWeek(from: string, today = new Date()): string {
  const src = deckDir(from)
  const html = readFileSync(indexOf(from), 'utf8')
  const stem = basename(from, '.deck')
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1]?.trim() || stem
  const year = today.getFullYear()
  const foot = /<style id="mx-foot"[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"/.exec(html)?.[1]
  const last = foot ?? dayIn(title, year) ?? dayIn(stem, year) ?? dayIso(statSync(indexOf(from)).mtime)
  const next = nextWeekly(last, today)
  const short = fmtDay(next).replace(/ \d{4}$/, '')
  const shifted = shiftDates(stem, last, next)
  const name = D.freeDeckName(`${(shifted !== stem ? shifted : `${stem} ${short}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim()}.deck`)
  const newTitle = shiftDates(title, last, next) !== title ? shiftDates(title, last, next) : `${title} ${short}`
  mkdirSync(deckDir(name), { recursive: true })
  for (const f of ['assets', 'DECK.md', ...(html.includes('"tray/') ? ['tray'] : [])])
    if (existsSync(join(src, f))) cpSync(join(src, f), join(deckDir(name), f), { recursive: true })
  // every date written as the old meeting's moves on (the footer's too); a snapshot keeps the day it was taken (it's
  // still that old until refreshed)
  const asOf: string[] = []
  const masked = html.replace(/data-snap-at="[^"]*"/g, (m) => `data-snap-at="\u0000${asOf.push(m) - 1}"`)
  const out = shiftDates(masked, last, next).replace(/data-snap-at="\u0000(\d+)"/g, (_m, i: string) => asOf[Number(i)]).replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(newTitle)}</title>`)
  writeAtomic(indexOf(name), out)
  D.setDeckProjects(name, D.deckProjects(from))
  log('info', 'P10.5.11', `${from} → ${name} (${last} → ${next})`)
  return name
}

/** The most recently changed presentation (the one "New deck from last" copies). */
export const lastDeck = (): string | null => D.listDecks().sort((a, b) => b.updated.localeCompare(a.updated))[0]?.name ?? null

/** --selftest: a small deck with a build and a jump link (P10.9, P10.5.12–13). */
export function sampleDeck(): string {
  return newDeckFolder('Selftest deck', [
    titleSlide('Selftest deck', 'made by --selftest'),
    slide([textBox('<p>First point</p>', 120, 200, 1200, 120), textBox('<p>Appears on click</p>', 120, 400, 1200, 120).replace('<div class="box text"', '<div data-build="1" class="box text"'), textBox('<p><a data-go="#slide-1" href="#slide-1">back to the start</a></p>', 120, 700, 1200, 100)])
  ])
}

export function writeAtomic(p: string, s: string | Uint8Array): void {
  writeFileSync(p + '.tmp', s)
  renameSync(p + '.tmp', p)
}

/** P10.5.14 · what a picture looks like, as a short hash: its decoded pixels (and size), so a figure written again the
 *  same (a re-run, a sync touching the file) hashes the same; an SVG by its text without its metadata (dates). */
export function pictureHash(f: string): string {
  const buf = readFileSync(f)
  const h = createHash('sha1')
  const img = /\.svg$/i.test(f) ? null : nativeImage.createFromBuffer(buf)
  if (img && !img.isEmpty()) {
    const s = img.getSize()
    h.update(`${s.width}x${s.height}:`)
    h.update(img.toBitmap())
  } else h.update(buf.toString('utf8').replace(/<metadata[\s\S]*?<\/metadata>/gi, '').replace(/<!--[\s\S]*?-->/g, ''))
  return h.digest('hex').slice(0, 16)
}

// ------------------------------------------------------------------------------------------------ versions (P10.5.14, P10.6.10)

export const histDir = (name: string): string => join(deckDir(name), '.history')
/** the deck open in the editor (an autosave when mille-X quits) */
let openDeck: string | null = null

/** What a version is: an autosave (the state before a burst of editing), a commit (saved on purpose, with a message),
 *  the version changed outside that met unsaved edits, or the state before a Restore. Kept in .history\log.json
 *  ({ "<ts>": { kind, message } }); a version not in it is an autosave. */
export type VersionKind = 'auto' | 'commit' | 'outside' | 'restore'
export interface VersionInfo {
  ts: number
  size: number
  kind: VersionKind
  message?: string
}
const logOf = (name: string): string => join(histDir(name), 'log.json')
function readLog(name: string): Record<string, { kind: VersionKind; message?: string }> {
  try {
    return JSON.parse(readFileSync(logOf(name), 'utf8'))
  } catch {
    return {}
  }
}
function noteVersion(name: string, ts: number, kind: VersionKind, message?: string): void {
  if (kind === 'auto') return
  const log = readLog(name)
  log[ts] = message ? { kind, message } : { kind }
  writeAtomic(logOf(name), JSON.stringify(log, null, 1))
}
/** Copies the deck as it is now into .history\ (a fresh timestamp) and records what it is. */
function keepVersion(name: string, kind: VersionKind, message?: string): number {
  const dir = histDir(name)
  mkdirSync(dir, { recursive: true })
  let ts = Date.now()
  while (existsSync(join(dir, `${ts}.html`))) ts++
  copyFileSync(indexOf(name), join(dir, `${ts}.html`))
  noteVersion(name, ts, kind, message)
  // the last 100 autosaves are kept; commits and the rest always
  const log = readLog(name)
  const autos = readdirSync(dir).filter((f) => /^\d+\.html$/.test(f) && !log[f.slice(0, -5)]).sort()
  for (const f of autos.slice(0, Math.max(0, autos.length - 100))) rmSync(join(dir, f), { force: true })
  return ts
}
/** The newest version kept (any kind), if any. */
function newest(name: string): { ts: number; file: string } | null {
  const dir = histDir(name)
  if (!existsSync(dir)) return null
  const ts = readdirSync(dir).filter((f) => /^\d+\.html$/.test(f)).map((f) => +f.slice(0, -5)).sort((a, b) => b - a)[0]
  return ts ? { ts, file: join(dir, `${ts}.html`) } : null
}
/** The deck differs from its newest version (or has none). */
function changedSince(name: string): boolean {
  const n = newest(name)
  if (!existsSync(indexOf(name))) return false
  return !n || readFileSync(n.file, 'utf8') !== readFileSync(indexOf(name), 'utf8')
}
const dayOf = (ts: number): string => new Date(ts).toDateString()
/** P10.5.14 · autosaves are few: when the deck is closed, and once a day while it's edited, each only if it changed
 *  since the last version kept. Commits (with a message) are the versions that matter. */
export function autosave(name: string, why: 'close' | 'day'): void {
  try {
    if (why === 'day') {
      const n = newest(name)
      if (n && dayOf(n.ts) === dayOf(Date.now())) return
    }
    if (changedSince(name)) keepVersion(name, 'auto')
  } catch (e) {
    log('warn', 'P10.5.14', `autosave of ${name}: ${(e as Error).message}`)
  }
}
/** Before a restore overwrites the deck: what it replaces is kept. */
export function snapshot(name: string, kind: VersionKind = 'restore'): void {
  if (existsSync(indexOf(name)) && changedSince(name)) keepVersion(name, kind)
}
/** The versions, newest first. */
export function versions(name: string): VersionInfo[] {
  const dir = histDir(name)
  if (!existsSync(dir)) return []
  const log = readLog(name)
  return readdirSync(dir)
    .filter((f) => /^\d+\.html$/.test(f))
    .map((f) => {
      const ts = +f.slice(0, -5)
      return { ts, size: statSync(join(dir, f)).size, kind: log[ts]?.kind ?? 'auto', ...(log[ts]?.message ? { message: log[ts].message } : {}) }
    })
    .sort((a, b) => b.ts - a.ts)
}

/** A title slide (P10.5.11: data-layout="title", so the footer leaves it alone). */
const titleSlide = (title: string, sub: string): string =>
  slide([textBox(esc(title), 140, 380, 1640, 220, 'text title').replace('<div ', '<div data-ph="title" '), textBox(`<p class="muted">${esc(sub)}</p>`, 140, 620, 1640, 120, 'text').replace('<div ', '<div data-ph="sub" ')]).replace('<section class="slide"', '<section class="slide" data-layout="title"')

/** A first deck from a thread: a title slide and one slide per paper (title, authors, abstract). */
function deckFromThread(title: string, ids: string[], projects?: string[] | null): string {
  const items = ids.map((id) => D.allItems().find((i) => i.id === id)).filter(Boolean) as Item[]
  const slides = [titleSlide(title, `${D.currentProject().name} · ${new Date().toLocaleDateString()}`)]
  for (const it of items) {
    const who = `${(it.authors ?? []).slice(0, 3).join(', ')}${(it.authors?.length ?? 0) > 3 ? ' et al.' : ''}${it.year ? ` · ${it.year}` : ''}`
    slides.push(
      slide([
        textBox(esc(it.title), 120, 90, 1680, 170, 'text', 'font-size:60px;font-weight:700;line-height:1.15'),
        textBox(`<p class="muted">${esc(who)}</p>`, 120, 270, 1680, 70, 'text', 'font-size:34px'),
        textBox(`<p>${esc((it.abstract ?? '').slice(0, 600))}</p>`, 120, 380, 1680, 600, 'text', 'font-size:36px')
      ])
    )
  }
  return newDeckFolder(title, slides, projects)
}

// ------------------------------------------------------------------------------------------------ live and frozen images

/** A file under the code or research folder can be linked live: 'code:rom/fig.png'. Else null. */
export function liveRef(abs: string): string | null {
  const r = D.roots()
  for (const [k, base] of [['code', r.code], ['research', r.research]] as const) {
    if (!base) continue
    const rel = relative(base, abs)
    if (rel && !rel.startsWith('..') && !resolve(rel).startsWith('\\\\')) return `${k}:${rel.split(sep).join('/')}`
  }
  return null
}
export const liveSrc = (ref: string): string => {
  const [k, ...rest] = ref.split(':')
  return `/@live/${k}/${rest.join(':').split('/').map(encodeURIComponent).join('/')}`
}
export function liveFile(ref: string): string | null {
  const [k, ...rest] = ref.split(':')
  const r = D.roots()
  const base = k === 'code' ? r.code : k === 'research' ? r.research : null
  return base ? safeJoin(base, rest.join(':')) : null
}

/** P10.5.17 · the scripts in the code folder that name a figure's file (`savefig("err.png")`): what most likely made it,
 *  nearest the figure first. Source files only, skipping environments and build output; bounded so it stays quick. */
const SCRIPT_EXT = /\.(py|ipynb|m|jl|r|js|mjs|ts|sh|ps1|tex|cpp|c|f90|rs|go|java|scala|sql)$/i
const SKIP_DIR = /^(node_modules|\.git|\.venv|venv|env|__pycache__|dist|build|out|\.ipynb_checkpoints|\.millex|site-packages|\.mypy_cache|\.pytest_cache)$/i
export async function madeBy(ref: string): Promise<{ file: string; line: number; text: string }[]> {
  const fig = liveFile(ref)
  const root = D.roots().code
  if (!fig || !root) return []
  const name = basename(fig)
  const hits: { file: string; line: number; text: string; near: number }[] = []
  let seen = 0
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 7 || seen > 5000 || hits.length >= 6) return
    let list: Dirent[]
    try {
      list = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of list) {
      const p = join(dir, d.name)
      if (d.isDirectory()) {
        if (!SKIP_DIR.test(d.name)) await walk(p, depth + 1)
        continue
      }
      if (!SCRIPT_EXT.test(d.name)) continue
      seen++
      try {
        if ((await stat(p)).size > 1_000_000) continue
        const text = await readFile(p, 'utf8')
        const i = text.indexOf(name)
        if (i < 0) continue
        const line = text.slice(0, i).split('\n').length
        const near = relative(dirname(p), dirname(fig)).split(/[\\/]/).filter((x) => x && x !== '.').length
        hits.push({ file: p, line, text: (text.split('\n')[line - 1] ?? '').trim().slice(0, 160), near })
      } catch {
        // unreadable: skipped
      }
    }
  }
  await walk(root, 0)
  return hits.sort((a, b) => a.near - b.near).slice(0, 3).map(({ near: _n, ...h }) => h)
}

/** P10.5.10 · a live image whose file is gone shows its last good copy (data-good), in what's served and exported:
 *  never a missing picture. */
export function withGood(html: string): string {
  if (!html.includes('data-good=')) return html
  return html.replace(/<img\b[^>]*\bdata-live="([^"]+)"[^>]*>/g, (tag, ref: string) => {
    const good = /\bdata-good="([^"]+)"/.exec(tag)?.[1]
    const f = liveFile(ref)
    if (!good || (f && existsSync(f))) return tag
    return tag.replace(/\bsrc="[^"]*"/, `src="${good}"`)
  })
}

/** Where a live image's last good copy goes: one per link (assets/live/<hash>.<ext>), replaced when the file changes. */
const goodPath = (ref: string): string => `assets/live/${createHash('sha1').update(ref).digest('hex').slice(0, 12)}${extname(ref.split(':').slice(1).join(':')).toLowerCase() || '.png'}`

/** Each linked file: there or not, and when it changed (a few at a time, off the main thread's way). */
async function liveStat(refs: string[]): Promise<Record<string, { exists: boolean; mtime: number }>> {
  const out: Record<string, { exists: boolean; mtime: number }> = {}
  const todo = [...new Set(refs)]
  const one = async (): Promise<void> => {
    for (let ref = todo.shift(); ref !== undefined; ref = todo.shift()) {
      const f = liveFile(ref)
      try {
        const st = f ? await stat(f) : null
        out[ref] = st?.isFile() ? { exists: true, mtime: st.mtimeMs } : { exists: false, mtime: 0 }
      } catch {
        out[ref] = { exists: false, mtime: 0 }
      }
    }
  }
  await Promise.all([one(), one(), one(), one()])
  return out
}

/** Linked files of the open deck, watched one folder at a time; a change (a regenerated plot, a deletion) is told to
 *  the editor as 'deck:live'. Missing ones are looked at again now and then (their folder may be gone too). */
let liveWatch: { name: string; ws: FSWatcher[]; timer: ReturnType<typeof setInterval> | null } | null = null
function watchLive(name: string | null, refs: string[]): void {
  for (const w of liveWatch?.ws ?? []) w.close()
  if (liveWatch?.timer) clearInterval(liveWatch.timer)
  liveWatch = null
  if (!name || !refs.length) return
  const tell = async (rs: string[]): Promise<void> => {
    const st = await liveStat(rs)
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('deck:live', [name, st])
  }
  const byDir = new Map<string, Map<string, string>>()
  for (const ref of new Set(refs)) {
    const f = liveFile(ref)
    if (!f) continue
    const d = dirname(f)
    if (!byDir.has(d)) byDir.set(d, new Map())
    byDir.get(d)!.set(basename(f).toLowerCase(), ref)
  }
  const ws: FSWatcher[] = []
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  for (const [d, files] of byDir) {
    if (!existsSync(d)) continue
    try {
      ws.push(
        watch(d, (_ev, f) => {
          const ref = f ? files.get(String(f).toLowerCase()) : undefined
          if (!ref) return
          clearTimeout(timers.get(ref))
          // a script writing the plot fires several events: once it has settled
          timers.set(ref, setTimeout(() => void tell([ref]), 250))
        })
      )
    } catch (e) {
      log('warn', 'P10.5.10', `can't watch ${d}: ${(e as Error).message}`)
    }
  }
  const all = [...new Set(refs)]
  const timer = setInterval(() => void tell(all), 20_000)
  liveWatch = { name, ws, timer }
}

/** Files named `file` in the code and research folders (for Relink…): a bounded walk, skipping the usual heavy folders. */
async function findByName(file: string, limit = 12, budgetMs = 1500): Promise<string[]> {
  const want = file.toLowerCase()
  const r = D.roots()
  const out: string[] = []
  const end = Date.now() + budgetMs
  const queue = [r.code, r.research].filter(Boolean) as string[]
  const skip = /^(\.|node_modules$|__pycache__$|venv$|\.venv$|site-packages$|dist$|build$)/
  while (queue.length && out.length < limit && Date.now() < end) {
    const d = queue.shift()!
    let ents: import('node:fs').Dirent[] = []
    try {
      ents = await readdir(d, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of ents) {
      if (e.isDirectory()) {
        if (!skip.test(e.name)) queue.push(join(d, e.name))
      } else if (e.name.toLowerCase() === want) out.push(join(d, e.name))
    }
  }
  return out
}

export function copyIntoAssets(name: string, from: string | { bytes: Uint8Array; ext: string }): string {
  const dir = join(deckDir(name), 'assets')
  mkdirSync(dir, { recursive: true })
  const stem = typeof from === 'string' ? basename(from, extname(from)).replace(/[^\w.-]+/g, '-').slice(0, 40) : 'pasted'
  const ext = typeof from === 'string' ? extname(from).toLowerCase() || '.png' : `.${from.ext}`
  let file = `${stem}${ext}`
  for (let i = 2; existsSync(join(dir, file)); i++) file = `${stem}-${i}${ext}`
  if (typeof from === 'string') copyFileSync(from, join(dir, file))
  else writeFileSync(join(dir, file), from.bytes)
  return `assets/${file}`
}

// ------------------------------------------------------------------------------------------------ local server

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain'
}

function safeJoin(base: string, rel: string): string | null {
  const p = resolve(base, rel)
  return p === resolve(base) || p.startsWith(resolve(base) + sep) ? p : null
}

let origin: string | null = null
/** Set by the Stage video export while a recording runs (stage.ts). */
export let recordingDone: ((file: string) => void) | null = null
export const onRecordingDone = (f: ((file: string) => void) | null): void => {
  recordingDone = f
}
/** /d/<name>.deck/<rest…> (P10.7), or /d/<project>/<name>.deck/<rest…> (before): the deck's folder and the rest. */
function deckPath(parts: string[]): { dir: string; rest: string[] } | null {
  if (parts[0] !== 'd') return null
  const at = parts[1]?.endsWith('.deck') ? 1 : parts[2]?.endsWith('.deck') ? 2 : 0
  const dir = at ? safeJoin(D.stageDir(), parts[at]) : null
  return dir ? { dir, rest: parts.slice(at + 1) } : null
}

function serve(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://x')
  const parts = url.pathname.split('/').filter(Boolean).map((x) => decodeURIComponent(x))
  let file: string | null = null
  const r = D.roots()
  const dp = deckPath(parts)
  // P10.6.8 rehearsal timings from the presenter view: POST /d/<name>.deck/rehearsal.json (last 12 runs kept)
  // P10.6 video export: the recording window posts its .webm here; it lands in the current project's outputs\
  if (req.method === 'POST' && dp && dp.rest.join('/') === 'recording.webm') {
    const dir = dp.dir
    if (!existsSync(dir)) {
      res.writeHead(400)
      return void res.end()
    }
    const cut = (url.searchParams.get('cut') ?? '').replace(/[<>:"/\\|?*]/g, '').slice(0, 40)
    mkdirSync(outDir(), { recursive: true })
    const out = join(outDir(), `${basename(dir, '.deck')}${cut && cut !== 'Full' ? ` (${cut})` : ''}.webm`)
    const ws = createWriteStream(out + '.part')
    req.pipe(ws)
    ws.on('finish', () => {
      renameSync(out + '.part', out)
      recordingDone?.(out)
      res.writeHead(204, { 'access-control-allow-origin': '*' })
      res.end()
    })
    ws.on('error', () => {
      res.writeHead(500)
      res.end()
    })
    return
  }
  if (req.method === 'POST' && dp && dp.rest.join('/') === 'rehearsal.json') {
    const dir = dp.dir
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      try {
        if (!existsSync(dir) || body.length > 200_000) throw new Error('bad')
        const run = JSON.parse(body) as { at?: string; cut?: string; beats?: Record<string, number> }
        const f = join(dir, 'rehearsal.json')
        const all = existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as { runs: unknown[] }) : { runs: [] }
        all.runs = [...(all.runs ?? []), { at: run.at ?? new Date().toISOString(), cut: run.cut ?? 'Full', beats: run.beats ?? {} }].slice(-12)
        writeAtomic(f, JSON.stringify(all, null, 1))
        res.writeHead(204, { 'access-control-allow-origin': '*' })
        res.end()
      } catch {
        res.writeHead(400)
        res.end()
      }
    })
    return
  }
  if (parts[0] === '@stage') {
    // the Stage player and editor layer (P10.6), served from mille-X itself
    const body = stageAsset(parts[1] ?? '')
    if (body == null) {
      res.writeHead(404)
      return void res.end()
    }
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' })
    return void res.end(body)
  }
  if (parts[0] === '@live' && parts[1] === 'code' && r.code) file = safeJoin(r.code, parts.slice(2).join('/'))
  else if (parts[0] === '@live' && parts[1] === 'research') file = safeJoin(r.research, parts.slice(2).join('/'))
  else if (dp) file = safeJoin(dp.dir, dp.rest.join('/') || 'index.html')
  if (!file || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain' })
    return void res.end('Not found')
  }
  const st = statSync(file)
  if (dp && basename(file) === 'index.html' && req.method !== 'HEAD') {
    res.writeHead(200, { 'content-type': MIME['.html'], 'last-modified': st.mtime.toUTCString(), 'cache-control': 'no-store', 'access-control-allow-origin': '*' })
    return void res.end(withRuntime(withGood(readFileSync(file, 'utf8'))))
  }
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'last-modified': st.mtime.toUTCString(),
    'cache-control': 'no-store',
    'access-control-allow-origin': '*'
  })
  if (req.method === 'HEAD') return void res.end()
  res.end(readFileSync(file))
}

export async function ensureServer(): Promise<string> {
  if (origin) return origin
  const server = createServer(serve)
  const tryPort = (port: number): Promise<number> =>
    new Promise((ok, fail) => {
      server.once('error', fail)
      server.listen(port, '127.0.0.1', () => ok((server.address() as { port: number }).port))
    })
  let port = 0
  for (const p of [4880, 4881, 4882, 0]) {
    try {
      port = await tryPort(p)
      break
    } catch {
      /* in use: next */
    }
  }
  origin = `http://127.0.0.1:${port}`
  log('info', 'P10', `decks served at ${origin}`)
  return origin
}
export const deckUrl = (name: string): string => `${origin}/d/${encodeURIComponent(basename(name))}/`

// ------------------------------------------------------------------------------------------------ export

/** Every image the deck uses, inlined as data: URIs (live images as they are now): one file that works anywhere. */
export function selfContained(name: string, dir = deckDir(name)): string {
  const html = withRuntime(withGood(readFileSync(join(dir, 'index.html'), 'utf8')))
  const toData = (src: string): string | null => {
    let file: string | null = null
    if (src.startsWith('/@live/')) {
      const [, , k, ...rest] = src.split('?')[0].split('/')
      file = liveFile(`${k}:${rest.map(decodeURIComponent).join('/')}`)
    } else if (!/^(https?:|data:|\/\/)/.test(src)) file = safeJoin(dir, decodeURIComponent(src.split('?')[0]))
    if (!file || !existsSync(file)) return null
    return `data:${MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'};base64,${readFileSync(file).toString('base64')}`
  }
  const katex = katexInline(dir)
  return html
    .replace(/<link\b[^>]*\bid="mx-katex"[^>]*>/, (m) => (katex ? `<style id="mx-katex">${katex}</style>` : m))
    .replace(/(\ssrc=")([^"]+)(")/g, (m, a: string, src: string, b: string) => {
      const d = toData(src)
      return d ? a + d + b : m
    })
    .replace(/url\((['"]?)(assets\/[^)'"]+)\1\)/g, (m, q: string, src: string) => {
      const d = toData(src)
      return d ? `url(${q}${d}${q})` : m
    })
}

/** Decks made before a convention existed: DECK.md learns it (each missing part is added at the end). */
export function ensureGuide(name: string): void {
  const guide = join(deckDir(name), 'DECK.md')
  let was = existsSync(guide) ? readFileSync(guide, 'utf8') : ''
  if (!was) return writeAtomic(guide, DECK_MD)
  const parts: [string, string][] = [['data-md', 'Markdown text boxes'], ['mx-shape', 'Shapes and lines'], ['object-view-box', 'Cropped images'], ['data-source', 'Where things came from'], ['data-build', 'Builds'], ['data-go', 'Links to places'], ['data-layout', 'Layouts and slides'], ['mx-foot', 'Footer and logo'], ['aside class="notes"', 'Speaker notes'], ['data-snap', 'Snapshots']]
  let changed = false
  for (const [marker, start] of parts) {
    const part = DECK_MD.split('\n- ').find((p) => p.startsWith(start))
    if (was.includes(marker) || !part) continue
    was = `${was.trimEnd()}\n\n- ${part.trimEnd()}\n`
    changed = true
  }
  if (changed) writeAtomic(guide, was)
}

/** P10.5.5 · KaTeX's stylesheet and fonts in the deck (assets/katex/), so its maths shows offline and anywhere the
 *  folder goes. Copied once; the deck links it as <link id="mx-katex">. */
export function ensureKatex(name: string): void {
  ensureGuide(name)
  const to = join(deckDir(name), 'assets', 'katex')
  if (existsSync(join(to, 'katex.min.css'))) return
  const from = dirname(require.resolve('katex/dist/katex.min.css'))
  mkdirSync(join(to, 'fonts'), { recursive: true })
  for (const f of readdirSync(join(from, 'fonts'))) if (f.endsWith('.woff2')) copyFileSync(join(from, 'fonts', f), join(to, 'fonts', f))
  // (only the woff2 fonts are copied: every browser that shows the deck reads them)
  const css = readFileSync(join(from, 'katex.min.css'), 'utf8').replace(/(src:url\(fonts\/[\w-]+\.woff2\) format\("woff2"\))[^;}]*/g, '$1')
  writeAtomic(join(to, 'katex.min.css'), css)
}

/** The deck's KaTeX stylesheet with its fonts inside (woff2 only), for the single-file export. */
function katexInline(dir: string): string | null {
  const css = join(dir, 'assets', 'katex', 'katex.min.css')
  if (!existsSync(css)) return null
  return readFileSync(css, 'utf8').replace(/src:url\(fonts\/([\w-]+)\.woff2\)[^;}]*/g, (m, f: string) => {
    const p = join(dir, 'assets', 'katex', 'fonts', `${f}.woff2`)
    return existsSync(p) ? `src:url(data:font/woff2;base64,${readFileSync(p).toString('base64')}) format("woff2")` : m
  })
}

/** The deck's own folders that a copy of it leaves out: its history and its presented copies. */
export const notCopied = (src: string): boolean => !/[\\/]\.(history|presented)([\\/]|$)/.test(src)

/** Live images frozen: each file copied into out\assets\ and linked there (the link kept as data-origin). */
export function freezeLive(html: string, out: string): string {
  return withGood(html).replace(/<img\b[^>]*\bdata-live="([^"]+)"[^>]*>/g, (tag, ref: string) => {
    const file = liveFile(ref)
    if (!file || !existsSync(file)) return tag.replace(/\bdata-live="/, 'data-origin="')
    const dir = join(out, 'assets')
    mkdirSync(dir, { recursive: true })
    let f = basename(file)
    for (let i = 2; existsSync(join(dir, f)); i++) f = `${basename(file, extname(file))}-${i}${extname(file)}`
    copyFileSync(file, join(dir, f))
    return tag.replace(/\bsrc="[^"]*"/, `src="assets/${f}"`).replace(/\bdata-live="/, 'data-origin="')
  })
}

/** A copy of the deck folder where live images are frozen into assets\ (the link kept as data-origin). */
function exportFolder(name: string, dest: string): string {
  const out = join(dest, basename(name))
  cpSync(deckDir(name), out, { recursive: true, filter: notCopied })
  writeFileSync(join(out, 'index.html'), withRuntime(freezeLive(readFileSync(join(out, 'index.html'), 'utf8'), out)))
  return out
}

/** A PDF of the deck (or of a presented copy, `dir`), one slide a page, in the current project's outputs\. */
export async function exportPdf(name: string, dir = deckDir(name), as = basename(name, '.deck')): Promise<string> {
  const html = join(outDir(), `${as} (print).html`)
  writeFileSync(html, selfContained(name, dir))
  const w = new BrowserWindow({ show: false, width: 1920, height: 1080, webPreferences: { sandbox: true } })
  try {
    await w.loadFile(html)
    await new Promise((r) => setTimeout(r, 600))
    const pdf = await w.webContents.printToPDF({ printBackground: true, pageSize: { width: 20, height: 11.25 }, margins: { top: 0, bottom: 0, left: 0, right: 0 } })
    const out = join(outDir(), `${as}.pdf`)
    writeFileSync(out, pdf)
    return out
  } finally {
    w.destroy()
    rmSync(html, { force: true })
  }
}

// ------------------------------------------------------------------------------------------------ PowerPoint import

const unxml = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const attr = (xml: string, tag: string, a: string): string | undefined => new RegExp(`<${tag}\\b[^>]*\\b${a}="([^"]*)"`).exec(xml)?.[1]
function rels(zip: Map<string, { read: () => Buffer }>, part: string): Map<string, string> {
  const p = `${dirname(part)}/_rels/${basename(part)}.rels`
  const m = new Map<string, string>()
  const xml = zip.get(p)?.read().toString('utf8') ?? ''
  for (const r of xml.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g)) m.set(r[1], r[2])
  for (const r of xml.matchAll(/<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bId="([^"]+)"/g)) m.set(r[2], r[1])
  return m
}
const partPath = (from: string, target: string): string => {
  const segs = [...dirname(from).split('/'), ...target.split('/')]
  const out: string[] = []
  for (const s of segs) s === '..' ? out.pop() : s && s !== '.' && out.push(s)
  return out.join('/')
}

/** Text of one shape (a:p paragraphs and a:r runs) as HTML; the first run's size, for the box. */
function shapeText(sp: string, ptToPx: number): { html: string; size?: number; align?: string; color?: string } {
  let size: number | undefined
  let align: string | undefined
  let color: string | undefined
  const paras: string[] = []
  let bullets = 0
  for (const pm of sp.matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p\s[^>]*>([\s\S]*?)<\/a:p>/g)) {
    const p = pm[0]
    align ??= { ctr: 'center', r: 'right', just: 'justify' }[attr(p, 'a:pPr', 'algn') ?? ''] ?? undefined
    let html = ''
    for (const rm of p.matchAll(/<a:r>([\s\S]*?)<\/a:r>|<a:fld\b[\s\S]*?<\/a:fld>/g)) {
      const r = rm[0]
      const t = [...r.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((x) => unxml(x[1])).join('')
      if (!t) continue
      const rpr = /<a:rPr\b[^>]*>/.exec(r)?.[0] ?? ''
      const sz = /\bsz="(\d+)"/.exec(rpr)?.[1]
      if (sz && size === undefined) size = Math.round((Number(sz) / 100) * ptToPx)
      const c = /<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(r)?.[1]
      if (c && !color) color = `#${c}`
      let s = esc(t)
      if (/\bb="1"/.test(rpr)) s = `<b>${s}</b>`
      if (/\bi="1"/.test(rpr)) s = `<i>${s}</i>`
      html += s
    }
    if (/<a:br\/>/.test(p) && !html) html = '<br>'
    const bullet = /<a:buChar\b/.test(p) || (/\blvl="\d"/.test(p) && !/<a:buNone\/>/.test(p))
    if (bullet) bullets++
    paras.push(html ? (bullet ? `<li>${html}</li>` : `<p>${html}</p>`) : '')
  }
  const body = paras.filter(Boolean).join('')
  return { html: bullets ? body.replace(/(<li>[\s\S]*<\/li>)/, '<ul>$1</ul>') : body, size, align, color }
}

function importPptx(file: string, projects?: string[] | null): string {
  const zip = readZip(readFileSync(file))
  const read = (p: string): string => zip.get(p)?.read().toString('utf8') ?? ''
  const pres = read('ppt/presentation.xml')
  const cx = Number(attr(pres, 'p:sldSz', 'cx') ?? 12192000)
  const k = 1920 / cx // EMU → px
  const ptToPx = 1920 / (cx / 12700)
  const presRels = rels(zip, 'ppt/presentation.xml')
  const order = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => partPath('ppt/presentation.xml', presRels.get(m[1]) ?? '')).filter((p) => zip.has(p))
  const title = basename(file, extname(file))
  const name = newDeckFolder(title, [], projects)
  const slides: string[] = []
  const px = (v: string | undefined): number => Math.round(Number(v ?? 0) * k)

  for (const part of order) {
    const xml = read(part)
    const r = rels(zip, part)
    const layoutPart = [...r.values()].map((t) => partPath(part, t)).find((t) => t.includes('slideLayout'))
    const layout = layoutPart ? read(layoutPart) : ''
    const masterPart = layoutPart ? [...rels(zip, layoutPart).values()].map((t) => partPath(layoutPart, t)).find((t) => t.includes('slideMaster')) : undefined
    const master = masterPart ? read(masterPart) : ''
    // Placeholders without a position take it from the layout, then the master.
    const phPos = (ph: string): RegExpExecArray | null => {
      const type = /\btype="(\w+)"/.exec(ph)?.[1]
      const idx = /\bidx="(\d+)"/.exec(ph)?.[1]
      for (const src of [layout, master]) {
        for (const sp of src.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
          const p2 = /<p:ph\b[^>]*>/.exec(sp[0])?.[0]
          if (!p2) continue
          const same = (type && /\btype="(\w+)"/.exec(p2)?.[1] === type) || (idx && /\bidx="(\d+)"/.exec(p2)?.[1] === idx)
          const off = same ? /<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sp[0]) : null
          if (off) return off
        }
      }
      return null
    }
    const boxes: string[] = []
    const bg = /<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(xml)?.[1]
    for (const m of xml.matchAll(/<p:(sp|pic)\b[\s\S]*?<\/p:\1>/g)) {
      const el = m[0]
      const ph = /<p:ph\b[^>]*>/.exec(el)?.[0]
      const pos = /<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(el) ?? (ph ? phPos(ph) : null)
      if (!pos) continue
      const [l, t, w, h] = [px(pos[1]), px(pos[2]), px(pos[3]), px(pos[4])]
      if (m[1] === 'pic') {
        const rid = /<a:blip\b[^>]*\br:embed="([^"]+)"/.exec(el)?.[1]
        const media = rid && r.get(rid) ? partPath(part, r.get(rid)!) : null
        const entry = media ? zip.get(media) : undefined
        if (!entry) continue
        const src = copyIntoAssets(name, { bytes: entry.read(), ext: extname(media!).slice(1).toLowerCase() || 'png' })
        boxes.push(`  <img class="box" data-id="${nid('b')}" src="${src}" alt="" style="left:${l}px;top:${t}px;width:${w}px;height:${h}px">`)
      } else {
        const tx = shapeText(el, ptToPx)
        if (!tx.html) continue
        const isTitle = !!ph && /type="(title|ctrTitle)"/.test(ph)
        const size = tx.size ?? (isTitle ? 64 : 34)
        const style = `font-size:${size}px;${isTitle ? 'font-weight:700;line-height:1.1;' : ''}${tx.align ? `text-align:${tx.align};` : ''}${tx.color ? `color:${tx.color};` : ''}`
        boxes.push(textBox(tx.html, l, t, w, h, 'text', style))
      }
    }
    slides.push(slide(boxes, bg ? `background:#${bg}` : ''))
  }
  writeAtomic(indexOf(name), deckHtml(title, slides.length ? slides : [titleSlide(title, '')]))
  return name
}

// ------------------------------------------------------------------------------------------------ IPC

let watcher: { name: string; w: FSWatcher } | null = null

export function registerDecks(): void {
  // P10.7: a presentation is shared between projects: move the old ones in, then list and link them
  try {
    if (readConfig().roots) D.migrateDecks()
  } catch (e) {
    log('warn', 'P10.7', `moving presentations into stage failed: ${(e as Error).message}`)
  }
  ipcMain.handle('deck:projects', (_e, name: string) => D.deckProjects(name))
  ipcMain.handle('deck:setProjects', (_e, name: string, projects: string[]) => {
    const r = D.setDeckProjects(name, projects)
    broadcast()
    return r
  })
  ipcMain.handle('deck:new', (_e, title: string, projects?: string[]) => {
    const n = newDeckFolder(title, [titleSlide(title, D.currentProject().name), slide([textBox('<p>Click to edit</p>', 120, 100, 1680, 160, 'text', 'font-size:60px;font-weight:700')])], projects)
    broadcast()
    return n
  })
  ipcMain.handle('deck:fromLast', (_e, from?: string) => {
    const f = from ?? lastDeck()
    if (!f) throw new Error('No presentation yet to copy')
    const n = copyForNextWeek(f)
    broadcast()
    return n
  })
  ipcMain.handle('deck:last', () => lastDeck())
  ipcMain.handle('deck:fromThread', (_e, title: string, ids: string[], projects?: string[]) => {
    const n = deckFromThread(title, ids, projects)
    broadcast()
    return n
  })
  ipcMain.handle('deck:read', async (_e, name: string) => {
    await ensureServer()
    const html = readFileSync(indexOf(name), 'utf8')
    return { html, base: deckUrl(name), origin, dir: deckDir(name) }
  })
  ipcMain.handle('deck:write', (_e, name: string, html: string, o?: { snapshot?: boolean }) => {
    // P10.5.14: before a restore, what it replaces is kept; otherwise a version a day at most (and one on close)
    if (!existsSync(deckDir(name))) return // renamed or deleted meanwhile: never bring the old folder back
    if (o?.snapshot) snapshot(name)
    lastWritten.set(name, html)
    writeAtomic(indexOf(name), html)
    if (!o?.snapshot) autosave(name, 'day')
    deckEvents.emit('saved', name)
  })
  // P10.5.14: a change made outside while edits here weren't saved yet: theirs is kept as a version, ours is written
  ipcMain.handle('deck:keepOutside', (_e, name: string) => {
    return keepVersion(name, 'outside')
  })
  // P10.5.10 live images: checked in the background, then watched; the last good copy kept in the deck
  ipcMain.handle('deck:ensureKatex', (_e, name: string) => ensureKatex(name))
  ipcMain.handle('deck:liveStat', (_e, refs: string[]) => liveStat(refs))
  ipcMain.handle('deck:liveWatch', (_e, name: string | null, refs: string[]) => watchLive(name, refs))
  ipcMain.handle('deck:pictureHash', (_e, ref: string) => {
    const f = liveFile(ref)
    return f && existsSync(f) ? pictureHash(f) : null
  })
  ipcMain.handle('deck:keepGood', async (_e, name: string, ref: string, mtime: number) => {
    const f = liveFile(ref)
    if (!f) return null
    try {
      const st = await stat(f)
      if (Math.abs(st.mtimeMs - mtime) > 1) return null // changed again since it was shown: the next load keeps it
      const rel = goodPath(ref)
      const to = join(deckDir(name), rel)
      mkdirSync(dirname(to), { recursive: true })
      await copyFile(f, to + '.tmp')
      await rename(to + '.tmp', to)
      return { good: rel, mtime: st.mtimeMs, hash: pictureHash(to) }
    } catch {
      return null
    }
  })
  ipcMain.handle('deck:findByName', (_e, file: string) => findByName(file))
  // Freeze a missing live image as it was last seen: its good copy becomes an asset of its own
  ipcMain.handle('deck:freezeGood', (_e, name: string, good: string) => {
    const f = safeJoin(deckDir(name), good)
    if (!f || !existsSync(f)) throw new Error('There is no copy of it to keep')
    return { src: copyIntoAssets(name, f) }
  })
  // P10.5.4 pasting into another deck: its frozen images (and good copies) come along
  ipcMain.handle('deck:copyAsset', (_e, from: string, src: string, to: string) => {
    if (from === to || /^(https?:|data:|\/)/.test(src)) return src
    const f = safeJoin(deckDir(from), decodeURIComponent(src.split('?')[0]))
    if (!f || !existsSync(f)) return src
    if (src.startsWith('assets/live/')) {
      const dest = join(deckDir(to), src)
      mkdirSync(dirname(dest), { recursive: true })
      if (!existsSync(dest)) copyFileSync(f, dest)
      return src
    }
    return copyIntoAssets(to, f)
  })
  // P10.5.4 what the clipboard holds (text, HTML, an image), for paste as a command
  ipcMain.handle('deck:clipboardRead', async () => {
    let image: Uint8Array | null = null
    let html = ''
    for (const it of await clipboard.read().catch(() => [])) {
      if (!image && it.types.includes('image/png')) image = new Uint8Array(await ((await it.getType('image/png')) as Blob).arrayBuffer())
      // hidden test runs keep a private text clipboard (quiet.ts), so the user's real HTML isn't read either
      if (!html && !quiet && it.types.includes('text/html')) html = await ((await it.getType('text/html')) as Blob).text()
    }
    return { text: await clipboard.readText(), html, image }
  })
  // An image for the deck: live (a link to the file) when it's in the code or research folder and `live` is asked
  // for; otherwise frozen (copied into assets\).
  ipcMain.handle('deck:image', (_e, name: string, from: { path?: string; bytes?: Uint8Array; ext?: string }, live: boolean) => {
    if (from.path) {
      const ref = live ? liveRef(from.path) : null
      if (ref) return { src: liveSrc(ref), live: ref }
      return { src: copyIntoAssets(name, from.path), origin: liveRef(from.path) ?? undefined, frozeOutside: live }
    }
    return { src: copyIntoAssets(name, { bytes: from.bytes!, ext: from.ext ?? 'png' }) }
  })
  ipcMain.handle('deck:freeze', (_e, name: string, ref: string) => {
    const f = liveFile(ref)
    if (!f || !existsSync(f)) throw new Error('The linked file is gone')
    return { src: copyIntoAssets(name, f) }
  })
  ipcMain.handle('deck:unfreeze', (_e, ref: string) => ({ src: liveSrc(ref), live: ref }))
  ipcMain.handle('deck:url', async (_e, name: string) => {
    await ensureServer()
    return deckUrl(name)
  })
  ipcMain.handle('deck:exportHtml', (_e, name: string) => {
    const out = join(outDir(), `${basename(name, '.deck')}.html`)
    writeFileSync(out, selfContained(name))
    shell.showItemInFolder(out)
    broadcast()
    return out
  })
  ipcMain.handle('deck:exportFolder', async (_e, name: string) => {
    const r = await dialog.showOpenDialog({ title: 'Export the deck folder to…', properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const out = exportFolder(name, r.filePaths[0])
    shell.showItemInFolder(join(out, 'index.html'))
    return out
  })
  ipcMain.handle('deck:pdf', async (_e, name: string) => {
    const out = await exportPdf(name)
    shell.showItemInFolder(out)
    broadcast()
    return out
  })
  // Import a .pptx: the given file (e.g. dropped), or one picked in a dialog.
  ipcMain.handle('deck:importPptx', async (_e, path?: string, projects?: string[]) => {
    let file = path
    if (!file) {
      const r = await dialog.showOpenDialog({ title: 'Import a PowerPoint deck', filters: [{ name: 'PowerPoint', extensions: ['pptx'] }], properties: ['openFile'] })
      if (r.canceled || !r.filePaths[0]) return null
      file = r.filePaths[0]
    }
    const n = importPptx(file, projects)
    broadcast()
    log('info', 'P10', `imported ${basename(file)} → ${n}`)
    return n
  })
  ipcMain.handle('deck:folder', (_e, name: string) => shell.openPath(deckDir(name)))
  ipcMain.handle('deck:guide', (_e, name: string) => ensureGuide(name))
  // P10.5.14 · history: the versions (newest first), one of them (ts 0: the deck as it is now), and a commit
  // P10.5.17 · sources: a live ref's file, and the scripts that name it
  ipcMain.handle('deck:liveFile', (_e, ref: string) => liveFile(ref))
  ipcMain.handle('deck:madeBy', (_e, ref: string) => madeBy(ref))
  ipcMain.handle('deck:history', (_e, name: string) => versions(name))
  ipcMain.handle('deck:historyRead', (_e, name: string, ts: number) => readFileSync(ts ? join(histDir(name), `${Math.floor(ts)}.html`) : indexOf(name), 'utf8'))
  ipcMain.handle('deck:commit', (_e, name: string, message: string) => keepVersion(name, 'commit', message.trim().slice(0, 300) || 'Commit'))
  ipcMain.handle('deck:pickImage', async () => {
    const r = await dialog.showOpenDialog({ title: 'Add an image', defaultPath: D.roots().code, filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'] }], properties: ['openFile'] })
    return r.canceled ? null : r.filePaths[0] ?? null
  })
  // Watch the open deck: a change that isn't mille-X's own save (Claude Code, VS Code…) reloads the editor.
  // P10.5.14: the editor closed (after its last write): an autosave if it changed; and when mille-X quits with it open
  ipcMain.handle('deck:closed', (_e, name: string) => {
    if (openDeck === name) openDeck = null
    if (!existsSync(indexOf(name))) return
    autosave(name, 'close')
  })
  app.on('will-quit', () => {
    if (openDeck) autosave(openDeck, 'close')
  })
  // Rename a presentation: its folder (history, tray, presented copies go with it) and its <title>
  ipcMain.handle('deck:rename', async (_e, name: string, title: string) => {
    const clean = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80)
    if (!clean) throw new Error('A presentation needs a name')
    const to = `${clean}.deck`
    if (to === basename(name)) return name
    if (existsSync(deckDir(to)) && to.toLowerCase() !== basename(name).toLowerCase()) throw new Error(`There's already a presentation called “${clean}”`)
    // the folder can't be renamed while it's watched (or while OneDrive holds it for a moment)
    if (watcher && basename(watcher.name) === basename(name)) {
      watcher.w.close()
      watcher = null
    }
    for (let i = 0; ; i++) {
      try {
        renameSync(deckDir(name), deckDir(to))
        break
      } catch (e) {
        if (i >= 5) throw new Error(`Couldn't rename it: ${(e as Error).message}`)
        await new Promise((r) => setTimeout(r, 200))
      }
    }
    if (openDeck === name) openDeck = to
    try {
      const html = readFileSync(indexOf(to), 'utf8').replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(clean)}</title>`)
      writeAtomic(indexOf(to), html)
      lastWritten.set(to, html)
    } catch {
      /* a Stage talk or no index yet: the folder's name is enough */
    }
    log('info', 'P10.7', `renamed ${name} → ${to}`)
    broadcast()
    return to
  })
  ipcMain.handle('deck:watch', (_e, name: string | null) => {
    if (name) openDeck = name
    watcher?.w.close()
    watcher = null
    if (!name || !existsSync(deckDir(name))) return
    let t: ReturnType<typeof setTimeout> | null = null
    const w = watch(deckDir(name), (_ev, f) => {
      if (f !== 'index.html') return
      if (t) clearTimeout(t)
      t = setTimeout(() => {
        try {
          const now = readFileSync(indexOf(name), 'utf8')
          if (now === lastWritten.get(name)) return
          lastWritten.set(name, now)
          for (const win of BrowserWindow.getAllWindows()) win.webContents.send('deck:changed', name)
          deckEvents.emit('saved', name)
        } catch {
          /* mid-write */
        }
      }, 150)
    })
    watcher = { name, w }
  })
}

