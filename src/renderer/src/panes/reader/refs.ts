// P4.5 · reference parsing from PDF text (heuristics; GROBID could replace this later).
// Handles numbered [n] lists, "1." lists and author–year lists, with or without a "References" heading
// (Nature-style papers often have none — the case from the design's developer-panel demo).
import type { Item } from '@shared/types'

export interface Ref {
  n: number
  text: string
  doi?: string
  arxiv?: string
  url?: string
  title?: string
  year?: number
}

const HEADING = /^\s*(references|bibliography|literature cited|works cited|references and notes)\s*$/im
const STOP = /^\s*(appendix|supplementary (information|material)|acknowledg(e)?ments|methods|extended data)\b/im

function clean(s: string): string {
  return s.replace(/-\n(?=[a-z])/g, '').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim()
}

function enrich(n: number, text: string): Ref {
  const doi = text.match(/\b(10\.\d{4,9}\/[^\s,;]+[^\s,;.)])/)?.[1]
  const arxiv = text.match(/arXiv[:\s]*(\d{4}\.\d{4,5})/i)?.[1] ?? text.match(/arxiv\.org\/abs\/(\d{4}\.\d{4,5})/i)?.[1]
  const url = text.match(/https?:\/\/[^\s]+/)?.[0]?.replace(/[.,;)]$/, '')
  const year = Number(text.match(/\((\d{4})[a-z]?\)|\b(19|20)\d{2}\b/)?.[0]?.replace(/\D/g, '').slice(0, 4)) || undefined
  // Title: after the year or authors, up to the next period; falls back to the longest sentence.
  const afterYear = text.split(/\(\d{4}[a-z]?\)\.?|\b(?:19|20)\d{2}[a-z]?\.\s/)[1]
  const usable = afterYear && afterYear.trim().length > 15 ? afterYear : undefined
  const sentences = (usable ?? text).split(/\.\s+(?=[A-Z])/).map((s) => s.trim()).filter((s) => s.length > 15 && !/^(in|proc|vol|pp|doi)\b/i.test(s))
  const title = (usable ? sentences[0] : sentences.sort((a, b) => b.length - a.length)[0])?.replace(/^["“]|["”]$/g, '')
  return { n, text, doi, arxiv, url, title, year }
}

function split(section: string): Ref[] {
  const bracket = [...section.matchAll(/\[(\d{1,3})\]\s*/g)]
  if (bracket.length >= 3) {
    return bracket.map((m, i) => enrich(Number(m[1]), clean(section.slice(m.index! + m[0].length, bracket[i + 1]?.index ?? section.length)))).filter((r) => r.text.length > 10)
  }
  const numbered = [...section.matchAll(/(?:^|\n)\s*(\d{1,3})\.?\s+(?=[A-Z][^\n]{3,})/g)]
  // Keep only an increasing 1,2,3… sequence so stray numbers inside entries don't split them.
  const seq: RegExpMatchArray[] = []
  for (const m of numbered) if (Number(m[1]) === seq.length + 1) seq.push(m)
  if (seq.length >= 3) {
    return seq.map((m, i) => enrich(Number(m[1]), clean(section.slice(m.index! + m[0].length, seq[i + 1]?.index ?? section.length)))).filter((r) => r.text.length > 10)
  }
  // Author–year: a new entry starts on a line beginning "Surname, X." or "Surname X," after a line ending in a period.
  const lines = section.split('\n')
  const out: string[] = []
  for (const l of lines) {
    const starts = /^[A-Z][A-Za-zÀ-ÿ'’-]+,?\s+(?:[A-Z]\.|[A-Z][a-z]+,)/.test(l.trim())
    if (starts && (!out.length || /[.)]\s*$/.test(out[out.length - 1]))) out.push(l)
    else if (out.length) out[out.length - 1] += '\n' + l
  }
  return out.map((t, i) => enrich(i + 1, clean(t))).filter((r) => r.text.length > 20)
}

export function parseReferences(pages: string[]): Ref[] {
  const full = pages.join('\n\f\n')
  let start = -1
  for (const m of full.matchAll(new RegExp(HEADING.source, 'gim'))) start = m.index! + m[0].length
  let section: string
  if (start >= 0) {
    section = full.slice(start)
  } else {
    // No heading (e.g. Nature): find where a numbered list of author-style entries starts ("1. Bauer, P. …").
    const tail = pages.slice(Math.floor(pages.length * 0.3)).join('\n')
    const author = /(?:^|\n)\s*(?:\[1\]|1\.)\s+[A-Z][A-Za-zÀ-ÿ'’-]+,?\s+(?:[A-Z]\.|[A-Z][a-z]+,)/
    let first = tail.search(author)
    if (first < 0) first = tail.search(/(?:^|\n)\s*\[1\]\s+[A-Z][^\n]{3,}/)
    if (first < 0) return []
    section = tail.slice(first)
  }
  const stop = section.search(STOP)
  if (stop > 200) section = section.slice(0, stop)
  return split(section.replace(/\f/g, '')).slice(0, 400)
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function inLibrary(r: Ref, items: Item[]): Item | undefined {
  return items.find(
    (i) =>
      (r.doi && i.doi?.toLowerCase() === r.doi.toLowerCase()) ||
      (r.arxiv && i.arxiv === r.arxiv) ||
      (r.title && r.title.length > 20 && norm(i.title).length > 10 && (norm(r.text).includes(norm(i.title)) || norm(i.title).includes(norm(r.title))))
  )
}
