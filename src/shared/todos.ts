// P5.17 · to-dos written in a note ("TODO: …", "to do: …", "todo: …", "To-do: …"). Each runs from its tag to the end
// of its sentence (a full stop) or of its line; hovering it offers "Convert to ticket" or "Dismiss". Dismissed ones
// are kept in notes\.todos.json ({ "dismissed": [key, …] }, keys from todoKey). Pure functions: renderer, main, tests.

export interface Todo {
  /** where the tag ("TODO:") starts, in the line */
  from: number
  /** where the to-do ends (before its full stop, if any) */
  to: number
  /** what it says: the ticket's title */
  text: string
}

const TAG = /(?<![\p{L}\p{N}_])to[ \t-]?do[ \t]*:/giu
/** Full stops that don't end a sentence ("e.g. the x-axis") */
const ABBREV = /(?:^|[\s(])(?:e\.g|i\.e|etc|cf|vs|eq|eqs|fig|figs|sec|ref|refs|approx|resp|al)$/i

/** The to-dos on one line of text (offsets into it). A to-do with nothing after its tag isn't one. */
export function findTodos(line: string): Todo[] {
  const out: Todo[] = []
  const tags = [...line.matchAll(TAG)]
  tags.forEach((m, i) => {
    const from = m.index!
    const start = from + m[0].length
    const limit = i + 1 < tags.length ? tags[i + 1].index! : line.length // the next to-do starts a new one
    let to = limit
    for (let j = start; j < limit; j++) {
      // a full stop: a "." then a space or the line's end, not "3.5", "plot.py" or "e.g."
      if (line[j] === '.' && (j + 1 === line.length || /\s/.test(line[j + 1])) && !ABBREV.test(line.slice(start, j))) {
        to = j
        break
      }
    }
    while (to > start && /\s/.test(line[to - 1])) to--
    const text = line.slice(start, to).trim()
    if (text) out.push({ from, to, text })
  })
  return out
}

/** What a dismissed to-do is remembered by: its words, whatever their case or spacing. */
export const todoKey = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim()
