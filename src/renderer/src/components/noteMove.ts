// P5.12 · Moving a line of a note to another place (a ticket card dragged up or down). Pure, so it can be tested
// (tests/noteMove.unit.mts); notesLive draws the drop line and dispatches the changes.

export interface LineChange {
  from: number
  to: number
  insert: string
}

/**
 * The changes that move line `line` (0-based) into the gap `gap` (0 = above the first line, n = below the last).
 * The rest of the text stays as it is; a note ending in a line break keeps it. Null when the line wouldn't move.
 * Two changes (take it out, put it in) so the cursor elsewhere stays where it was.
 */
export function moveLine(text: string, line: number, gap: number): LineChange[] | null {
  const lines = text.split('\n')
  const n = lines.length
  if (line < 0 || line >= n || gap < 0 || gap > n) return null
  // below a note's final line break means below its last line of text
  if (gap === n && n > 1 && lines[n - 1] === '') gap = n - 1
  if (gap === line || gap === line + 1) return null
  const starts: number[] = []
  let at = 0
  for (const l of lines) {
    starts.push(at)
    at += l.length + 1
  }
  const end = (i: number): number => starts[i] + lines[i].length
  const moved = lines[line]
  // the last line swapping with the one above it: one change (the two would touch when that line is empty)
  if (line === n - 1 && gap === line - 1) return [{ from: starts[gap], to: end(line), insert: `${moved}\n${lines[gap]}` }]
  const out =
    line < n - 1
      ? { from: starts[line], to: starts[line + 1], insert: '' } // the line and its line break
      : { from: end(line - 1), to: end(line), insert: '' } // the last line: the line break before it
  const put = gap < n ? { from: starts[gap], to: starts[gap], insert: `${moved}\n` } : { from: end(n - 1), to: end(n - 1), insert: `\n${moved}` }
  return [out, put].sort((a, b) => a.from - b.from)
}

/** Apply changes given in the original text's positions (for tests and callers without an editor). */
export function applyChanges(text: string, changes: LineChange[]): string {
  let out = text
  for (const c of [...changes].sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to)
  return out
}
