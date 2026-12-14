// Search index (D13): a per-computer SQLite FTS5 cache in %LOCALAPPDATA%, rebuilt from the plain files in the
// research root. Never in OneDrive. Covers items, notes, clips, highlights/notes on PDFs and the full text of PDFs
// (extracted in the background, one page per row). Uses Electron's built-in node:sqlite, so no native modules.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { app, ipcMain } from 'electron'
import * as D from './data'
import { log } from './logger'

const SCHEMA = 2
let db: DatabaseSync | null = null
let pdfQueue: string[] = []
let pdfBusy = false

export interface Hit {
  kind: 'item' | 'note' | 'clip' | 'pdf' | 'annotation'
  ref: string
  title: string
  snippet: string
  page?: number
}

function indexPath(): string {
  // %LOCALAPPDATA%\<app user-data folder name>\index.sqlite (per machine, per build: Dev / stable / sandbox)
  const local = process.env.LOCALAPPDATA ?? app.getPath('userData')
  const dir = join(local, basename(app.getPath('userData')))
  mkdirSync(dir, { recursive: true })
  return join(dir, 'index.sqlite')
}

function open(): DatabaseSync {
  if (db) return db
  const p = indexPath()
  db = new DatabaseSync(p)
  const v = (() => {
    try {
      return Number((db.prepare("SELECT value FROM meta WHERE key='schema'").get() as { value: string } | undefined)?.value ?? 0)
    } catch {
      return 0
    }
  })()
  if (v !== SCHEMA) {
    // Non-negotiable 8: back up before a schema change (the index is rebuildable, but keep the old file anyway).
    if (v && existsSync(p)) {
      db.close()
      copyFileSync(p, p + `.v${v}.bak`)
      db = new DatabaseSync(p)
    }
    db.exec(`DROP TABLE IF EXISTS docs; DROP TABLE IF EXISTS pdfs; DROP TABLE IF EXISTS meta;
      CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE pdfs(item TEXT PRIMARY KEY, mtime REAL, pages INTEGER);
      CREATE VIRTUAL TABLE docs USING fts5(kind UNINDEXED, ref UNINDEXED, project UNINDEXED, page UNINDEXED, title, body, tokenize='porter unicode61 remove_diacritics 2');
      INSERT INTO meta VALUES('schema', '${SCHEMA}');`)
    log('info', 'search', `index created (schema ${SCHEMA})`)
  }
  return db
}

/** Re-index the small documents (items, notes, clips, annotations). Fast: runs after every data change. */
export function indexDocs(): void {
  try {
    const d = open()
    const project = D.currentProject()
    d.exec("DELETE FROM docs WHERE kind IN ('item','note','clip','annotation')")
    const ins = d.prepare('INSERT INTO docs(kind, ref, project, page, title, body) VALUES (?, ?, ?, ?, ?, ?)')
    d.exec('BEGIN')
    for (const it of D.allItems()) {
      ins.run('item', it.id, '*', null, it.title, [it.authors.join(' '), it.year, it.venue, it.key, it.tags.join(' '), it.abstract, it.note, it.site].filter(Boolean).join(' \n'))
      const a = D.annotations(it.id)
      const text = [...a.highlights.map((h) => h.text), ...a.notes.map((n) => n.text)].join('\n')
      if (text) ins.run('annotation', it.id, '*', null, it.title, text)
    }
    for (const p of D.listProjects()) {
      for (const n of D.listNotes(p.slug)) {
        if (n.kind === 'image' || n.link?.missing) continue // P5.16: pictures have no text; a missing linked file none here
        let text = ''
        try {
          text = D.readNote(p.slug, n.name)
        } catch {
          continue
        }
        ins.run('note', `${p.slug}/${n.name}`, p.slug, null, n.title, text)
      }
      for (const c of D.shelf(p.slug)) ins.run('clip', c.id, p.slug, null, c.src, c.text)
    }
    d.exec('COMMIT')
    void project
    queuePdfs()
  } catch (e) {
    log('warn', 'search', `index update failed: ${(e as Error).message}`)
  }
}

function queuePdfs(): void {
  const d = open()
  const done = new Map((d.prepare('SELECT item, mtime FROM pdfs').all() as { item: string; mtime: number }[]).map((r) => [r.item, r.mtime]))
  for (const it of D.allItems()) {
    const f = D.itemFile(it)
    if (!f || !/\.pdf$/i.test(f) || !existsSync(f)) continue
    const m = statSync(f).mtimeMs
    if (done.get(it.id) !== m && !pdfQueue.includes(it.id)) pdfQueue.push(it.id)
  }
  void drainPdfs()
}

async function drainPdfs(): Promise<void> {
  if (pdfBusy) return
  pdfBusy = true
  try {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    while (pdfQueue.length) {
      const id = pdfQueue.shift()!
      const it = D.getItem(id)
      const f = it && D.itemFile(it)
      if (!it || !f || !existsSync(f)) continue
      try {
        const doc = await getDocument({ data: new Uint8Array(readFileSync(f)), verbosity: 0, useSystemFonts: false }).promise
        const d = open()
        d.prepare("DELETE FROM docs WHERE kind='pdf' AND ref=?").run(id)
        const ins = d.prepare("INSERT INTO docs(kind, ref, project, page, title, body) VALUES ('pdf', ?, '*', ?, ?, ?)")
        for (let n = 1; n <= doc.numPages; n++) {
          const tc = await (await doc.getPage(n)).getTextContent()
          const text = (tc.items as { str?: string }[]).map((x) => x.str ?? '').join(' ').replace(/\s+/g, ' ')
          if (text.trim()) ins.run(id, n, it.title, text)
          if (n % 5 === 0) await new Promise((r) => setImmediate(r)) // stay responsive
        }
        d.prepare('INSERT OR REPLACE INTO pdfs VALUES (?, ?, ?)').run(id, statSync(f).mtimeMs, doc.numPages)
        await doc.cleanup()
        log('info', 'search', `indexed PDF text: ${it.key ?? it.title} (${doc.numPages} pages)`)
      } catch (e) {
        log('warn', 'search', `couldn't read PDF text for ${it.key ?? id}: ${(e as Error).message}`)
      }
    }
  } finally {
    pdfBusy = false
  }
}

/** Turn what the user typed into an FTS5 query: every word must match, as a prefix. */
function ftsQuery(q: string): string {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return words.map((w) => `"${w}"*`).join(' ')
}

export function search(q: string, scope: 'project' | 'all' = 'project', limit = 40): Hit[] {
  const fq = ftsQuery(q)
  if (!fq) return []
  const d = open()
  const project = D.currentProject()
  const members = new Set(project.members)
  const rows = d
    .prepare(
      `SELECT kind, ref, project, page, title, snippet(docs, 5, '[[', ']]', ' … ', 14) AS snip, bm25(docs, 0, 0, 0, 0, 4.0, 1.0) AS score
       FROM docs WHERE docs MATCH ? ORDER BY score LIMIT ?`
    )
    .all(`{title body}: ${fq}`, limit * 4) as { kind: Hit['kind']; ref: string; project: string; page: number | null; title: string; snip: string }[]
  const out: Hit[] = []
  for (const r of rows) {
    const inProject = r.project === '*' ? members.has(r.ref) : r.project === project.slug
    if (scope === 'project' && !inProject) continue
    out.push({ kind: r.kind, ref: r.ref, title: r.title, snippet: r.snip, page: r.page ?? undefined })
    if (out.length >= limit) break
  }
  return out
}

export function registerSearch(): void {
  ipcMain.handle('search:query', (_e, q: string, scope: 'project' | 'all') => search(q, scope))
  ipcMain.handle('search:rebuild', () => {
    open().exec("DELETE FROM docs; DELETE FROM pdfs;")
    indexDocs()
    return true
  })
  ipcMain.handle('search:status', () => ({ pending: pdfQueue.length + (pdfBusy ? 1 : 0), pdfs: (open().prepare('SELECT COUNT(*) AS n FROM pdfs').get() as { n: number }).n }))
  setTimeout(() => indexDocs(), 1500)
}
