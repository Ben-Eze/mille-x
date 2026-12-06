// P5.11 · A passage copied from the Reader, pasted into a note, becomes a reference card: a quote with its citation;
// Ctrl+click opens the paper at that passage. P5.13 · the card can become "just a link" (the passage linking to its
// place) or plain text, and back. Pure text helpers (tests/quote.unit.mts).

/** A citation key in brackets: `[@key]`, `[@key, p. 7]` (any key; a bare @key needs a year-like number). */
const KEY = String.raw`[a-z][\w:.-]*\w`
const PAGE = String.raw`(?:,\s*(?:p\.|pp\.|page)\s*(\d+))?`
const REF_URL = new RegExp(String.raw`^cite:(${KEY})(?:#page=(\d+))?$`, 'i')
const CARD = new RegExp(String.raw`^([\s\S]*?)\s*\[@(${KEY})${PAGE}[^\]\n]*\]\s*$`, 'i')
const CITATION = new RegExp(String.raw`\[@(${KEY})${PAGE}[^\]]*\](?!\()|@([a-z][\w-]*\d{2,4}[\w-]*)`, 'gi')

/** The passage on one line: PDF line breaks and hyphenation joined. */
export const passageText = (text: string): string =>
  text
    .replace(/-\s*\n\s*(?=[a-z])/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The reference card: "> passage [@key, p. 7]", one quote line. */
export function quoteMarkdown(text: string, key: string, page?: number): string {
  return `> ${passageText(text)} [@${key}${page ? `, p. ${page}` : ''}]`
}

/** "Just link": the passage as a link to its place in the paper, `[passage](cite:key#page=7)`. */
export function refLinkMarkdown(text: string, key: string, page?: number): string {
  const t = passageText(text).replace(/\[/g, '(').replace(/\]/g, ')')
  return `[${t}](cite:${key}${page ? `#page=${page}` : ''})`
}

/** cite:key#page=7 → its key and page. */
export function parseRefUrl(url: string): { key: string; page?: number } | null {
  const m = REF_URL.exec(url.trim())
  return m ? { key: m[1], page: m[2] ? Number(m[2]) : undefined } : null
}

/** A reference card: a quote (its lines, with or without "> ") whose text ends with its citation. */
export function parseRefCard(src: string): { passage: string; key: string; page?: number } | null {
  const body = src
    .split('\n')
    .map((l) => l.replace(/^\s*>\s?/, ''))
    .join(' ')
  const m = CARD.exec(body)
  if (!m || !m[1].trim()) return null
  return { passage: m[1].replace(/\s+/g, ' ').trim(), key: m[2], page: m[3] ? Number(m[3]) : undefined }
}

/** The same words, whatever the spacing, line breaks, hyphens or punctuation between them: a passage as it was
 *  selected in the Reader vs as the clipboard pastes it (P5.11). */
const words = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
export const sameWords = (a: string, b: string): boolean => {
  const w = words(a)
  return w.length > 0 && w === words(b)
}

/** The same text, give or take whitespace (what the clipboard holds vs what was copied). */
export const sameText = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/** A citation `[@key]` / `[@key, p. 7]` / `@key` covering column `at` of a line, with its page. */
export function citationAt(line: string, at: number): { key: string; page?: number } | null {
  for (const m of line.matchAll(CITATION)) {
    const from = m.index!
    if (at < from || at > from + m[0].length) continue
    return { key: m[1] ?? m[3], page: m[2] ? Number(m[2]) : undefined }
  }
  return null
}
