// Research-root store (docs/02 §0): one JSON per item, plain project files, markdown notes, sidecar annotations.
// The files are the source of truth; this module keeps an in-memory copy and writes atomically.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, unwatchFile, watchFile, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DEFAULT_RESEARCH, type ActivitySpan, type Annotations, type Clip, type Item, type MapState, type NoteMeta, type OutputMeta, type Project, type ProjectData, type ResearchSettings, type Theme, type TrailEvent, type TrashedNote, type TrashedOutput } from '@shared/types'
import { parseTicket, type Ticket } from '@shared/tickets'
import { fileTitle, isLink, kindOf, LINK, relinkNote, renamed, retitle, splitName, subNotesOf } from '@shared/noteFiles'
import { isAbs, storedToAbs, toPortable } from '@shared/paths'
import { cleanMacros, mergeMacros, type Macros } from '@shared/macros'
import { isFollow } from '@shared/journeys'
import { readConfig, writeConfig, writeJsonAtomic } from './config'
import { log } from './logger'

const DEFAULT_THEMES: Theme[] = [
  { id: 'papers', name: 'Papers', colour: 'rgba(127,184,255,.07)' },
  { id: 'web', name: 'Web and video', colour: 'rgba(95,211,154,.07)' },
  { id: 'code', name: 'Code', colour: 'rgba(229,139,107,.07)' }
]

export function roots(): { research: string; code: string } {
  const c = readConfig()
  if (!c.roots) throw new Error('Storage folders are not set yet (Settings › Storage).')
  return { research: c.roots.researchRoot, code: c.roots.codeRoot }
}

export const researchRoot = (): string => roots().research
export const codeRoot = (): string => roots().code

function readJson<T>(p: string, fallback: T): T {
  try {
    // Some editors and tools start a file with a byte-order mark, which JSON.parse rejects
    return JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')) as T
  } catch {
    return fallback
  }
}

const now = (): string => new Date().toISOString()
export const slugify = (s: string): string =>
  s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || 'project'

// ------------------------------------------------------------------------------------------------ items

const itemPath = (id: string): string => join(researchRoot(), 'items', `${id}.json`)
let itemCache: Map<string, Item> | null = null

export function allItems(): Item[] {
  if (!itemCache) {
    itemCache = new Map()
    const dir = join(researchRoot(), 'items')
    if (existsSync(dir))
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.json')) continue
        const it = readJson<Item | null>(join(dir, f), null)
        if (it?.id) itemCache.set(it.id, it)
      }
  }
  return [...itemCache.values()]
}

export const getItem = (id: string): Item | undefined => (allItems(), itemCache!.get(id))

export function putItem(it: Item): Item {
  allItems()
  itemCache!.set(it.id, it)
  writeJsonAtomic(itemPath(it.id), it)
  return it
}

export function newItem(partial: Partial<Item> & Pick<Item, 'type' | 'title'>): Item {
  return { id: randomUUID().slice(0, 12), authors: [], status: 'unread', added: now(), tags: [], ...partial }
}

/** Take an item out of the library (P2.5 merge: the caller keeps its record in items/.merged/). */
export function forgetItem(id: string): void {
  allItems()
  itemCache!.delete(id)
  if (existsSync(itemPath(id))) unlinkSync(itemPath(id))
}

export function writeTextAtomic(p: string, text: string): void {
  writeFileSync(p + '.tmp', text)
  renameSync(p + '.tmp', p)
}

export function updateItem(id: string, patch: Partial<Item>): Item {
  const it = getItem(id)
  if (!it) throw new Error(`No item ${id}`)
  return putItem({ ...it, ...patch, id })
}

/** P2.3 / P4.8 · stamp when an item was last opened (on its own record: follows it across projects and computers). */
export function markOpened(id: string): void {
  if (getItem(id)) updateItem(id, { opened: now() })
}

/** Absolute path of an item's file, if it has one. */
export function itemFile(it: Item): string | null {
  if (!it.file) return null
  return fromStoredPath(it.file)
}

/** A stored path (relative to the research root, '/' or '\\' separators) as an absolute path on this computer. */
export function fromStoredPath(p: string): string {
  return storedToAbs(researchRoot(), p, sep as '/' | '\\')
}

/** Store paths inside the research root relative to it, so the same files work on every computer (OneDrive). */
export function toStoredPath(abs: string): string {
  const rel = relative(researchRoot(), abs)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? toPortable(rel) : abs
}

/** Other folders the UI may read through millex-file:// (e.g. the downloaded maths-reading model, P5.7). */
const extraDirs: string[] = []
export const allowReadDir = (dir: string): void => void extraDirs.push(dir)

/** Files the UI may read through millex-file://: anything in the two roots, or a file an item points to. */
export function isAllowedFile(abs: string): boolean {
  const norm = (p: string): string => normalize(p).toLowerCase()
  const a = norm(abs)
  if (extraDirs.some((d) => a.startsWith(norm(d) + sep))) return true
  let r: { research: string; code: string }
  try {
    r = roots()
  } catch {
    return false
  }
  if ([r.research, r.code].some((root) => a.startsWith(norm(root) + sep))) return true
  if (isLinkedFile(abs)) return true // P5.16: a picture linked into Notes
  return allItems().some((i) => {
    const f = itemFile(i)
    return f !== null && norm(f) === a
  })
}

export function findByKey(key: string): Item | undefined {
  return allItems().find((i) => i.key === key)
}

export function findDuplicate(it: Partial<Item>): Item | undefined {
  return allItems().find(
    (x) =>
      (it.arxiv && x.arxiv === it.arxiv) ||
      (it.doi && x.doi?.toLowerCase() === it.doi.toLowerCase()) ||
      (it.url && x.url === it.url) ||
      (it.file && x.file === it.file)
  )
}

// ------------------------------------------------------------------------------------------------ projects

const projDir = (slug: string): string => join(researchRoot(), 'projects', slug)

/** P6 · A project's code folders are stored relative to the code root (`rom`), so the project (synced through
 *  OneDrive) opens the same folder on every computer. Older projects hold the full path from the computer that added
 *  the folder (C:\Users\…\code\mille-x\rom): when that isn't on this computer, it's read as the same place in this
 *  computer's code root (the part after the code root's own folder name), or a folder of that name in it. */
export function localCodeFolder(f: string): string {
  if (!isAbs(f)) return join(codeRoot(), ...f.split(/[\\/]+/).filter(Boolean))
  if (existsSync(f)) return f
  const parts = f.split(/[\\/]+/).filter(Boolean)
  const at = parts.map((x) => x.toLowerCase()).lastIndexOf(basename(codeRoot()).toLowerCase())
  const byName = at >= 0 && at < parts.length - 1 ? join(codeRoot(), ...parts.slice(at + 1)) : null
  // the first that's here: after the code root's name, then the path's tails (longest first)
  const tails = parts.slice(1).map((_, i) => join(codeRoot(), ...parts.slice(i + 1)))
  return [byName, ...tails].find((c): c is string => !!c && existsSync(c)) ?? byName ?? f
}
export function storedCodeFolder(abs: string): string {
  const rel = relative(codeRoot(), abs)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? toPortable(rel) : abs
}
const localFolders = (p: Project): Project => ({ ...p, codeFolders: [...new Set((p.codeFolders ?? []).map(localCodeFolder))] })

export function listProjects(): Project[] {
  const dir = join(researchRoot(), 'projects')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((d) => !d.startsWith('_') && existsSync(join(dir, d, 'project.json')))
    .map((d) => readJson<Project>(join(dir, d, 'project.json'), null as unknown as Project))
    .filter(Boolean)
    .map(localFolders)
}

export function getProject(slug: string): Project {
  const p = readJson<Project | null>(join(projDir(slug), 'project.json'), null)
  if (!p) throw new Error(`No project ${slug}`)
  p.themes ??= DEFAULT_THEMES
  return localFolders(p)
}

export function saveProject(p: Project): Project {
  writeJsonAtomic(join(projDir(p.slug), 'project.json'), { ...p, codeFolders: [...new Set(p.codeFolders.map(storedCodeFolder))] })
  return p
}

export function createProject(name: string, size: 'Big' | 'Small', codeFolder?: string): Project {
  let slug = slugify(name)
  while (existsSync(projDir(slug))) slug += '-2'
  for (const d of ['notes', 'ink', 'outputs', 'clips']) mkdirSync(join(projDir(slug), d), { recursive: true })
  const p: Project = { slug, name, size, created: now(), members: [], codeFolders: codeFolder ? [codeFolder] : [], themes: DEFAULT_THEMES }
  saveProject(p)
  writeJsonAtomic(join(projDir(slug), 'trails.json'), [])
  writeJsonAtomic(join(projDir(slug), 'shelf.json'), [])
  writeJsonAtomic(join(projDir(slug), 'map.json'), { positions: {}, accepted: [], dismissed: [], threads: [], links: [] })
  log('info', 'PR', `project created: ${slug}`)
  return p
}

export function currentProject(): Project {
  const c = readConfig()
  const list = listProjects()
  const slug = c.currentProject && list.some((p) => p.slug === c.currentProject) ? c.currentProject : list[0]?.slug
  if (slug) return getProject(slug)
  const p = createProject('My research', 'Big')
  writeConfig({ ...readConfig(), currentProject: p.slug })
  return p
}

export function setCurrentProject(slug: string): void {
  getProject(slug)
  writeConfig({ ...readConfig(), currentProject: slug })
}

/** PR.4: using an item from another project adds membership (same file, no copy). */
export function addMember(slug: string, itemId: string): void {
  const p = getProject(slug)
  if (!p.members.includes(itemId)) saveProject({ ...p, members: [...p.members, itemId] })
}

export function removeMember(slug: string, itemId: string): void {
  const p = getProject(slug)
  saveProject({ ...p, members: p.members.filter((m) => m !== itemId) })
}

// ------------------------------------------------------------------------------------------------ project files

export const trails = (slug: string): TrailEvent[] => readJson(join(projDir(slug), 'trails.json'), [])
export const saveTrails = (slug: string, list: TrailEvent[]): void => writeJsonAtomic(join(projDir(slug), 'trails.json'), list)
/** Appends an open. A `from` is kept only with a follow (isFollow: cited, search, quoted, picked, or a link with a
 *  reason); anything else is an open of its own, never linked to what happened to be in focus (links-v2). Opening the
 *  same thing again straight away adds nothing, unless it now comes with the link the first open lacked. */
export function addTrail(slug: string, e: Omit<TrailEvent, 't'>): void {
  const ev: Omit<TrailEvent, 't'> = e.from && e.from !== e.item && isFollow(e) ? e : { item: e.item, how: e.how }
  const list = trails(slug)
  const last = list[list.length - 1]
  if (last && last.item === ev.item && (!ev.from || last.from === ev.from)) return
  saveTrails(slug, [...list, { ...ev, t: now() }])
}
/** P4.9 × · removes the link between an item and what it was followed from (the opens stay). */
export function unlinkTrail(slug: string, item: string, from: string): void {
  saveTrails(slug, trails(slug).map((e) => (e.item === item && e.from === from ? { t: e.t, item: e.item, how: 'open' as const } : e)))
  const it = getItem(item)
  if (it?.openedFrom === from) updateItem(item, { openedFrom: undefined })
}

/** P1.8 · when mille-X was in use, as [start, end] spans (activity.json, kept for 120 days). */
export const activity = (slug: string): ActivitySpan[] => readJson(join(projDir(slug), 'activity.json'), [])
/** Extends the latest span to `at` if it ended within `joinMs`, else starts a new one. */
export function markActive(slug: string, at: string, joinMs: number): void {
  const list = activity(slug)
  const last = list[list.length - 1]
  if (last && Date.parse(at) - Date.parse(last[1]) <= joinMs) last[1] = at
  else list.push([at, at])
  const keep = Date.now() - 120 * 86_400_000
  writeJsonAtomic(join(projDir(slug), 'activity.json'), list.filter(([, e]) => Date.parse(e) >= keep))
}

/** Settings › Research, with the defaults filled in (per computer). */
export const researchSettings = (): ResearchSettings => ({ ...DEFAULT_RESEARCH, ...readConfig().research })

export const shelf = (slug: string): Clip[] => readJson(join(projDir(slug), 'shelf.json'), [])
export const saveShelf = (slug: string, s: Clip[]): void => writeJsonAtomic(join(projDir(slug), 'shelf.json'), s)
/** SH · the clipboard history: newest first; the same text copied again moves to the top; pinned clips stay, the
 *  rest are cut to Settings › Research › history size. */
export function addClip(slug: string, c: Omit<Clip, 'id' | 'created'>, keep = researchSettings().historySize): Clip {
  const list = shelf(slug)
  const same = list.find((x) => x.text === c.text && !x.locator?.startsWith('capture:'))
  const clip: Clip = { ...same, ...c, id: same?.id ?? randomUUID().slice(0, 10), created: now(), pinned: same?.pinned || c.pinned }
  const rest = list.filter((x) => x.id !== clip.id)
  let unpinned = 0
  saveShelf(slug, [clip, ...rest].filter((x) => x.pinned || ++unpinned <= Math.max(5, keep)))
  return clip
}

export const mapState = (slug: string): MapState => ({ positions: {}, accepted: [], dismissed: [], threads: [], links: [], ...readJson<Partial<MapState>>(join(projDir(slug), 'map.json'), {}) })
export const saveMap = (slug: string, m: MapState): void => writeJsonAtomic(join(projDir(slug), 'map.json'), m)

// ------------------------------------------------------------------------------------------------ notes

export const notesDir = (slug: string): string => join(projDir(slug), 'notes')
const safeName = (n: string): string => basename(n).replace(/[<>:"/\\|?*]/g, '')
/** P5.1 · a note's or folder's path inside notes\ ("methods/sparse.md"): '/'-separated, never leaving the folder. */
export const safeRel = (n: string): string =>
  n.split(/[\\/]+/).map((s) => s.replace(/[<>:"|?*]/g, '').trim()).filter((s) => s && s !== '.' && s !== '..').join('/')
const notePath = (slug: string, rel: string): string => join(notesDir(slug), ...safeRel(rel).split('/'))
const parentOf = (rel: string): string => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')
/** Folders in notes\ that aren't notes: pasted images and Recently deleted (and anything hidden). */
const skipDir = (rel: string): boolean => rel === 'images' || rel.split('/').some((s) => s.startsWith('.'))
/** A note's title is its first line (without #); any other file's is its file name. */
const noteTitle = (text: string, file: string): string =>
  kindOf(file)?.kind !== 'note'
    ? fileTitle(file)
    : text.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1').trim() || fileTitle(file).replace(/\.md$/, '')

// P5.16 · linked files: <file>.link in notes\ = { path, write, root?, rel? }. Inside the research or code root the path
// is kept relative to it too, so the link works on the other computer.
interface NoteLink {
  path: string
  write: boolean
  root?: 'research' | 'code'
  rel?: string
}
const readLink = (slug: string, name: string): NoteLink => readJson<NoteLink>(notePath(slug, name), { path: '', write: false })
function linkTarget(l: NoteLink): string {
  if (l.root && l.rel) {
    try {
      return join(l.root === 'code' ? codeRoot() : researchRoot(), ...l.rel.split('/'))
    } catch {
      /* roots not set: the full path */
    }
  }
  return l.path
}
/** A linked file's path on disk (null: not a link). */
export const noteLinkTarget = (slug: string, name: string): string | null => (isLink(name) ? linkTarget(readLink(slug, name)) : null)
function makeLink(abs: string, write: boolean): NoteLink {
  const l: NoteLink = { path: abs, write }
  for (const root of ['research', 'code'] as const) {
    try {
      const r = relative(root === 'code' ? codeRoot() : researchRoot(), abs)
      if (r && !r.startsWith('..') && !isAbsolute(r)) return { ...l, root, rel: r.split(sep).join('/') }
    } catch {
      /* roots not set */
    }
  }
  return l
}

/** Linked files' targets: readable through millex-file:// (pictures), and watched for changes. */
const linkedTargets = new Set<string>()
let onLinked: (() => void) | null = null
/** Called when a linked file changes on disk (the UI refreshes). */
export const onLinkedChange = (f: () => void): void => void (onLinked = f)
function watchLinked(targets: string[]): void {
  const next = new Set(targets.map((t) => normalize(t).toLowerCase()))
  for (const t of linkedTargets) if (!next.has(t)) unwatchFile(t)
  for (const t of next) if (!linkedTargets.has(t)) watchFile(t, { interval: 1500 }, (a, b) => a.mtimeMs !== b.mtimeMs && onLinked?.()).unref()
  linkedTargets.clear()
  for (const t of next) linkedTargets.add(t)
}

function walkNotes(slug: string, rel: string, notes: NoteMeta[], folders: string[]): void {
  for (const e of readdirSync(rel ? notePath(slug, rel) : notesDir(slug), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (skipDir(r)) continue
      folders.push(r)
      walkNotes(slug, r, notes, folders)
      continue
    }
    const k = kindOf(e.name)
    if (!k || e.name.startsWith('.')) continue
    const p = notePath(slug, r)
    const link = isLink(e.name) ? readLink(slug, r) : null
    const target = link ? linkTarget(link) : p
    let st
    try {
      st = statSync(target)
    } catch {
      st = null // a linked file that isn't there (moved, or not synced yet)
    }
    const s = st ?? statSync(p)
    const born = s.birthtimeMs > 0 ? s.birthtime : s.mtime
    const text = k.kind === 'note' && st ? readFileSync(target, 'utf8') : ''
    notes.push({
      name: r,
      title: noteTitle(text, r),
      updated: s.mtime.toISOString(),
      created: born.toISOString(),
      size: st?.size ?? 0,
      kind: k.kind,
      ...(k.lang ? { lang: k.lang } : {}),
      ...(link ? { link: { path: target, write: !!link.write, ...(st ? {} : { missing: true }) } } : {})
    })
  }
}

export function listNotes(slug: string): NoteMeta[] {
  if (!existsSync(notesDir(slug))) return []
  const notes: NoteMeta[] = []
  walkNotes(slug, '', notes, [])
  watchLinked(notes.flatMap((n) => (n.link ? [n.link.path] : [])))
  return notes.sort((a, b) => b.updated.localeCompare(a.updated))
}

/** May the window read this file (millex-file://)? Linked files of the open project's notes, yes. */
export const isLinkedFile = (abs: string): boolean => linkedTargets.has(normalize(abs).toLowerCase())

/** P5.1 · every folder in notes\ (empty ones too), e.g. ["methods", "methods/sparse"]. */
export function listNoteFolders(slug: string): string[] {
  if (!existsSync(notesDir(slug))) return []
  const folders: string[] = []
  walkNotes(slug, '', [], folders)
  return folders.sort()
}

/** A note's (or text file's) text; a linked file's is the file on disk's. Pictures have none here. */
export function readNote(slug: string, name: string): string {
  if (kindOf(name)?.kind === 'image') return ''
  const t = noteLinkTarget(slug, name)
  return readFileSync(t ?? notePath(slug, name), 'utf8').replace(/^﻿/, '')
}

export function writeNote(slug: string, name: string, text: string): void {
  let p = notePath(slug, name)
  if (isLink(name)) {
    const l = readLink(slug, name)
    if (!l.write) throw new Error('This file is linked read-only: allow edits to change it')
    p = linkTarget(l)
  }
  mkdirSync(dirname(p), { recursive: true })
  const tmp = p + '.tmp'
  writeFileSync(tmp, text)
  renameSync(tmp, p)
}

/** A free name for `file` (a basename) in `folder`: file, then stem-2, stem-3… */
function freeNoteName(slug: string, folder: string, file: string): string {
  const [stem, ext] = splitName(file)
  const at = (f: string): string => (folder ? `${folder}/${f}` : f)
  let name = at(file)
  for (let i = 2; existsSync(notePath(slug, name)); i++) name = at(`${stem}-${i}${ext}`)
  return name
}

// P5.16 · files beside notes: new, pasted, copied in or linked; renamed; a link made a copy.

/** Writes a new file (`file` a basename, renamed -2… if taken) in `folder`; returns its name. */
export function createNoteFile(slug: string, folder: string, file: string, content: string | Uint8Array = ''): string {
  const name = freeNoteName(slug, safeRel(folder), safeName(file) || 'untitled.txt')
  if (!kindOf(name)) throw new Error(`Notes can't show ${basename(name)}`)
  const p = notePath(slug, name)
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p + '.tmp', content)
  renameSync(p + '.tmp', p)
  return name
}

/** A file on the computer into notes\: a copy (frozen), or linked (follows the file; edits go to it if `write`). */
export function addNoteFile(slug: string, folder: string, abs: string, how: 'copy' | 'link', write = false): string {
  if (!kindOf(basename(abs))) throw new Error(`Notes can't show ${basename(abs)}`)
  if (how === 'copy') return createNoteFile(slug, folder, basename(abs), readFileSync(abs))
  return createNoteFile(slug, folder, `${basename(abs)}${LINK}`, JSON.stringify(makeLink(abs, write), null, 2))
}

export function setNoteLinkWrite(slug: string, name: string, write: boolean): void {
  if (!isLink(name)) return
  writeJsonAtomic(notePath(slug, name), { ...readLink(slug, name), write })
}

/** A linked file becomes a copy in notes\ (as it is now); returns the copy's name. */
export function unlinkNoteFile(slug: string, name: string): string {
  const target = noteLinkTarget(slug, name)
  if (!target) return name
  const copy = freeNoteName(slug, parentOf(safeRel(name)), fileTitle(name))
  writeFileSync(notePath(slug, copy), readFileSync(target))
  unlinkSync(notePath(slug, name))
  return copy
}

/** Renames a file (not a note: its title is its first line), keeping its type; returns the new name. */
export function renameNoteFile(slug: string, name: string, typed: string): string {
  name = safeRel(name)
  const base = renamed(basename(name), typed)
  if (!base || base === basename(name)) return name
  const to = freeNoteName(slug, parentOf(name), base)
  renameSync(notePath(slug, name), notePath(slug, to))
  const o = noteOrder(slug)
  const f = parentOf(name)
  if (o[f]) saveNoteOrder(slug, { ...o, [f]: o[f].map((e) => (e === basename(name) ? basename(to) : e)) })
  return to
}

/** P5.1 · Renames a note: its first line becomes `title`; [[links]] to it in this project's other notes follow. Returns
 *  how many other notes were changed. The file keeps its name (so its sub-notes folder and outside links stay put). */
export function renameNote(slug: string, name: string, title: string): number {
  name = safeRel(name)
  const text = readNote(slug, name)
  const old = noteTitle(text, name)
  const next = retitle(text, title)
  const now = noteTitle(next, name)
  if (now === old) return 0
  writeNote(slug, name, next)
  let n = 0
  for (const m of listNotes(slug)) {
    if (m.kind !== 'note' || m.name === name || isLink(m.name)) continue
    const t = relinkNote(readNote(slug, m.name), old, now)
    if (t === null) continue
    writeNote(slug, m.name, t)
    n++
  }
  return n
}

/** Creates a note (in `folder` of notes\, or at the top); returns its name. */
export function createNote(slug: string, title: string, body = '', folder = ''): string {
  const name = freeNoteName(slug, safeRel(folder), `${slugify(title) || 'note'}.md`)
  writeNote(slug, name, `# ${title}\n\n${body}`)
  return name
}

// P5.1 · folders: real folders in notes\ (so VS Code and Obsidian see the same tree). Wiki-links go by title, so moving a
// note never breaks them; pictures are written as images/… and resolved from notes\, so they keep working too.

export function createNoteFolder(slug: string, parent: string, name: string): string {
  const base = safeName(name) || 'New folder'
  const at = (n: string): string => safeRel(parent ? `${parent}/${n}` : n)
  let rel = at(base)
  for (let i = 2; existsSync(notePath(slug, rel)) || skipDir(rel); i++) rel = at(`${base} ${i}`)
  mkdirSync(notePath(slug, rel), { recursive: true })
  return rel
}

/** Moves (or renames) a folder to `to`; returns where it ended up. Its custom order goes with it. */
export function moveNoteFolder(slug: string, from: string, to: string): string {
  from = safeRel(from)
  to = safeRel(to)
  if (!from || !to || to === from || to.startsWith(`${from}/`) || skipDir(to)) return from
  if (existsSync(notePath(slug, to))) throw new Error(`A folder called “${basename(to)}” is already there`)
  mkdirSync(dirname(notePath(slug, to)), { recursive: true })
  renameSync(notePath(slug, from), notePath(slug, to))
  const o = noteOrder(slug)
  const next: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(o)) next[k === from ? to : k.startsWith(`${from}/`) ? to + k.slice(from.length) : k] = v
  next[parentOf(from)] = (next[parentOf(from)] ?? []).filter((e) => e !== `${basename(from)}/`)
  saveNoteOrder(slug, next)
  return to
}

/** Deletes a folder: its notes go to Recently deleted (and come back into it when restored). */
export function deleteNoteFolder(slug: string, folder: string): void {
  folder = safeRel(folder)
  if (!folder || skipDir(folder)) return
  for (const n of listNotes(slug)) if (n.name.startsWith(`${folder}/`)) deleteNote(slug, n.name)
  rmSync(notePath(slug, folder), { recursive: true, force: true })
}

/** Moves a note into `folder` ('' = the top); returns its new name. A page (a note with sub-notes: its folder of the
 *  same name beside it, P5.1) takes them with it; it can't go into its own sub-notes. */
export function moveNote(slug: string, name: string, folder: string): string {
  name = safeRel(name)
  folder = safeRel(folder)
  const sub = subNotesOf(name)
  const hasSub = !!sub && existsSync(notePath(slug, sub))
  if (parentOf(name) === folder || (sub && (folder === sub || folder.startsWith(`${sub}/`)))) return name
  // a name free for the note and, for a page, for its folder too
  let to = freeNoteName(slug, folder, basename(name))
  if (hasSub) {
    const [stem, ext] = splitName(basename(name))
    for (let i = 2; existsSync(notePath(slug, subNotesOf(to)!)) || existsSync(notePath(slug, to)); i++) to = folder ? `${folder}/${stem}-${i}${ext}` : `${stem}-${i}${ext}`
  }
  mkdirSync(dirname(notePath(slug, to)), { recursive: true })
  renameSync(notePath(slug, name), notePath(slug, to))
  if (hasSub) moveNoteFolder(slug, sub!, subNotesOf(to)!)
  return to
}

// P5.1 · custom order (Sort by › Custom): notes\.order.json, per folder ('' = the top), the entries in the order they
// were dragged into: a note's file name, or a folder's name with a trailing '/'. Entries not in it come first, newest
// first, so a new note shows at the top.
const orderPath = (slug: string): string => join(notesDir(slug), '.order.json')
export const noteOrder = (slug: string): Record<string, string[]> => readJson<Record<string, string[]>>(orderPath(slug), {})
export function saveNoteOrder(slug: string, o: Record<string, string[]>): void {
  mkdirSync(notesDir(slug), { recursive: true })
  writeJsonAtomic(orderPath(slug), Object.fromEntries(Object.entries(o).filter(([, v]) => v.length)))
}
export const setNoteOrder = (slug: string, folder: string, entries: string[]): void => saveNoteOrder(slug, { ...noteOrder(slug), [safeRel(folder)]: entries })

/** P5.17 · to-dos dismissed in notes (shared/todos.ts todoKey), in notes\.todos.json */
const todosPath = (slug: string): string => join(notesDir(slug), '.todos.json')
export const dismissedTodos = (slug: string): string[] => readJson<{ dismissed?: string[] }>(todosPath(slug), {}).dismissed ?? []
export function dismissTodo(slug: string, key: string): void {
  const all = dismissedTodos(slug)
  if (!key || all.includes(key)) return
  mkdirSync(notesDir(slug), { recursive: true })
  writeJsonAtomic(todosPath(slug), { dismissed: [...all, key] })
}

/** P5.2 · a pasted or dropped image, saved in notes\images\; returns the path to write in the note (relative to it). */
export function saveNoteImage(slug: string, bytes: Uint8Array, ext: string): string {
  const dir = join(notesDir(slug), 'images')
  mkdirSync(dir, { recursive: true })
  const e = /^(png|jpg|gif|webp|bmp|svg)$/.test(ext) ? ext : 'png'
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
  let name = `pasted-${stamp}.${e}`
  for (let i = 2; existsSync(join(dir, name)); i++) name = `pasted-${stamp}-${i}.${e}`
  const p = join(dir, name)
  writeFileSync(p + '.tmp', bytes)
  renameSync(p + '.tmp', p)
  return `images/${name}`
}

// P5.1 · Recently deleted: deleting a note moves it to notes\.trash\<deleted ms>__<name>; it can be restored or
// deleted for good there, and is removed automatically after 30 days. A plain folder, so it syncs like the notes.
const trashDir = (slug: string): string => join(notesDir(slug), '.trash')
const TRASH_MS = 30 * 24 * 3600 * 1000
const TRASHED = /^(\d{10,})__(.+\.[a-z0-9]+)$/i // a note or a file beside notes (P5.16)

// A note from a folder keeps its folder in the trash name ("methods%2Fsparse.md"), so Restore puts it back there.
const trashedName = (enc: string): string => safeRel(enc.replace(/%2F/gi, '/'))

export function deleteNote(slug: string, name: string): void {
  mkdirSync(trashDir(slug), { recursive: true })
  renameSync(notePath(slug, name), join(trashDir(slug), `${Date.now()}__${safeRel(name).replace(/\//g, '%2F')}`))
}

export function listTrash(slug: string): TrashedNote[] {
  const dir = trashDir(slug)
  if (!existsSync(dir)) return []
  const out: TrashedNote[] = []
  for (const f of readdirSync(dir)) {
    const m = TRASHED.exec(f)
    if (!m) continue
    const deleted = Number(m[1])
    const p = join(dir, f)
    if (Date.now() - deleted > TRASH_MS) {
      unlinkSync(p) // older than 30 days: gone for good
      continue
    }
    if (!kindOf(m[2])) continue
    out.push({
      id: f,
      name: trashedName(m[2]),
      title: noteTitle(kindOf(m[2])!.kind === 'note' ? readFileSync(p, 'utf8') : '', trashedName(m[2])),
      deleted: new Date(deleted).toISOString(),
      expires: new Date(deleted + TRASH_MS).toISOString(),
      size: statSync(p).size
    })
  }
  return out.sort((a, b) => b.deleted.localeCompare(a.deleted))
}

export const readTrashed = (slug: string, id: string): string => readFileSync(join(trashDir(slug), basename(id)), 'utf8')

/** Put a deleted note back; returns its name (with -restored if a note of that name exists again). */
export function restoreNote(slug: string, id: string): string {
  const m = TRASHED.exec(basename(id))
  if (!m) throw new Error('Not a deleted note')
  const orig = trashedName(m[2])
  const [stem, ext] = splitName(orig)
  let name = orig
  for (let i = 1; existsSync(notePath(slug, name)); i++) name = `${stem}-restored${i > 1 ? `-${i}` : ''}${ext}`
  mkdirSync(dirname(notePath(slug, name)), { recursive: true }) // its folder, made again if it was deleted
  renameSync(join(trashDir(slug), basename(id)), notePath(slug, name))
  return name
}

export function purgeNote(slug: string, id: string): void {
  if (!TRASHED.test(basename(id))) throw new Error('Not a deleted note')
  unlinkSync(join(trashDir(slug), basename(id)))
}

// ------------------------------------------------------------------------------------------------ tickets (P11)

export const ticketsDir = (slug: string): string => join(projDir(slug), 'tickets')

/** One markdown file per ticket (shared/tickets.ts); writes live in board.ts. */
export function listTickets(slug: string): Ticket[] {
  const dir = ticketsDir(slug)
  if (!existsSync(dir)) return []
  const out: Ticket[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.md')) continue
    try {
      out.push(parseTicket(readFileSync(join(dir, f), 'utf8'), f.replace(/\.md$/, '')))
    } catch (e) {
      log('warn', 'P11', `unreadable ticket ${f}: ${(e as Error).message}`)
    }
  }
  return out.sort((a, b) => a.rank - b.rank)
}

// ------------------------------------------------------------------------------------------------ outputs

export const outputsDir = (slug: string): string => join(projDir(slug), 'outputs')

export function listOutputs(slug: string): OutputMeta[] {
  return [...listProjectFiles(slug), ...listDecks()].sort((a, b) => b.updated.localeCompare(a.updated))
}

/** The project's own outputs: web pages, PDFs, references.bib, CSVs… (presentations live in stage\, listDecks). */
function listProjectFiles(slug: string): OutputMeta[] {
  const dir = outputsDir(slug)
  if (!existsSync(dir)) return []
  const kind = (f: string): OutputMeta['kind'] => {
    const e = extname(f).toLowerCase()
    return e === '.html' ? 'Web' : e === '.pdf' ? 'PDF' : e === '.tex' || e === '.bib' ? 'LaTeX' : e === '.md' ? 'Markdown' : ['.py', '.js', '.ts', '.ipynb'].includes(e) ? 'Code' : 'Other'
  }
  return readdirSync(dir)
    .filter((f) => !f.startsWith('.') && !f.endsWith('.deck') && statSync(join(dir, f)).isFile())
    .map((f) => {
      const st = statSync(join(dir, f))
      return { name: f, kind: kind(f), updated: st.mtime.toISOString(), size: st.size }
    })
}

// ------------------------------------------------------------------------------------------------ presentations (P10.7)

// Presentations (slide decks and Stage talks) are shared between projects: every one is a folder
// stage\<name>.deck\ in the research root (index.html, assets\, …: self-contained, so it moves as it is), with
// deck.json naming the projects it's linked to (at least one). Older versions kept them in projects\<slug>\outputs\:
// migrateDecks moves them here, linked to that project, at every start (so one made by an older build on another
// computer comes over too). Exports (PDF, web page, video) still land in the project's outputs\.
export const stageDir = (): string => join(researchRoot(), 'stage')
const deckJson = (name: string): string => join(stageDir(), basename(name), 'deck.json')

/** The projects a presentation is linked to. */
export const deckProjects = (name: string): string[] => {
  const p = readJson<{ projects?: unknown }>(deckJson(name), {}).projects
  return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : []
}

export function setDeckProjects(name: string, projects: string[]): string[] {
  const list = [...new Set(projects.filter(Boolean))]
  if (!list.length) throw new Error('A presentation is linked to at least one project')
  const was = readJson<Record<string, unknown>>(deckJson(name), {})
  writeJsonAtomic(deckJson(name), { ...was, projects: list })
  return list
}

/** P10.10 · the feedback notes written after a deck's talks (in its deck.json), newest last. */
export interface DeckFeedback {
  note: string
  project: string
  title: string
  at: string
  practice: boolean
}
export const deckFeedback = (name: string): DeckFeedback[] => {
  const f = readJson<{ feedback?: unknown }>(deckJson(name), {}).feedback
  return Array.isArray(f) ? f.filter((x): x is DeckFeedback => !!x && typeof x === 'object' && typeof (x as DeckFeedback).note === 'string') : []
}
export function addDeckFeedback(name: string, fb: DeckFeedback): void {
  const was = readJson<Record<string, unknown>>(deckJson(name), {})
  writeJsonAtomic(deckJson(name), { ...was, feedback: [...deckFeedback(name), fb].slice(-50) })
}

/** A free name in stage\ for `name` (weekly.deck → weekly-2.deck …). */
export function freeDeckName(name: string): string {
  const stem = basename(name).replace(/\.deck$/, '')
  let n = `${stem}.deck`
  for (let i = 2; existsSync(join(stageDir(), n)); i++) n = `${stem}-${i}.deck`
  return n
}

/** Every presentation, with the projects it's linked to. */
export function listDecks(): OutputMeta[] {
  const dir = stageDir()
  if (!existsSync(dir)) return []
  const out: OutputMeta[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.deck') || f.startsWith('.')) continue
    try {
      const st = statSync(join(dir, f, 'index.html'))
      out.push({ name: f, kind: 'Deck', updated: st.mtime.toISOString(), size: st.size, projects: deckProjects(f) })
    } catch {
      /* not a deck (yet: still syncing) */
    }
  }
  return out
}

/** Moves the presentations still in projects\*\outputs\ (older versions) into stage\, each linked to its project;
 *  a name already taken in stage\ gets -2, -3…. What moved where is kept in stage\.moved.json. */
export function migrateDecks(): number {
  const projects = join(researchRoot(), 'projects')
  if (!existsSync(projects)) return 0
  const moved: { from: string; to: string; project: string; at: string }[] = []
  for (const slug of readdirSync(projects)) {
    const out = join(projects, slug, 'outputs')
    if (slug.startsWith('_') || !existsSync(out)) continue
    for (const f of readdirSync(out)) {
      if (!f.endsWith('.deck') || f.startsWith('.') || !existsSync(join(out, f, 'index.html'))) continue
      const to = freeDeckName(f)
      try {
        mkdirSync(stageDir(), { recursive: true })
        renameSync(join(out, f), join(stageDir(), to))
      } catch (e) {
        log('warn', 'P10.7', `couldn't move ${slug}/outputs/${f} to stage (next start tries again): ${(e as Error).message}`)
        continue
      }
      setDeckProjects(to, [...deckProjects(to), slug])
      moved.push({ from: `projects/${slug}/outputs/${f}`, to: `stage/${to}`, project: slug, at: now() })
    }
    // and the ones in its Recently deleted, into stage\.trash (still linked to it, should they come back)
    const trash = join(out, '.trash')
    if (existsSync(trash))
      for (const f of readdirSync(trash)) {
        if (!f.endsWith('.deck') || !TRASHED_OUT.test(f)) continue
        let to = f
        for (let i = 1; existsSync(join(stageTrash(), to)); i++) to = f.replace(/^(\d+)__/, (_m, ms: string) => `${Number(ms) + i}__`)
        try {
          mkdirSync(stageTrash(), { recursive: true })
          renameSync(join(trash, f), join(stageTrash(), to))
          writeJsonAtomic(join(stageTrash(), to, 'deck.json'), { projects: [slug] })
          moved.push({ from: `projects/${slug}/outputs/.trash/${f}`, to: `stage/.trash/${to}`, project: slug, at: now() })
        } catch (e) {
          log('warn', 'P10.7', `couldn't move ${slug}/outputs/.trash/${f} (next start tries again): ${(e as Error).message}`)
        }
      }
  }
  if (moved.length) {
    const logFile = join(stageDir(), '.moved.json')
    writeJsonAtomic(logFile, [...readJson<unknown[]>(logFile, []), ...moved])
    log('info', 'P10.7', `moved ${moved.length} presentation(s) into stage: ${moved.map((m) => `${m.from} → ${m.to}`).join(', ')}`)
  }
  return moved.length
}

// P10 · Recently deleted for outputs: like notes (outputs\.trash\<ms>__<name>, 30 days); a deck moves as a folder.
const outTrash = (slug: string): string => join(outputsDir(slug), '.trash')
const TRASHED_OUT = /^(\d{10,})__(.+)$/

const stageTrash = (): string => join(stageDir(), '.trash')
const STAGE_ID = 'stage/'

export function deleteOutput(slug: string, name: string): void {
  if (basename(name).endsWith('.deck')) {
    mkdirSync(stageTrash(), { recursive: true })
    renameSync(join(stageDir(), basename(name)), join(stageTrash(), `${Date.now()}__${basename(name)}`))
    return
  }
  mkdirSync(outTrash(slug), { recursive: true })
  renameSync(join(outputsDir(slug), basename(name)), join(outTrash(slug), `${Date.now()}__${basename(name)}`))
}

export function listOutputTrash(slug: string): TrashedOutput[] {
  return [...trashIn(outTrash(slug), ''), ...trashIn(stageTrash(), STAGE_ID)].sort((a, b) => b.deleted.localeCompare(a.deleted))
}

function trashIn(dir: string, prefix: string): TrashedOutput[] {
  if (!existsSync(dir)) return []
  const out: TrashedOutput[] = []
  for (const f of readdirSync(dir)) {
    const m = TRASHED_OUT.exec(f)
    if (!m) continue
    const deleted = Number(m[1])
    if (Date.now() - deleted > TRASH_MS) {
      rmSync(join(dir, f), { recursive: true, force: true }) // older than 30 days: gone for good
      continue
    }
    const kind = m[2].endsWith('.deck') ? 'Deck' : ({ '.html': 'Web', '.pdf': 'PDF', '.tex': 'LaTeX', '.bib': 'LaTeX', '.md': 'Markdown' } as Record<string, TrashedOutput['kind']>)[extname(m[2]).toLowerCase()] ?? 'Other'
    out.push({ id: prefix + f, name: m[2], kind, deleted: new Date(deleted).toISOString(), expires: new Date(deleted + TRASH_MS).toISOString() })
  }
  return out
}

/** Put a deleted output back; returns its name (with -restored if the name is taken again). */
export function restoreOutput(slug: string, id: string): string {
  const m = TRASHED_OUT.exec(basename(id))
  if (!m) throw new Error('Not a deleted output')
  if (m[2].endsWith('.deck')) {
    // a presentation goes back to stage\ (one deleted by an older version, from the project's trash, linked to it)
    const fromStage = id.startsWith(STAGE_ID)
    const name = freeDeckName(m[2])
    mkdirSync(stageDir(), { recursive: true })
    renameSync(join(fromStage ? stageTrash() : outTrash(slug), basename(id)), join(stageDir(), name))
    if (!fromStage || !deckProjects(name).length) setDeckProjects(name, [...deckProjects(name), slug])
    return name
  }
  const ext = m[2].endsWith('.deck') ? '.deck' : extname(m[2])
  const stem = m[2].slice(0, m[2].length - ext.length)
  let name = m[2]
  for (let i = 1; existsSync(join(outputsDir(slug), name)); i++) name = `${stem}-restored${i > 1 ? `-${i}` : ''}${ext}`
  renameSync(join(outTrash(slug), basename(id)), join(outputsDir(slug), name))
  return name
}

export function purgeOutput(slug: string, id: string): void {
  if (!TRASHED_OUT.test(basename(id))) throw new Error('Not a deleted output')
  rmSync(join(id.startsWith(STAGE_ID) ? stageTrash() : outTrash(slug), basename(id)), { recursive: true, force: true })
}

// ------------------------------------------------------------------------------------------------ annotations

const annPath = (id: string): string => join(researchRoot(), 'annotations', `${id}.json`)
export const annotations = (id: string): Annotations => ({ highlights: [], ink: [], notes: [], ...readJson<Partial<Annotations>>(annPath(id), {}) })
export const saveAnnotations = (id: string, a: Annotations): void => writeJsonAtomic(annPath(id), a)

// ------------------------------------------------------------------------------------------------ snapshot for the UI

export function projectData(): ProjectData {
  const project = currentProject()
  const all = allItems()
  const members = new Set(project.members)
  return {
    project,
    items: all.filter((i) => members.has(i.id)).sort((a, b) => b.added.localeCompare(a.added)),
    trails: trails(project.slug),
    activity: activity(project.slug),
    shelf: shelf(project.slug),
    map: mapState(project.slug),
    notes: listNotes(project.slug),
    noteFolders: listNoteFolders(project.slug),
    noteOrder: noteOrder(project.slug),
    todosDismissed: dismissedTodos(project.slug),
    outputs: listOutputs(project.slug),
    tickets: listTickets(project.slug),
    allItems: all,
    researchRoot: researchRoot(),
    codeRoot: codeRoot(),
    macros: { global: readMacros('global'), project: readMacros('project') }
  }
}

// ------------------------------------------------------------------------------------------------ LaTeX macros (P5.6)

const macrosPath = (scope: 'global' | 'project'): string =>
  scope === 'global' ? join(researchRoot(), 'macros.json') : join(projDir(currentProject().slug), 'macros.json')

export const readMacros = (scope: 'global' | 'project'): Macros => cleanMacros(readJson<unknown>(macrosPath(scope), {}))

export function writeMacros(scope: 'global' | 'project', m: Macros): Macros {
  const clean = cleanMacros(m)
  writeJsonAtomic(macrosPath(scope), clean)
  return clean
}

/** What notes in the current project use: global macros, overridden by the project's own. */
export const currentMacros = (): Macros => mergeMacros(readMacros('global'), readMacros('project'))

export function resetCache(): void {
  itemCache = null
}
