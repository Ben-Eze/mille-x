import assert from 'node:assert/strict'
import { expandMacros, portableMd, type PortableCtx } from '../src/shared/portableMd.ts'
import type { Item } from '../src/shared/types.ts'

const paper = { id: 'p1', type: 'paper', title: 'Data-driven forecasting', authors: ['Vlachas, P. R.', 'Byeon, W.', 'Koumoutsakos, P.'], year: 2020, key: 'vlachas2020backprop', venue: 'Neural Networks' } as unknown as Item
const ctx = (over: Partial<PortableCtx> = {}): PortableCtx => ({
  item: (k) => (k === paper.key ? paper : undefined),
  ticket: (k) => (k === 'MX-12' ? { key: 'MX-12', title: 'Rerun sweep', status: 'doing' } : undefined),
  liveTable: () => ({ rows: [['Key', 'Title'], ['MX-12', 'Rerun sweep']], align: [null, null], meta: {} }) as never,
  image: (p) => `note-images/${p.split('/').pop()}`,
  macros: { '\\R': '\\mathbb{R}', '\\norm': '\\lVert #1 \\rVert' },
  ...over
})
const run = (md: string, o?: Partial<PortableCtx>): string => portableMd(md, ctx(o))

// bold, italic, bullets
assert.equal(run('a *key* result and _this_\n* bullet\n**already**'), 'a **key** result and _this_\n* bullet\n**already**\n')
// citations → author-year, references at the end
const c = run('as shown [@vlachas2020backprop, p. 7] and @vlachas2020backprop')
assert.match(c, /as shown \(Vlachas et al\. 2020, p\. 7\) and \(Vlachas et al\. 2020\)/)
assert.match(c, /## References\n\n1\. Vlachas, P\. R\., Byeon, W\., & Koumoutsakos, P\. \(2020\)\. Data-driven forecasting\. Neural Networks\./)
// a reference card → the reference written out
assert.match(run('[@vlachas2020backprop]'), /^> Vlachas, P\. R\./)
// an unknown key stays as written, no references
assert.equal(run('see [@nobody2021x]'), 'see [@nobody2021x]\n')
// quote card
assert.match(run('> RC matches LSTM. [@vlachas2020backprop, p. 7]'), /^> RC matches LSTM\. \(Vlachas et al\. 2020, p\. 7\)/)
// cite links, tickets, events, note links
assert.match(run('[RC matches](cite:vlachas2020backprop#page=7)'), /^RC matches \(Vlachas et al\. 2020, p\. 7\)/)
assert.equal(run('[MX-12](ticket:MX-12)'), '**MX-12** Rerun sweep (Doing)\n')
assert.equal(run('[MX-99](ticket:MX-99)'), 'MX-99\n')
assert.equal(run('meet [Supervisor · Tue 9 Dec, 14:00](event:e1#2026-12-09)'), 'meet Supervisor · Tue 9 Dec, 14:00\n')
assert.equal(run('[[Lorenz 96]] and [[Plan|the plan]]'), '_Lorenz 96_ and _the plan_\n')
// pictures: copied path, size dropped; web links untouched
assert.equal(run('![Error](images/err.png){width=40%} ![](b.png){width=49%}'), '![Error](note-images/err.png) ![](note-images/b.png)\n')
assert.equal(run('[site](https://x.org/a#b)'), '[site](https://x.org/a#b)\n')
// code and maths left alone (macros written out); * inside code stays
assert.equal(run('`a*b*c` and $\\R^n$, $\\norm{x}$'), '`a*b*c` and $\\mathbb{R}^n$, $\\lVert x \\rVert$\n')
assert.equal(run('```py\nx = *a*\n```'), '```py\nx = *a*\n```\n')
assert.equal(run('$$\n\\norm{v} \\in \\R\n$$'), '$$\n\\lVert v \\rVert \\in \\mathbb{R}\n$$\n')
// tables: settings comment gone, caption numbered, cells converted
const t = run('Table: Error per model {#tab:err}\n\n| Model | Err |\n| --- | ---: |\n| *RC* | 0.1 |\n<!-- table: style=paper -->\n\nSee [Table 1](#tab:err).')
assert.match(t, /^\*\*Table 1\.\*\* Error per model\n\n\| Model/)
assert.match(t, /\| \*\*RC\*\* \|/)
assert.doesNotMatch(t, /<!--/)
assert.match(t, /See Table 1\.\n$/)
// a live table → its rows now
const live = run('```tickets status:open\n```')
assert.match(live, /^\| Key +\| Title +\|/)
assert.match(live, /\| MX-12 +\| Rerun sweep \|/)
// a ticket in a cell: just its key
assert.match(run('| T |\n| --- |\n| [MX-12](ticket:MX-12) |'), /\| \*\*MX-12\*\* \|/)
assert.match(run('```tickets status:open\n```', { liveTable: () => null }), /could not be read/)

// macros
assert.equal(expandMacros('\\R', {}), '\\R')
assert.equal(expandMacros('\\norm{\\R x}', { '\\R': '\\mathbb{R}', '\\norm': '\\|#1\\|' }), '\\|\\mathbb{R} x\\|')
assert.equal(expandMacros('\\Rx + \\R', { '\\R': '\\mathbb{R}' }), '\\Rx + \\mathbb{R}')
assert.equal(expandMacros('\\\\R', { '\\R': 'r' }), '\\\\R') // an escaped backslash, then R
console.log('portable md: all passed')
