// Matching GoodNotes export file names to library items (pure, unit-tested in tests/goodnotes.unit.mts).
import type { Item } from './types'

const words = (s: string): string[] => s.toLowerCase().replace(/\.pdf$/i, '').normalize('NFKD').split(/[^a-z0-9]+/).filter((w) => w.length > 2)

/** Best-matching item for an exported file name (citation key, or overlap with the title). */
export function matchItem(fileName: string, items: Item[]): Item | undefined {
  const name = fileName.toLowerCase()
  const byKey = items.find((i) => i.key && name.includes(i.key.toLowerCase()))
  if (byKey) return byKey
  const fw = new Set(words(fileName))
  let best: { it: Item; score: number } | undefined
  for (const it of items) {
    const tw = words(it.title)
    if (!tw.length) continue
    const hits = tw.filter((w) => fw.has(w)).length
    const score = hits / Math.min(tw.length, Math.max(fw.size, 1))
    if (hits >= 3 && score > (best?.score ?? 0.5)) best = { it, score }
  }
  return best?.it
}

