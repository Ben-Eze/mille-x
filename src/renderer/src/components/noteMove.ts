// P5.12 · Moving a card in a note: a block card's lines to another place between lines (a ticket, note or reference
// card dragged up or down), or an inline chip's text to another spot in the text (a paper, ticket or event chip).
// Pure, so it can be tested (tests/noteMove.unit.mts); notesLive draws the drop mark and dispatches the changes.

export interface LineChange {
  from: number
  to: number
  insert: string
}

/** The changes that move line `line` (0-based) into the gap `gap` (0 = above the first line, n = below the last). */
export function moveLine(text: string, line: number, gap: number): LineChange[] | null {
  return moveLines(text, line, line, gap)
}

/**
 * The changes that move lines `first`…`last` (0-based) into the gap `gap` (0 = above the first line, n = below the
 * last). The rest of the text stays as it is; a note ending in a line break keeps it. Null when they wouldn't move.
 * Two changes (take them out, put them in) so the cursor elsewhere stays where it was.
 */
export function moveLines(text: string, first: number, last: number, gap: number): LineChange[] | null {
  const lines = text.split('\n')
  const n = lines.length
  if (first < 0 || last < first || last >= n || gap < 0 || gap > n) return null
  // below a note's final line break means below its last line of text
  if (gap === n && n > 1 && lines[n - 1] === '') gap = n - 1
  if (gap >= first && gap <= last + 1) return null
  const starts: number[] = []
  let at = 0
  for (const l of lines) {
    starts.push(at)
    at += l.length + 1
  }
  const end = (i: number): number => starts[i] + lines[i].length
  const moved = lines.slice(first, last + 1).join('\n')
  // the last lines swapping with the one above them: one change (the two would touch when that line is empty)
  if (last === n - 1 && gap === first - 1) return [{ from: starts[gap], to: end(last), insert: `${moved}\n${lines[gap]}` }]
  const out =
    last < n - 1
      ? { from: starts[first], to: starts[last + 1], insert: '' } // the lines and their line break
      : { from: end(first - 1), to: end(last), insert: '' } // the last lines: the line break before them
  const put = gap < n ? { from: starts[gap], to: starts[gap], insert: `${moved}\n` } : { from: end(n - 1), to: end(n - 1), insert: `\n${moved}` }
  return [out, put].sort((a, b) => a.from - b.from)
}

/**
 * The changes that move the text `from`…`to` (an inline chip's markdown) to `pos`. One space beside it goes with it,
 * so no double space is left behind; where it lands it gets a space either side unless there's one already (or a
 * bracket before it, punctuation after it). Null when it wouldn't move.
 */
export function moveSpan(text: string, from: number, to: number, pos: number): LineChange[] | null {
  if (from < 0 || to <= from || to > text.length || pos < 0 || pos > text.length) return null
  let a = from
  let b = to
  if (text[b] === ' ' && (a === 0 || /\s/.test(text[a - 1]))) b++ // "x CHIP y" or "\nCHIP y": the space after it
  else if (text[a - 1] === ' ') a-- // "x CHIP" / "x CHIP.": the space before it
  if (pos >= a && pos <= b) return null
  const piece = text.slice(from, to)
  const before = pos > 0 ? text[pos - 1] : ''
  const after = pos < text.length ? text[pos] : ''
  const insert = `${before && !/[\s([]/.test(before) ? ' ' : ''}${piece}${after && !/[\s.,;:!?)\]]/.test(after) ? ' ' : ''}`
  return [{ from: a, to: b, insert: '' }, { from: pos, to: pos, insert }].sort((x, y) => x.from - y.from)
}

/** Apply changes given in the original text's positions (for tests and callers without an editor). */
export function applyChanges(text: string, changes: LineChange[]): string {
  let out = text
  for (const c of [...changes].sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to)
  return out
}
