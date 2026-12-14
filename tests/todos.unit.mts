// P5.17 · to-dos found in notes' lines
import assert from 'node:assert/strict'
import { findTodos, todoKey } from '../src/shared/todos.ts'

const texts = (l: string): string[] => findTodos(l).map((t) => t.text)
let n = 0
const eq = (a: unknown, b: unknown): void => (assert.deepEqual(a, b), void n++)

eq(texts('TODO: rerun with the thinned ERA5'), ['rerun with the thinned ERA5'])
eq(texts('to do: check units. Then the plots'), ['check units'])
eq(texts('todo:fix the colourbar'), ['fix the colourbar'])
eq(texts('- To-do: ask Lam about the loss'), ['ask Lam about the loss'])
eq(texts('Some text. TODO : write it up.'), ['write it up'])
// full stops that aren't the end: numbers, file names, abbreviations
eq(texts('TODO: set dt to 0.5 in l96.py, e.g. the default. Later'), ['set dt to 0.5 in l96.py, e.g. the default'])
eq(texts('TODO: see Fig. 3 and Lam et al. 2023. done'), ['see Fig. 3 and Lam et al. 2023'])
// two on a line
eq(texts('TODO: one TODO: two'), ['one', 'two'])
// nothing after the tag, or not a tag
eq(texts('TODO:'), [])
eq(texts('TODO:   .'), [])
eq(texts('mastodon: no'), [])
eq(texts('autodo: no'), [])
eq(texts('a todo list'), [])
// offsets: from the tag to before the full stop
const [t] = findTodos('Hi. TODO: x y. z')
eq([t.from, t.to], [4, 13])
eq(todoKey('  Check   Units '), 'check units')
console.log(`todos: ${n} passed`)
