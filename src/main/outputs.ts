// P10 · Outputs: web pages from notes, slide decks from threads, PDFs (printToPDF). Files go in projects\<slug>\outputs\.
// Maths is rendered as MathML (KaTeX), which Chromium displays natively, so outputs work offline with no CSS bundle.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { quiet } from './quiet'
import katex from 'katex'
import type { Item } from '@shared/types'
import { readMathBlock } from '@shared/mathBlock'
import { isDelimiter, parseTable } from '@shared/tables'
import * as D from './data'
import { broadcast } from './ipc-data'
import { log } from './logger'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
// P5.6 LaTeX macros: read once per export (not once per equation); KaTeX writes into the object, so hand out copies.
let macroCache = { at: 0, m: {} as Record<string, string> }
const macros = (): Record<string, string> => {
  if (Date.now() - macroCache.at > 2000) macroCache = { at: Date.now(), m: D.currentMacros() }
  return { ...macroCache.m }
}
const math = (tex: string, display: boolean): string => {
  try {
    return katex.renderToString(tex, { output: 'mathml', displayMode: display, throwOnError: false, macros: macros() })
  } catch {
    return `<code>${esc(tex)}</code>`
  }
}

function inline(s: string, items: Item[]): string {
  return esc(s)
    .replace(/\$([^$\n]+)\$/g, (_, t) => math(t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'), false))
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\s][^*]*)\*/g, '<strong>$1</strong>') // *x* is bold in mille-X notes; _x_ is italic
    .replace(/(?<![\w/])_([^_\s][^_\n]*?)_(?![\w/])/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\[\[([^\]]+)\]\]/g, '<span class="wl">$1</span>')
    .replace(/@([a-z][\w-]*\d{2,4}[\w-]*)/gi, (m, k) => {
      const it = items.find((i) => i.key === k)
      return it ? `<span class="cite" title="${esc(it.title)}">(${esc(authorYear(it))})</span>` : m
    })
}

export function authorYear(it: Item): string {
  const last = (a: string): string => (a.includes(',') ? a.split(',')[0] : a.trim().split(/\s+/).pop() ?? a)
  const who = it.authors.length > 2 ? `${last(it.authors[0])} et al.` : it.authors.map(last).join(' & ') || it.site || ''
  return `${who}${it.year ? ` ${it.year}` : ''}`
}

export function apa(it: Item): string {
  const names = it.authors.slice(0, 20).map((a) => {
    const p = a.includes(',') ? a.split(',').map((x) => x.trim()) : [a.trim().split(/\s+/).pop() ?? a, a.trim().split(/\s+/).slice(0, -1).join(' ')]
    return `${p[0]}, ${(p[1] ?? '').split(/[\s-]+/).filter(Boolean).map((n) => n[0] + '.').join(' ')}`.trim()
  })
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : names[0] ?? it.site ?? ''
  const venue = it.venue && it.venue !== 'arXiv' ? it.venue : it.arxiv ? `arXiv:${it.arxiv}` : ''
  return `${who} (${it.year ?? 'n.d.'}). ${it.title}.${venue ? ` ${venue}.` : ''}${it.doi ? ` https://doi.org/${it.doi}` : it.url ? ` ${it.url}` : ''}`
}

export function mdToHtml(md: string, items: Item[]): string {
  const lines = md.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!l.trim()) continue
    if (l.startsWith('```')) {
      const body: string[] = []
      while (i + 1 < lines.length && !lines[i + 1].startsWith('```')) body.push(lines[++i])
      i++
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`)
    } else if (l.trim().startsWith('$$')) {
      const m = readMathBlock(lines, i)
      if (m) {
        out.push(`<div class="math">${math(m.tex, true)}</div>`)
        i = m.end
      } else out.push(`<p class="math-err">Maths block opened with $$ but never closed: add a $$ line after the maths.</p>`)
    } else if (/^#{1,4}\s/.test(l)) {
      const n = l.match(/^#+/)![0].length
      out.push(`<h${n}>${inline(l.replace(/^#+\s*/, ''), items)}</h${n}>`)
    } else if (l.startsWith('>')) {
      const clip = /^>\s?\[!(clip|claude)\]\s*(.*)/i.exec(l)
      const body: string[] = clip ? [] : [l.replace(/^>\s?/, '')]
      while (lines[i + 1]?.startsWith('>')) body.push(lines[++i].replace(/^>\s?/, ''))
      out.push(clip ? `<blockquote class="clip">${inline(body.join(' '), items)}<footer>${inline(clip[2], items)}</footer></blockquote>` : `<blockquote>${inline(body.join(' '), items)}</blockquote>`)
    } else if (l.trim().startsWith('|') && isDelimiter(lines[i + 1] ?? '')) {
      // P5.15 pipe tables (P10.8: a note's table put on a slide)
      const body = [l]
      while (lines[i + 1]?.trim().startsWith('|') || /^\s*<!--\s*table:/.test(lines[i + 1] ?? '')) body.push(lines[++i])
      const t = parseTable(body.filter((x) => x.trim().startsWith('|')).join('\n'))
      if (t) {
        const head = t.meta.header !== 'off'
        const al = (c: number): string => (t.align[c] === 'r' ? ' style="text-align:right"' : t.align[c] === 'c' ? ' style="text-align:center"' : '')
        out.push(`<table>${t.rows.map((r, ri) => `<tr>${r.map((c, ci) => `<${head && ri === 0 ? 'th' : 'td'}${al(ci)}>${inline(c, items)}</${head && ri === 0 ? 'th' : 'td'}>`).join('')}</tr>`).join('')}</table>`)
      }
    } else if (/^\s*([-*]|\d+\.)\s/.test(l)) {
      const ordered = /^\s*\d+\./.test(l)
      const its = [l]
      while (lines[i + 1] && /^\s*([-*]|\d+\.)\s/.test(lines[i + 1])) its.push(lines[++i])
      const li = its.map((x) => `<li>${inline(x.replace(/^\s*([-*]|\d+\.)\s(\[( |x)\]\s)?/i, (m) => (/\[x\]/i.test(m) ? '☑ ' : /\[ \]/.test(m) ? '☐ ' : '')), items)}</li>`).join('')
      out.push(ordered ? `<ol>${li}</ol>` : `<ul>${li}</ul>`)
    } else {
      const para = [l]
      while (lines[i + 1]?.trim() && !/^(#|>|```|\s*[-*]\s|\s*\d+\.\s|\$\$|\s*\|)/.test(lines[i + 1])) para.push(lines[++i])
      out.push(`<p>${inline(para.join(' '), items)}</p>`)
    }
  }
  // References for everything cited
  const keys = [...new Set([...md.matchAll(/@([a-z][\w-]*\d{2,4}[\w-]*)/gi)].map((m) => m[1]))]
  const refs = keys.map((k) => items.find((i) => i.key === k)).filter(Boolean) as Item[]
  if (refs.length) out.push(`<h2>References</h2><ol class="refs">${refs.map((r) => `<li>${esc(apa(r))}</li>`).join('')}</ol>`)
  return out.join('\n')
}

const PAGE_CSS = `body{font:16px/1.65 Inter,system-ui,sans-serif;color:#1b1b1b;max-width:760px;margin:48px auto;padding:0 24px;background:#fbfaf7}
h1{font-size:30px;line-height:1.2}h2{margin-top:2em}a{color:#2b5da8}code{font:14px Consolas,monospace;background:#efece4;padding:1px 4px;border-radius:3px}
pre{background:#f1eee6;padding:12px;border-radius:6px;overflow:auto}blockquote{border-left:3px solid #d8d3c8;margin:0;padding-left:14px;color:#555}
blockquote.clip{border-color:#7fb8ff;background:#f2f6fb;padding:10px 14px;border-radius:6px;color:#222}blockquote footer{font-size:13px;color:#777;margin-top:4px}
.cite{color:#8a6a2e}.wl{color:#2b5da8}.math{text-align:center;margin:1em 0}.refs{font-size:14px;color:#333}@media print{body{margin:0;background:#fff}}`

function page(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body>${body}</body></html>`
}

const outName = (title: string, ext: string): string => `${D.slugify(title) || 'output'}.${ext}`

// P5.5 · a hidden mille-X window that draws one note (renderer: ?print=<note>, panes/notes/NotePrint.tsx)
let printLoad: ((w: BrowserWindow, q: Record<string, string>) => void) | null = null
let printOptions: () => Electron.BrowserWindowConstructorOptions = () => ({})
export function setNotePrinter(load: (w: BrowserWindow, q: Record<string, string>) => void, options: () => Electron.BrowserWindowConstructorOptions): void {
  printLoad = load
  printOptions = options
}
const printReady = new Map<number, () => void>()
ipcMain.on('print:ready', (e) => printReady.get(e.sender.id)?.())

async function printNote(note: string): Promise<Buffer> {
  if (!printLoad) throw new Error('No window to print with')
  const o = printOptions()
  // A4 at 96 dpi less the margins (@page in NotePrint): the page is laid out at the width it prints at
  const w = new BrowserWindow({ ...o, backgroundColor: '#ffffff', show: false, width: 680, height: 960, paintWhenInitiallyHidden: true, webPreferences: { ...o.webPreferences, backgroundThrottling: false } })
  try {
    const ready = new Promise<void>((res, rej) => {
      printReady.set(w.webContents.id, res)
      setTimeout(() => rej(new Error('The note took too long to draw')), 30000)
    })
    printLoad(w, { print: note })
    await ready
    return await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })
  } finally {
    printReady.delete(w.webContents.id)
    w.destroy()
  }
}

async function printPdf(htmlPath: string, pdfPath: string, landscape = false): Promise<void> {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  await w.loadFile(htmlPath, { query: { print: '1' } })
  await new Promise((r) => setTimeout(r, 400))
  const pdf = await w.webContents.printToPDF({ landscape, printBackground: true, pageSize: landscape ? { width: 13.333, height: 7.5 } : 'A4', margins: landscape ? { top: 0, bottom: 0, left: 0, right: 0 } : { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } })
  writeFileSync(pdfPath, pdf)
  w.destroy()
}

// ------------------------------------------------------------------------------------------------ decks

interface Slide {
  kicker: string
  title: string
  body: string
}

function deckHtml(title: string, slides: Slide[]): string {
  const css = `*{box-sizing:border-box}html,body{margin:0;height:100%;background:#0b0d10;font-family:Inter,system-ui,sans-serif}
.s{display:none;position:absolute;inset:4vh 4vw;background:#f7f5f0;border-radius:18px;padding:6vh 6vw;color:#1b1b1b;flex-direction:column;gap:2.4vh;overflow:hidden}
.s.on{display:flex}.k{font-weight:600;font-size:1.6vh;letter-spacing:.08em;color:#8a6a2e;text-transform:uppercase}.t{font-weight:700;font-size:4.6vh;line-height:1.15}
.b{font-size:2.4vh;line-height:1.5;flex:1;min-height:0;overflow:hidden}.b ul{padding-left:1.2em;margin:0}.b li{margin:.6vh 0}.b blockquote{margin:1vh 0;border-left:4px solid #c7832e;padding-left:1.2vw;color:#333}
.b .src{font-size:1.6vh;color:#6a665e}.n{position:fixed;right:5vw;bottom:5.5vh;font:1.5vh Inter;color:#9a958b}.refs{font-size:1.6vh;columns:2;color:#3a3833}.refs li{margin-bottom:.8vh;break-inside:avoid}
@media print{@page{size:13.333in 7.5in;margin:0}html,body{background:#fff;height:auto}.s{display:flex!important;position:relative;inset:auto;width:13.333in;height:7.5in;border-radius:0;page-break-after:always}.n{display:none}}`
  const js = `let i=0;const s=[...document.querySelectorAll('.s')];const n=document.querySelector('.n');function go(k){i=Math.max(0,Math.min(s.length-1,k));s.forEach((x,j)=>x.classList.toggle('on',j===i));n.textContent=(i+1)+' / '+s.length;location.hash=i+1}
addEventListener('keydown',e=>{if(['ArrowRight','ArrowDown',' ','PageDown'].includes(e.key))go(i+1);if(['ArrowLeft','ArrowUp','PageUp'].includes(e.key))go(i-1);if(e.key==='Escape')parent.postMessage('millex:exit-present','*');if(e.key==='Home')go(0);if(e.key==='End')go(s.length-1)});
addEventListener('click',e=>{if(e.clientX>innerWidth/3)go(i+1);else go(i-1)});go((+location.hash.slice(1)||1)-1)`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${slides.map((s, i) => `<section class="s${i === 0 ? ' on' : ''}"><div class="k">${s.kicker}</div><div class="t">${s.title}</div><div class="b">${s.body}</div></section>`).join('')}<div class="n"></div><script>${js}</script></body></html>`
}

function buildDeck(threadName: string, itemIds: string[]): string {
  const d = D.projectData()
  const items = itemIds.map((id) => D.getItem(id)).filter(Boolean) as Item[]
  const clips = d.shelf
  const slides: Slide[] = [
    { kicker: esc(d.project.name), title: esc(threadName), body: `<p>${items.length} sources, followed in order.</p><ul>${items.slice(0, 8).map((i) => `<li>${esc(i.title)} <span class="src">(${esc(authorYear(i))})</span></li>`).join('')}</ul>` }
  ]
  for (const [n, it] of items.entries()) {
    const ann = D.annotations(it.id)
    const hl = ann.highlights.slice(0, 3).map((h) => `<blockquote>${esc(h.text.slice(0, 260))}</blockquote>`).join('')
    const cl = clips.filter((c) => c.srcItem === it.id).slice(0, 2).map((c) => `<blockquote>${esc(c.text.slice(0, 260))}</blockquote>`).join('')
    const notes = ann.notes.slice(0, 3).map((x) => `<li>${esc(x.text)}</li>`).join('')
    const abs = !hl && !cl && it.abstract ? `<p>${esc(it.abstract.slice(0, 420))}${it.abstract.length > 420 ? '…' : ''}</p>` : ''
    slides.push({ kicker: `Step ${n + 1} · ${esc(authorYear(it))}`, title: esc(it.title), body: `${hl}${cl}${abs}${notes ? `<ul>${notes}</ul>` : ''}<p class="src">${esc([it.venue, it.url].filter(Boolean).join(' · '))}</p>` })
  }
  slides.push({ kicker: 'References', title: 'References', body: `<ol class="refs">${items.filter((i) => i.type !== 'snippet').map((i) => `<li>${esc(apa(i))}</li>`).join('')}</ol>` })
  const name = outName(threadName, 'html')
  writeFileSync(join(D.outputsDir(d.project.slug), name), deckHtml(threadName, slides))
  log('info', 'P10', `deck written: ${name} (${slides.length} slides)`)
  return name
}

// P5.15.9 · a live table from a CSV: its path is the project folder's (notes/results.csv; older tables: outputs/…) or a
// full one. P5.16: a CSV linked into Notes (notes/results.csv.link) reads the file it points at.
const projectDir = (): string => dirname(D.outputsDir(D.currentProject().slug))
function csvPath(p: string): string {
  const link = /^notes\/(.+\.link)$/i.exec(p.replace(/\\/g, '/'))
  if (link) return D.noteLinkTarget(D.currentProject().slug, link[1]) ?? ''
  return isAbsolute(p) ? p : join(projectDir(), p)
}
const CSV_FILE = /\.(csv|tsv)$/i

/** P5.16 · The CSV files in the project's Notes (newest first), as paths from the project folder: a table can only show
 *  a CSV that is in Notes (copied there, or linked). */
const csvFiles = (): string[] => D.listNotes(D.currentProject().slug).filter((n) => n.kind === 'csv').map((n) => `notes/${n.name}`)

export function registerOutputs(): void {
  // P5.15.9: the file's text, or null when it hasn't changed since `known` (its time, as last read)
  ipcMain.handle('tables:csv', (_e, p: string, known = 0) => {
    const f = csvPath(String(p))
    if (!CSV_FILE.test(f)) return known === -2 ? null : { error: 'Not a .csv or .tsv file', mtime: -2 }
    try {
      const st = statSync(f)
      if (st.mtimeMs === known) return null
      if (st.size > 20_000_000) return { error: 'The file is over 20 MB', mtime: st.mtimeMs }
      return { text: readFileSync(f, 'utf8').replace(/^﻿/, ''), mtime: st.mtimeMs }
    } catch {
      return known === -1 ? null : { error: 'No such file (yet)', mtime: -1 }
    }
  })
  ipcMain.handle('tables:csvList', () => csvFiles())
  // P5.15.9 · \tab_csv › Other file…: a CSV anywhere; in the project folder it's kept as a path from there (so it
  // follows the project to another computer), elsewhere as the full path. --hidden: no dialog (MILLEX_PICK_CSV stands in)
  ipcMain.handle('tables:csvPick', async (e) => {
    let f: string | undefined
    if (quiet) f = process.env.MILLEX_PICK_CSV || undefined
    else {
      const win = BrowserWindow.fromWebContents(e.sender)
      const opts = { title: 'A table from a CSV', filters: [{ name: 'CSV', extensions: ['csv', 'tsv'] }], properties: ['openFile' as const] }
      const r = await (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts))
      f = r.canceled ? undefined : r.filePaths[0]
    }
    if (!f) return null
    // P5.16: it goes into Notes first (linked, so the table follows the file), and the table shows it from there
    const name = D.addNoteFile(D.currentProject().slug, '', f, 'link')
    broadcast()
    return `notes/${name}`
  })
  ipcMain.handle('outputs:fromNote', (_e, note: string) => {
    const d = D.projectData()
    const md = D.readNote(d.project.slug, note)
    const title = md.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') ?? note
    const name = outName(title, 'html')
    writeFileSync(join(D.outputsDir(d.project.slug), name), page(title, mdToHtml(md, d.allItems)))
    broadcast()
    return name
  })
  // P5.5 · the note as the Notes preview draws it (cards, tables, pictures, maths), light, frozen as it is now
  ipcMain.handle('outputs:notePdf', async (_e, note: string) => {
    const d = D.projectData()
    const md = D.readNote(d.project.slug, note)
    const title = md.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') ?? note
    const pdf = join(D.outputsDir(d.project.slug), outName(title, 'pdf'))
    writeFileSync(pdf, await printNote(note))
    log('info', 'P5.5', `note printed: ${basename(pdf)}`)
    broadcast()
    return pdf
  })
  // P5.5 · the note as portable markdown (made in the renderer, which knows the cards and live tables), pictures copied
  // into a folder beside it
  ipcMain.handle('outputs:noteMd', (_e, title: string, md: string, images: { from: string; to: string }[]) => {
    const dir = D.outputsDir(D.currentProject().slug)
    const file = join(dir, outName(title, 'md'))
    for (const im of images) {
      const to = join(dir, im.to)
      if (!to.startsWith(dir) || !existsSync(im.from)) continue
      mkdirSync(dirname(to), { recursive: true })
      copyFileSync(im.from, to)
    }
    const tmp = `${file}.tmp`
    writeFileSync(tmp, md)
    renameSync(tmp, file)
    log('info', 'P5.5', `note as markdown: ${basename(file)} (${images.length} pictures)`)
    broadcast()
    return file
  })
  ipcMain.handle('outputs:deck', (_e, threadName: string, itemIds: string[]) => {
    const n = buildDeck(threadName, itemIds)
    broadcast()
    return n
  })
  ipcMain.handle('outputs:pdf', async (_e, name: string) => {
    const dir = D.outputsDir(D.currentProject().slug)
    const html = join(dir, name)
    const isDeck = readFileSync(html, 'utf8').includes('class="s')
    const pdf = html.replace(/\.html?$/, '.pdf')
    await printPdf(html, pdf, isDeck)
    broadcast()
    return pdf
  })
  // a presentation (P10.7) is in stage\, whichever project; other outputs in the project's outputs\
  const outPath = (name: string): string => (name.endsWith('.deck') ? join(D.stageDir(), basename(name)) : join(D.outputsDir(D.currentProject().slug), name))
  ipcMain.handle('outputs:path', (_e, name: string) => outPath(name))
  ipcMain.handle('outputs:newPage', (_e, title: string) => {
    const name = outName(title, 'md')
    const p = join(D.outputsDir(D.currentProject().slug), name)
    if (!existsSync(p)) writeFileSync(p, `# ${title}\n\n`)
    broadcast()
    return name
  })
  ipcMain.handle('outputs:open', (_e, name: string) => shell.openPath(outPath(name)))
  ipcMain.handle('outputs:folder', () => shell.openPath(D.outputsDir(D.currentProject().slug)))
  // Recently deleted (30 days), like notes.
  ipcMain.handle('outputs:delete', (_e, name: string) => (D.deleteOutput(D.currentProject().slug, name), broadcast()))
  ipcMain.handle('outputs:trash', () => D.listOutputTrash(D.currentProject().slug))
  ipcMain.handle('outputs:restore', (_e, id: string) => {
    const n = D.restoreOutput(D.currentProject().slug, id)
    broadcast()
    return n
  })
  ipcMain.handle('outputs:purge', (_e, id: string) => (D.purgeOutput(D.currentProject().slug, id), broadcast()))
}
