// O2 · ingest: detect what was captured, fetch metadata from free public sources, download PDFs into papers\
// (named by citation key), and create the item. Sources: arXiv API, Crossref, YouTube oEmbed, GitHub API, the page
// itself (citation_* / og: meta tags). No accounts or keys needed.
import { copyFileSync, createWriteStream, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { DetectResult, Item, SaveOptions } from '@shared/types'
import { addMember, addTrail, allItems, currentProject, findDuplicate, getItem, newItem, putItem, researchRoot, toStoredPath, updateItem } from './data'
import { PAPER_STYLES, blankPdf, type PaperStyle } from '@shared/blankPdf'
import { sameWork } from '@shared/dupes'
import { isFollow } from '@shared/journeys'
import { isAbs } from '@shared/paths'
import { log } from './logger'

const UA = 'mille-X research tool (https://github.com/Ben-Eze/mille-x)'

const ARXIV_RE = /arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})(v\d+)?/i
const ARXIV_ID_RE = /^(?:arxiv:)?\s*(\d{4}\.\d{4,5})(v\d+)?$/i
const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;)])/
const YT_RE = /(?:youtube\.com\/watch\?[^\s]*v=|youtu\.be\/)([\w-]{6,})/i
const GH_RE = /github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#]|$)/i

export function arxivId(s: string): string | null {
  return s.match(ARXIV_RE)?.[1] ?? s.trim().match(ARXIV_ID_RE)?.[1] ?? null
}

/** Quick, offline classification for the capture box. */
export function detect(raw: string): DetectResult | null {
  const s = raw.trim()
  if (!s) return null
  const ax = arxivId(s)
  if (ax) return { type: 'Paper', title: `arXiv:${ax}`, sub: 'Title, authors and PDF come from arXiv on save', input: `arXiv:${ax}` }
  const doi = s.match(DOI_RE)?.[1]
  if (doi && !/^https?:\/\/(?!doi\.org|dx\.doi\.org)/i.test(s)) return { type: 'Paper', title: `DOI ${doi}`, sub: 'Metadata from Crossref; get the PDF through your browser session', input: `doi:${doi}` }
  if (YT_RE.test(s)) return { type: 'Video', title: 'YouTube video', sub: 'Title and channel from YouTube', input: s }
  const gh = s.match(GH_RE)
  if (gh) return { type: 'Repo', title: `${gh[1]}/${gh[2]}`, sub: 'GitHub repository · browse or clone into the code folder', input: s }
  if (/^[a-z]:\\|^\\\\|^\/|^file:/i.test(s)) return { type: 'Local PDF', title: basename(s.replace(/^file:\/+/, '')), sub: 'Copied into papers/ so every computer can open it', input: s.replace(/^file:\/+/, '') }
  if (/^(https?:\/\/|www\.)/i.test(s) || /^[\w-]+(\.[\w-]+)+\/\S*$/.test(s)) return { type: 'Web page', title: s.replace(/^https?:\/\//, '').split('/')[0], sub: 'Title, authors and dates read from the page', input: /^https?:/i.test(s) ? s : `https://${s}` }
  return { type: 'Snippet', title: s.slice(0, 70) + (s.length > 70 ? '…' : ''), sub: 'Text snippet', input: s }
}

// ------------------------------------------------------------------------------------------------ citation keys

const STOP = new Set(['a', 'an', 'the', 'on', 'of', 'for', 'and', 'in', 'to', 'with', 'from', 'towards', 'toward', 'via', 'is', 'are', 'at', 'by', 'using', 'learning'])

function ascii(s: string): string {
  return s.normalize('NFKD').replace(/[^\w]/g, '').toLowerCase()
}

/** P9.5: authorYEARword, collision suffix a/b/c… */
export function citeKey(authors: string[], year: number | undefined, title: string, taken = new Set(allItems().map((i) => i.key).filter(Boolean) as string[])): string {
  const first = authors[0] ?? ''
  const last = first.includes(',') ? first.split(',')[0] : first.trim().split(/\s+/).pop() ?? ''
  const words = title.toLowerCase().replace(/[^\w\s-]/g, ' ').split(/[\s-]+/).filter((w) => w && !STOP.has(w))
  // Prefer a distinctive word: a name-like token (e.g. "graphcast", "weatherbench") when the title has a colon.
  const lead = title.includes(':') ? title.split(':')[0].trim().split(/\s+/)[0] : words[0]
  const base = `${ascii(last) || 'anon'}${year ?? 'nd'}${ascii(lead ?? words[0] ?? 'item').slice(0, 20)}`
  if (!taken.has(base)) return base
  for (const c of 'abcdefghijklmnopqrstuvwxyz') if (!taken.has(base + c)) return base + c
  return base + Date.now()
}

// ------------------------------------------------------------------------------------------------ fetchers

async function get(url: string, accept?: string): Promise<Response> {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...(accept ? { Accept: accept } : {}) }, redirect: 'follow', signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${new URL(url).host}`)
  return r
}

const decode = (s: string): string =>
  s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ').trim()

interface Meta {
  title: string
  authors: string[]
  year?: number
  venue?: string
  abstract?: string
  doi?: string
  arxiv?: string
  pdf?: string
  url?: string
  site?: string
}

async function fromArxiv(id: string): Promise<Meta> {
  const xml = await (await get(`https://export.arxiv.org/api/query?id_list=${id}`)).text()
  const entry = xml.split('<entry>')[1]
  if (!entry) throw new Error(`arXiv has no paper ${id}`)
  const tag = (t: string): string | undefined => entry.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]
  const authors = [...entry.matchAll(/<author>\s*<name>([^<]+)<\/name>/g)].map((m) => decode(m[1]))
  const doi = tag('arxiv:doi')
  return {
    title: decode(tag('title') ?? id),
    authors,
    year: Number((tag('published') ?? '').slice(0, 4)) || undefined,
    venue: tag('arxiv:journal_ref') ? decode(tag('arxiv:journal_ref')!) : 'arXiv',
    abstract: tag('summary') ? decode(tag('summary')!) : undefined,
    doi: doi ? decode(doi) : undefined,
    arxiv: id,
    pdf: `https://arxiv.org/pdf/${id}`,
    url: `https://arxiv.org/abs/${id}`
  }
}

async function fromCrossref(doi: string): Promise<Meta> {
  const j = (await (await get(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, 'application/json')).json()) as { message: Record<string, unknown> }
  const m = j.message as {
    title?: string[]
    author?: { given?: string; family?: string; name?: string }[]
    issued?: { 'date-parts'?: number[][] }
    'container-title'?: string[]
    abstract?: string
    URL?: string
    link?: { URL: string; 'content-type'?: string }[]
  }
  return {
    title: decode(m.title?.[0] ?? doi),
    authors: (m.author ?? []).map((a) => (a.family ? `${a.given ?? ''} ${a.family}`.trim() : a.name ?? '')).filter(Boolean),
    year: m.issued?.['date-parts']?.[0]?.[0],
    venue: m['container-title']?.[0],
    abstract: m.abstract ? decode(m.abstract) : undefined,
    doi,
    url: m.URL ?? `https://doi.org/${doi}`,
    pdf: m.link?.find((l) => l['content-type'] === 'application/pdf')?.URL
  }
}

async function fromYouTube(url: string): Promise<Meta> {
  const j = (await (await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`)).json()) as { title: string; author_name: string }
  return { title: j.title, authors: [j.author_name], url, site: 'YouTube', venue: 'YouTube', year: new Date().getFullYear() }
}

async function fromGitHub(owner: string, repo: string): Promise<Meta> {
  const j = (await (await get(`https://api.github.com/repos/${owner}/${repo}`, 'application/vnd.github+json')).json()) as { full_name: string; description?: string; owner: { login: string }; created_at?: string; html_url: string }
  return { title: j.full_name, authors: [j.owner.login], abstract: j.description, year: j.created_at ? Number(j.created_at.slice(0, 4)) : undefined, url: j.html_url, site: 'GitHub', venue: 'GitHub repository' }
}

/** Reads citation_* (Google Scholar), Dublin Core and Open Graph tags from a page. */
export function parsePageMeta(html: string, url: string): Meta {
  const metas: Record<string, string[]> = {}
  for (const m of html.matchAll(/<meta\s+[^>]*?(?:name|property)\s*=\s*["']([^"']+)["'][^>]*?content\s*=\s*["']([^"']*)["'][^>]*>/gi)) (metas[m[1].toLowerCase()] ??= []).push(decode(m[2]))
  for (const m of html.matchAll(/<meta\s+[^>]*?content\s*=\s*["']([^"']*)["'][^>]*?(?:name|property)\s*=\s*["']([^"']+)["'][^>]*>/gi)) (metas[m[2].toLowerCase()] ??= []).push(decode(m[1]))
  return metaFromTags(metas, html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], url)
}

export function metaFromTags(metas: Record<string, string | string[]>, pageTitle: string | undefined, url: string): Meta {
  const all = (k: string): string[] => {
    const v = metas[k]
    return v === undefined ? [] : Array.isArray(v) ? v : [v]
  }
  const one = (...ks: string[]): string | undefined => ks.map((k) => all(k)[0]).find(Boolean)
  const date = one('citation_publication_date', 'citation_date', 'dc.date', 'article:published_time', 'citation_online_date')
  const host = new URL(url).hostname.replace(/^www\./, '')
  return {
    title: one('citation_title', 'dc.title', 'og:title', 'twitter:title') ?? (pageTitle ? decode(pageTitle) : host),
    authors: all('citation_author').length ? all('citation_author') : all('dc.creator').length ? all('dc.creator') : one('author') ? [one('author')!] : [],
    year: date ? Number(date.match(/\d{4}/)?.[0]) || undefined : undefined,
    venue: one('citation_journal_title', 'citation_conference_title', 'og:site_name') ?? host,
    abstract: one('citation_abstract', 'description', 'og:description'),
    doi: one('citation_doi', 'dc.identifier')?.replace(/^doi:/i, '').match(DOI_RE)?.[1],
    arxiv: one('citation_arxiv_id'),
    pdf: one('citation_pdf_url'),
    url,
    site: one('og:site_name') ?? host
  }
}

async function fromWeb(url: string): Promise<Meta> {
  const r = await get(url, 'text/html,application/xhtml+xml')
  if ((r.headers.get('content-type') ?? '').includes('application/pdf')) return { title: basename(new URL(url).pathname) || url, authors: [], url, pdf: url }
  return parsePageMeta(await r.text(), r.url || url)
}

/** P5.9: a name for a link in a note: the paper's / video's / repo's / page's title (null if it can't be read). */
export async function linkTitle(url: string): Promise<string | null> {
  try {
    const d = detect(url)
    if (!d || d.type === 'Snippet' || d.type === 'Local PDF') return null
    const ax = arxivId(d.input)
    const doi = d.input.startsWith('doi:') ? d.input.slice(4) : undefined
    const gh = d.type === 'Repo' ? d.input.match(GH_RE) : null
    const work = ax ? fromArxiv(ax) : doi ? fromCrossref(doi) : d.type === 'Video' ? fromYouTube(d.input) : gh ? fromGitHub(gh[1], gh[2]) : fromWeb(d.input)
    const m = await Promise.race([work, new Promise<null>((r) => setTimeout(() => r(null), 8000))])
    const t = m?.title?.trim()
    return t && !/^(arXiv:|DOI )/.test(t) ? t.slice(0, 200) : null
  } catch {
    return null
  }
}

/** Download a PDF into papers\<key>.pdf. Returns the stored path or undefined if it wasn't a PDF. */
export async function downloadPdf(url: string, key: string): Promise<string | undefined> {
  const dir = join(researchRoot(), 'papers')
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, `${key}.pdf`)
  if (existsSync(dest)) return toStoredPath(dest)
  try {
    const r = await get(url, 'application/pdf')
    if (!(r.headers.get('content-type') ?? '').includes('pdf') || !r.body) return undefined
    const tmp = dest + '.part'
    await pipeline(Readable.fromWeb(r.body as never), createWriteStream(tmp))
    if (statSync(tmp).size < 1000) return undefined
    renameSync(tmp, dest)
    log('info', 'O2', `PDF saved: papers\\${key}.pdf`)
    return toStoredPath(dest)
  } catch (e) {
    log('warn', 'O2', `PDF download failed (${url}): ${(e as Error).message}`)
    return undefined
  }
}

// ------------------------------------------------------------------------------------------------ save

/** The item a save was followed from, only when it really was a follow (links-v2: never what happened to be in focus). */
const followedFrom = (opts: SaveOptions): string | undefined =>
  opts.openedFrom && isFollow({ from: opts.openedFrom, how: opts.how ?? 'link', why: opts.why }) ? opts.openedFrom : undefined

function attach(it: Item, opts: SaveOptions): Item {
  const p = currentProject()
  addMember(p.slug, it.id)
  const from = followedFrom(opts)
  addTrail(p.slug, from && from !== it.id ? { item: it.id, from, how: opts.how ?? 'link', why: opts.why } : { item: it.id, how: opts.how === 'open' || opts.how === 'phone' || opts.how === 'start' ? opts.how : 'capture' })
  return it
}

/** O2 Save: turns any captured input into an item in the current project (or finds the existing one). */
export async function save(input: string, opts: SaveOptions = {}): Promise<Item> {
  const d = detect(input)
  if (!d) throw new Error('Nothing to save')
  const project = currentProject()
  const base = { openedFrom: followedFrom(opts), tags: opts.tags ?? [], note: opts.note, home: project.slug }

  if (d.type === 'Snippet') return attach(putItem(newItem({ type: 'snippet', title: d.input.slice(0, 120), abstract: d.input, ...base })), opts)

  if (d.type === 'Local PDF') return addLocalFile(d.input, { ...opts })

  let meta: Meta
  let type: Item['type'] = 'web'
  const ax = arxivId(d.input)
  const doi = d.input.startsWith('doi:') ? d.input.slice(4) : undefined
  if (ax) {
    meta = await fromArxiv(ax)
    type = 'paper'
  } else if (doi) {
    meta = await fromCrossref(doi)
    type = 'paper'
  } else if (d.type === 'Video') {
    meta = await fromYouTube(d.input)
    type = 'video'
  } else if (d.type === 'Repo') {
    const gh = d.input.match(GH_RE)!
    meta = await fromGitHub(gh[1], gh[2])
    type = 'repo'
  } else {
    meta = opts.meta ? metaFromTags(opts.meta, undefined, d.input) : await fromWeb(d.input)
    if (meta.arxiv) {
      meta = { ...(await fromArxiv(meta.arxiv)), url: d.input }
      type = 'paper'
    } else if (meta.doi) {
      try {
        meta = { ...meta, ...(await fromCrossref(meta.doi)), pdf: meta.pdf, url: d.input }
      } catch {
        /* keep page metadata */
      }
      type = 'paper'
    }
  }

  const dup = findDuplicate({ arxiv: meta.arxiv, doi: meta.doi, url: meta.url })
  if (dup) {
    log('info', 'O2', `already in library: ${dup.key ?? dup.title}`)
    return attach(dup, opts)
  }
  // P2.5: the link of a PDF already in the library (same title, or the PDF was downloaded from this link): one item
  const cand = { id: '', type, title: meta.title, url: meta.url, doi: meta.doi, arxiv: meta.arxiv }
  const pdf = allItems().find((i) => !i.url && sameWork(cand, i))
  if (pdf) {
    const fill: Partial<Item> = { url: meta.url }
    if (!pdf.authors.length && meta.authors.length) fill.authors = meta.authors
    for (const k of ['year', 'venue', 'abstract', 'doi', 'arxiv', 'site'] as const) if (!pdf[k] && meta[k]) Object.assign(fill, { [k]: meta[k] })
    if (type === 'paper') fill.type = 'paper'
    const it = updateItem(pdf.id, fill)
    log('info', 'P2.5', `link ${meta.url} added to ${it.key ?? it.title}`)
    return attach(it, opts)
  }
  const keyWho = meta.authors.length ? meta.authors : [(meta.site ?? '').replace(/\.(com|org|net|io|ai|google)$/i, '').split('.').pop() ?? '']
  const key = citeKey(keyWho, meta.year, type === 'repo' ? meta.title.split('/').pop() ?? meta.title : meta.title)
  let it = newItem({ type, title: meta.title, authors: meta.authors, year: meta.year, venue: meta.venue, abstract: meta.abstract, doi: meta.doi, arxiv: meta.arxiv, url: meta.url, site: meta.site, key, ...base })
  putItem(it)
  attach(it, opts)
  log('info', 'O2', `saved ${type}: ${key} · ${meta.title}`)
  if (meta.pdf) {
    const file = await downloadPdf(meta.pdf, key)
    if (file) it = updateItem(it.id, { file })
  }
  return it
}

/** Copy (or move) a file into papers\ under a name no other file there has. Returns its absolute path. */
function intoPapers(path: string, name: string, move: boolean): string {
  const dir = join(researchRoot(), 'papers')
  mkdirSync(dir, { recursive: true })
  const ext = extname(path).toLowerCase()
  let dest = join(dir, name + ext)
  for (let i = 2; existsSync(dest); i++) dest = join(dir, `${name}-${i}${ext}`)
  if (move) {
    try {
      renameSync(path, dest)
      return dest
    } catch {
      /* across drives: copy (the original stays where it was) */
    }
  }
  copyFileSync(path, dest)
  return dest
}

/** A file outside the research root exists on one computer only, so it is never referenced in place (P2, OneDrive). */
function outsideRoot(abs: string): boolean {
  return isAbs(toStoredPath(abs))
}

/** Add a local file (PDF, .md, .txt). Files outside the research root are copied into papers\ (moved with `move`, the
 *  P3.4 download catch), so every computer that syncs the root can open them. */
export function addLocalFile(path: string, opts: SaveOptions = {}): Item {
  const ext = extname(path).toLowerCase()
  const title = basename(path, ext).replace(/[_-]+/g, ' ')
  const name = citeKey([], undefined, title, new Set()) // the file's name in papers\ (the item's key may get a suffix)
  // Added before, back when files were referenced in place: copy it in now.
  const old = findDuplicate({ file: toStoredPath(path) })
  if (old) return attach(adoptFiles(old), opts)
  // P2.5 one work, one item: a PDF of something already saved as a link (downloaded from it, or the same title)
  // becomes that item's PDF instead of a second item.
  const cand = { id: '', type: 'pdf' as const, title, file: path }
  const target = opts.separate ? undefined : (opts.attachTo ? getItem(opts.attachTo) : undefined) ?? allItems().find((i) => !i.file && sameWork(cand, i))
  if (target && !target.file && ext === '.pdf') {
    const file = outsideRoot(path) || opts.move ? intoPapers(path, target.key || name, !!opts.move) : path
    const it = updateItem(target.id, { file: toStoredPath(file), ...(target.type === 'web' ? { type: 'pdf' as const } : {}) })
    log('info', 'P2.5', `PDF ${basename(path)} attached to ${it.key ?? it.title}`)
    return attach(it, { ...opts, openedFrom: opts.openedFrom === it.id ? undefined : opts.openedFrom })
  }
  let stored = path
  if (outsideRoot(path) || (opts.move && ext === '.pdf')) {
    const same = join(researchRoot(), 'papers', name + ext) // the same file added again
    stored = existsSync(same) && statSync(same).size === statSync(path).size ? same : intoPapers(path, name, !!opts.move)
  }
  const dup = findDuplicate({ file: toStoredPath(stored) })
  if (dup) return attach(dup, opts)
  const it = putItem(newItem({ type: 'pdf', title, file: toStoredPath(stored), key: citeKey([], undefined, title), tags: opts.tags ?? [], openedFrom: followedFrom(opts), home: currentProject().slug }))
  log('info', 'O2', `added local file: ${basename(stored)}`)
  return attach(it, opts)
}

/** P2.6 · a new PDF of blank, lined or squared A4 pages in papers\, to write on (the iPad's Pencil, the laptop's
 *  ink): an item like any PDF, marked Reading (so it's on the iPad's reading list). */
export function createBlankPdf(style: PaperStyle, opts: { title?: string; pages?: number; device?: string } = {}): Item {
  const when = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const kind = opts.device === 'ipad' ? 'iPad note' : `${PAPER_STYLES.find((p) => p.id === style)?.label ?? 'Blank'} paper`
  const title = opts.title?.trim() || `${kind} · ${when}`
  const pages = opts.pages ?? 5 // more: the iPad adds pages anywhere (D1.3)
  const dir = join(researchRoot(), 'papers')
  mkdirSync(dir, { recursive: true })
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const name = `${kind.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
  let dest = join(dir, `${name}.pdf`)
  for (let i = 2; existsSync(dest); i++) dest = join(dir, `${name}-${i}.pdf`)
  writeFileSync(dest + '.tmp', Buffer.from(blankPdf(style, pages, title), 'latin1'))
  renameSync(dest + '.tmp', dest)
  const it = putItem(newItem({ type: 'pdf', title, file: toStoredPath(dest), status: 'reading', tags: [], home: currentProject().slug, paper: { style, pages } }))
  log('info', 'P2.6', `new ${style} paper: ${basename(dest)} (${pages} pages)`)
  return attach(it, { how: opts.device === 'ipad' ? 'phone' : 'capture' })
}

/** P2.5: get the PDF of an item saved as a link, for offline reading and highlights. Tries the link itself (a PDF,
 *  or a page that names its PDF), then arXiv. Returns the item (with `file` when it worked). */
export async function fetchPdfFor(id: string): Promise<Item> {
  const it = getItem(id)
  if (!it) throw new Error('No such item')
  if (it.file) return it
  const key = it.key || citeKey(it.authors, it.year, it.title)
  const tries: string[] = []
  if (it.url) {
    try {
      const m = await fromWeb(it.url)
      if (m.pdf) tries.push(m.pdf)
    } catch {
      /* page unreachable: try the others */
    }
  }
  if (it.arxiv) tries.push(`https://arxiv.org/pdf/${it.arxiv}`)
  for (const u of tries) {
    const file = await downloadPdf(u, key)
    if (file) return updateItem(id, { file, ...(it.type === 'web' ? { type: 'pdf' as const } : {}) })
  }
  throw new Error(it.url ? "Couldn't find a PDF at that link · download it in the Browser and it attaches to this item" : 'This item has no link to fetch a PDF from')
}

/** Items added before local files were copied in point at a file outside the research root (e.g. a Mac's Downloads),
 *  which only that computer has. On the computer that has it, copy it into papers\ so every computer sees it. */
export function adoptFiles(it: Item): Item {
  const patch: Partial<Item> = {}
  for (const k of ['file'] as const) {
    const s = it[k]
    if (!s || !isAbs(s)) continue
    const rel = toStoredPath(s)
    if (!isAbs(rel)) {
      patch[k] = rel // inside the root after all: store it relative
      continue
    }
    if (!existsSync(s) || !outsideRoot(s)) continue // on another computer (adopted when mille-X runs there)
    try {
      patch[k] = toStoredPath(intoPapers(s, it.key || 'file', false))
      log('info', 'O2', `copied ${basename(s)} into papers\\ so other computers can open it`)
    } catch (e) {
      log('warn', 'O2', `couldn't copy ${s} into papers\\: ${(e as Error).message}`)
    }
  }
  return Object.keys(patch).length ? updateItem(it.id, patch) : it
}

/** adoptFiles for every item; the number changed. */
export function adoptAllFiles(): number {
  let n = 0
  for (const it of allItems()) if (adoptFiles(it) !== it) n++
  return n
}

/** Point an item at a file the user picked (its old one is on another computer): copied into papers\. */
export function relinkFile(it: Item, path: string): Item {
  const file = toStoredPath(outsideRoot(path) ? intoPapers(path, it.key || 'file', false) : path)
  return updateItem(it.id, { file, ...(it.type === 'web' && /\.pdf$/i.test(path) ? { type: 'pdf' as const } : {}) })
}

/** Minimal BibTeX import (P2.1: Zotero / Research Rabbit exports). */
export function importBibtex(text: string): Item[] {
  const out: Item[] = []
  const project = currentProject()
  for (const m of text.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g)) {
    const fields: Record<string, string> = {}
    for (const f of m[3].matchAll(/(\w+)\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g)) fields[f[1].toLowerCase()] = (f[2] ?? f[3] ?? f[4] ?? '').replace(/[{}]/g, '').trim()
    if (!fields.title) continue
    const meta = { doi: fields.doi, arxiv: fields.eprint && /\d{4}\.\d{4,5}/.test(fields.eprint) ? fields.eprint : undefined, url: fields.url }
    const dup = findDuplicate(meta)
    if (dup) {
      addMember(project.slug, dup.id)
      continue
    }
    const authors = (fields.author ?? '').split(/\s+and\s+/).map((a) => a.trim()).filter(Boolean)
    const it = putItem(newItem({ type: m[1].toLowerCase() === 'misc' && fields.url ? 'web' : 'paper', title: fields.title, authors, year: Number(fields.year) || undefined, venue: fields.journal ?? fields.booktitle ?? fields.publisher, key: m[2], ...meta, tags: [], home: project.slug }))
    addMember(project.slug, it.id)
    out.push(it)
  }
  log('info', 'P2', `imported ${out.length} entries from BibTeX`)
  return out
}
