// P1.7 · Who cites whom among your papers: the reference lists of the project's PDFs, read in the background (one PDF
// at a time, after the app has settled) and cached on this computer (localStorage; rebuilt from the PDFs whenever
// needed, like the search index). Around, the Map and the side pane read it through useRefIndex().
import { useMemo } from 'react'
import { create } from 'zustand'
import type { Item } from '@shared/types'
import type { RefIndex } from '@shared/around'
import { pdfjs, fileUrl, pageText } from '@/panes/reader/pdf'
import { inLibrary, parseReferences, type Ref } from '@/panes/reader/refs'
import { api, useData } from './data'

const KEY = 'millex.refs.v1'
type Cache = Record<string, { file: string; refs: Ref[] }>

const load = (): Cache => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Cache
  } catch {
    return {}
  }
}
const persist = (c: Cache): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(c))
  } catch {
    /* full or private: kept in memory for this session */
  }
}

export const useRefs = create<{ cache: Cache; reading: string | null }>(() => ({ cache: load(), reading: null }))

/** Same work cited in different styles: arXiv id, DOI, or the first six words of the title. */
export const refKey = (r: Ref): string =>
  r.arxiv ?? r.doi?.toLowerCase() ?? (r.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 6).join(' ')

const slim = (r: Ref): Ref => ({ n: r.n, text: r.text.slice(0, 260), doi: r.doi, arxiv: r.arxiv, title: r.title?.slice(0, 200), year: r.year })

async function readRefs(abs: string): Promise<Ref[]> {
  const base = new URL('./pdfjs/', location.href).toString()
  const task = pdfjs.getDocument({ url: fileUrl(abs), cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/' })
  try {
    const doc = await task.promise
    const pages: string[] = []
    for (let i = 1; i <= doc.numPages; i++) pages.push(await pageText(doc, i))
    return parseReferences(pages).map(slim)
  } finally {
    void task.destroy() // not kept open: the Reader's own copy is separate
  }
}

let running = false
let again = false
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Reads the reference lists of PDFs not read yet (or whose file changed), up to Settings › Research › refsMax. */
export async function indexRefs(): Promise<void> {
  if (!window.millex) return
  if (running) return void (again = true)
  running = true
  try {
    do {
      again = false
      const d = useData.getState().data
      if (!d) break
      const max = useData.getState().research.refsMax
      const todo = d.items.filter((i) => i.file).slice(0, max)
      for (const it of todo) {
        const have = useRefs.getState().cache[it.id]
        if (have && have.file === it.file) continue
        const abs = await api<string | null>('item:file', it.id).catch(() => null)
        if (!abs) continue
        useRefs.setState({ reading: it.id })
        const refs = await readRefs(abs).catch(() => [] as Ref[])
        const cache = { ...useRefs.getState().cache, [it.id]: { file: it.file!, refs } }
        useRefs.setState({ cache })
        persist(cache)
        await pause(250) // stay out of the way of what you're doing
      }
    } while (again)
  } finally {
    running = false
    useRefs.setState({ reading: null })
  }
}

/** Starts reading in the background once the app has settled, and again when PDFs are added. */
export function installRefIndex(): void {
  let t: ReturnType<typeof setTimeout> | null = null
  let lastKey = ''
  useData.subscribe((s) => {
    const key = (s.data?.items ?? []).filter((i) => i.file).map((i) => i.id + i.file).join('|') + s.research.refsMax
    if (key === lastKey) return
    lastKey = key
    if (t) clearTimeout(t)
    t = setTimeout(() => void indexRefs(), 8000)
  })
}

/** The index as Around wants it: reference lists by item, matched against the library. */
export function useRefIndex(): RefIndex<Ref> {
  const cache = useRefs((s) => s.cache)
  const all = useData((s) => s.data?.allItems)
  const members = useData((s) => s.data?.project.members)
  return useMemo(() => {
    const inProject = new Set(members ?? [])
    const items: Item[] = all ?? []
    const memo = new Map<string, string | undefined>()
    const refsOf: Record<string, Ref[]> = {}
    for (const [id, v] of Object.entries(cache)) if (inProject.has(id)) refsOf[id] = v.refs
    return {
      refsOf,
      key: refKey,
      match: (r) => {
        const k = r.text
        if (!memo.has(k)) memo.set(k, inLibrary(r, items)?.id)
        return memo.get(k)
      }
    }
  }, [cache, all, members])
}
