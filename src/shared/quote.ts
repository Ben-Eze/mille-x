// P5.11 · A passage copied from the Reader, pasted into a note, becomes a quote with its citation; Ctrl+click on a
// citation with a page opens the paper there. Pure text helpers (tests/quote.unit.mts).

/** "> passage [@key, p. 7]": PDF line breaks and hyphenation joined, one quote line. */
export function quoteMarkdown(text: string, key: string, page?: number): string {
  const body = text
    .replace(/-\s*\n\s*(?=[a-z])/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return `> ${body} [@${key}${page ? `, p. ${page}` : ''}]`
}

/** The same text, give or take whitespace (what the clipboard holds vs what was copied). */
export const sameText = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/** A citation `[@key]` / `[@key, p. 7]` / `@key` covering column `at` of a line, with its page. */
export function citationAt(line: string, at: number): { key: string; page?: number } | null {
  for (const m of line.matchAll(/\[@([a-z][\w-]*\d{2,4}[\w-]*)(?:,\s*(?:p\.|pp\.|page)\s*(\d+))?[^\]]*\]|@([a-z][\w-]*\d{2,4}[\w-]*)/gi)) {
    const from = m.index!
    if (at < from || at > from + m[0].length) continue
    return { key: m[1] ?? m[3], page: m[2] ? Number(m[2]) : undefined }
  }
  return null
}
