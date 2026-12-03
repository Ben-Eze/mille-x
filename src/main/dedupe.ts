// P2.5 · Merge two items that are the same work (shared/dupes.ts) into one: the kept item gets the other's link or
// PDF, metadata it lacked, highlights, and every reference to it (projects, trails, map, shelf, tickets, notes).
// The merged-away item's JSON is kept in items/.merged/ so nothing is lost.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { Annotations, Clip, Item, MapState, Project, TrailEvent } from '@shared/types'
import { mergedFields } from '@shared/dupes'
import { writeJsonAtomic } from './config'
import * as D from './data'
import { log } from './logger'

const readJson = <T>(p: string, fallback: T): T => {
  try {
    return JSON.parse(readFileSync(p, 'utf8')) as T
  } catch {
    return fallback
  }
}
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export interface MergeResult {
  item: Item
  /** notes whose @key citations were rewritten to the kept item's key */
  notes: number
}

export function mergeItems(keepId: string, dropId: string): MergeResult {
  const keep = D.getItem(keepId)
  const drop = D.getItem(dropId)
  if (!keep || !drop) throw new Error('Both items must exist')
  if (keepId === dropId) throw new Error('Pick two different items')
  const root = D.researchRoot()
  const merged = mergedFields(keep, drop)
  const swap = (id: string | undefined): string | undefined => (id === dropId ? keepId : id)

  // Highlights, ink and margin notes
  const a = D.annotations(keepId)
  const b = D.annotations(dropId)
  if (b.highlights.length || b.ink.length || b.notes.length || b.objects?.length) {
    const ann: Annotations = { ...a, highlights: [...a.highlights, ...b.highlights], ink: [...a.ink, ...b.ink], notes: [...a.notes, ...b.notes], objects: [...(a.objects ?? []), ...(b.objects ?? [])] }
    D.saveAnnotations(keepId, ann)
  }

  // Other items opened from the dropped one
  for (const it of D.allItems()) if (it.openedFrom === dropId && it.id !== keepId) D.updateItem(it.id, { openedFrom: keepId })

  let notes = 0
  const oldKey = drop.key && drop.key !== merged.key ? drop.key : null
  const projects = join(root, 'projects')
  for (const slug of existsSync(projects) ? readdirSync(projects) : []) {
    const dir = join(projects, slug)
    const pj = join(dir, 'project.json')
    if (!existsSync(pj)) continue
    const p = readJson<Project | null>(pj, null)
    if (p?.members?.includes(dropId)) writeJsonAtomic(pj, { ...p, members: [...new Set(p.members.map((m) => swap(m)!))] })

    const tj = join(dir, 'trails.json')
    const trails = readJson<TrailEvent[]>(tj, [])
    if (trails.some((e) => e.item === dropId || e.from === dropId)) {
      const out = trails.map((e) => ({ ...e, item: swap(e.item)!, from: swap(e.from) })).map((e) => (e.from === e.item ? { ...e, from: undefined } : e))
      writeJsonAtomic(tj, out.filter((e, i) => i === 0 || !(e.item === out[i - 1].item && e.from === out[i - 1].from)))
    }

    const mj = join(dir, 'map.json')
    if (existsSync(mj)) {
      const m = readJson<Partial<MapState>>(mj, {})
      const text = JSON.stringify(m)
      if (text.includes(`"${dropId}"`)) {
        const positions = { ...(m.positions ?? {}) }
        if (positions[dropId] && !positions[keepId]) positions[keepId] = positions[dropId]
        delete positions[dropId]
        const themeOf = { ...(m.themeOf ?? {}) }
        if (themeOf[dropId] && !themeOf[keepId]) themeOf[keepId] = themeOf[dropId]
        delete themeOf[dropId]
        const links = (m.links ?? []).map(([x, y, l]) => [swap(x)!, swap(y)!, l] as [string, string, string]).filter(([x, y]) => x !== y)
        const threads = (m.threads ?? []).map((t) => ({ ...t, items: [...new Set(t.items.map((i) => swap(i)!))] }))
        writeJsonAtomic(mj, { ...m, positions, themeOf, links, threads })
      }
    }

    const sj = join(dir, 'shelf.json')
    const shelf = readJson<Clip[]>(sj, [])
    if (shelf.some((c) => c.srcItem === dropId)) writeJsonAtomic(sj, shelf.map((c) => ({ ...c, srcItem: swap(c.srcItem) })))

    // Tickets (markdown) refer to items by id; ids are unique, so a plain replace is exact.
    const td = join(dir, 'tickets')
    for (const f of existsSync(td) ? readdirSync(td).filter((f) => f.endsWith('.md')) : []) {
      const t = readFileSync(join(td, f), 'utf8')
      if (t.includes(dropId)) D.writeTextAtomic(join(td, f), t.split(dropId).join(keepId))
    }

    // Notes cite by key: @oldkey → @newkey
    const nd = join(dir, 'notes')
    if (oldKey && existsSync(nd)) {
      const re = new RegExp(`@${esc(oldKey)}(?![\\w-])`, 'g')
      for (const f of readdirSync(nd).filter((f) => f.endsWith('.md'))) {
        const t = readFileSync(join(nd, f), 'utf8')
        const u = t.replace(re, `@${merged.key}`)
        if (u !== t) {
          D.writeTextAtomic(join(nd, f), u)
          notes++
        }
      }
    }
  }

  const item = D.putItem(merged)
  // Keep the merged-away item's record, out of the library
  const bin = join(root, 'items', '.merged')
  mkdirSync(bin, { recursive: true })
  writeJsonAtomic(join(bin, `${dropId}.json`), { ...drop, mergedInto: keepId, mergedAt: new Date().toISOString() })
  D.forgetItem(dropId)
  const annDrop = join(root, 'annotations', `${dropId}.json`)
  if (existsSync(annDrop)) renameSync(annDrop, join(bin, `${dropId}.annotations.json`))
  log('info', 'P2.5', `merged ${drop.key ?? drop.title} into ${item.key ?? item.title}${notes ? ` (${notes} notes re-cited)` : ''}`)
  return { item, notes }
}
