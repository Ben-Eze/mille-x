// P2.5 · One work, one item. A paper (or book, page…) can be a link, a PDF, or both: both means one item with `url`
// and `file` (read online when you want it light; the PDF for offline reading and highlights). Two items that are the
// same work are duplicates; this finds them and picks which one to keep (main merges them, dedupe.ts).
import type { Item } from './types'

export const normTitle = (t: string): string =>
  t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim() // NFKD splits off accents, which then go

/** The file name a link points at, when it's a PDF ("grl_book.pdf"), else ''. */
export function urlFileName(url?: string): string {
  if (!url) return ''
  try {
    const b = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '').toLowerCase()
    return /\.pdf$/.test(b) && b.length > 5 ? b : ''
  } catch {
    return ''
  }
}

/** The name of a stored file ("grl_book.pdf"), either separator. */
export const fileName = (f?: string): string => (f ? (f.split(/[\\/]/).pop() ?? '').toLowerCase() : '')

const WORKS = new Set<Item['type']>(['paper', 'pdf', 'web'])

/** Why two items are the same work, or null. Never pairs two items that each have a different PDF and no shared
 *  identifier: merging those would hide one of the files. */
export function sameWork(a: Pick<Item, 'id' | 'type' | 'title' | 'url' | 'file' | 'doi' | 'arxiv'>, b: typeof a): string | null {
  if (a.id === b.id || !WORKS.has(a.type) || !WORKS.has(b.type)) return null
  if (a.arxiv && a.arxiv === b.arxiv) return 'same arXiv id'
  if (a.doi && b.doi && a.doi.toLowerCase() === b.doi.toLowerCase()) return 'same DOI'
  if (a.file && b.file && a.file !== b.file) return null
  if (a.url && a.url === b.url) return 'same link'
  const [ua, ub, fa, fb] = [urlFileName(a.url), urlFileName(b.url), fileName(a.file), fileName(b.file)]
  // A PDF downloaded from a link keeps the link's file name (…/GRL_Book.pdf → Downloads/GRL_Book.pdf)
  if ((ua && ua === fb && !a.file) || (ub && ub === fa && !b.file)) return 'the PDF was downloaded from the link'
  const ta = normTitle(a.title)
  if (ta.length >= 12 && ta === normTitle(b.title)) return 'same title'
  return null
}

const score = (it: Item): number =>
  (it.doi || it.arxiv ? 4 : 0) + (it.type === 'paper' ? 2 : 0) + (it.authors.length ? 1 : 0) + (it.year ? 1 : 0) + (it.key && !/^anon/.test(it.key) ? 1 : 0)

/** Which of two duplicates to keep: the one with better metadata, else the older one. */
export function keeper(a: Item, b: Item): [keep: Item, drop: Item] {
  const d = score(a) - score(b)
  if (d !== 0) return d > 0 ? [a, b] : [b, a]
  return a.added <= b.added ? [a, b] : [b, a]
}

export interface DupPair {
  keep: Item
  drop: Item
  why: string
}

/** Every duplicate pair among items (each item in at most one pair, so merging them all is safe in one go). */
export function duplicatePairs(items: Item[]): DupPair[] {
  const out: DupPair[] = []
  const used = new Set<string>()
  const sorted = [...items].sort((x, y) => x.added.localeCompare(y.added))
  for (let i = 0; i < sorted.length; i++) {
    if (used.has(sorted[i].id)) continue
    for (let j = i + 1; j < sorted.length; j++) {
      if (used.has(sorted[j].id)) continue
      const why = sameWork(sorted[i], sorted[j])
      if (!why) continue
      const [keep, drop] = keeper(sorted[i], sorted[j])
      out.push({ keep, drop, why })
      used.add(keep.id).add(drop.id)
      break
    }
  }
  return out
}

/** The fields of one item after merging another into it: the kept item's values win, the other fills the gaps. */
export function mergedFields(keep: Item, drop: Item): Item {
  const order = ['unread', 'reading', 'read', 'key'] as const
  const out: Item = {
    ...drop,
    ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined && v !== null && v !== '')),
    authors: keep.authors.length ? keep.authors : drop.authors,
    tags: [...new Set([...keep.tags, ...drop.tags])],
    status: order[Math.max(order.indexOf(keep.status), order.indexOf(drop.status))],
    added: keep.added < drop.added ? keep.added : drop.added,
    opened: (keep.opened ?? '') > (drop.opened ?? '') ? keep.opened : drop.opened,
    id: keep.id
  }
  // A link plus a PDF is a document: a web page that turns out to be a PDF reads as one.
  if (keep.type === 'paper' || drop.type === 'paper') out.type = 'paper'
  else if (out.file && out.type === 'web') out.type = 'pdf'
  // The opened-from link can't point at itself or at the item merged away.
  const from = keep.openedFrom && keep.openedFrom !== drop.id ? keep.openedFrom : drop.openedFrom
  out.openedFrom = from && from !== keep.id && from !== drop.id ? from : undefined
  if (/^anon/.test(keep.key ?? '') && drop.key && !/^anon/.test(drop.key)) out.key = drop.key
  return out
}
