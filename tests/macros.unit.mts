// npm test — LaTeX macros for notes (P5.6): names normalised, bad entries dropped, project wins over global.
import assert from 'node:assert/strict'
import katex from 'katex'
import { cleanMacros, macroName, mergeMacros } from '../src/shared/macros.ts'

assert.equal(macroName('vec'), '\\vec')
assert.equal(macroName('\\vec'), '\\vec')
assert.equal(macroName('\\vec{#1}'), '\\vec')
assert.equal(macroName('  \\RR  '), '\\RR')
assert.equal(macroName('two words'), null)
assert.equal(macroName(''), null)
assert.deepEqual(cleanMacros({ vec: '\\mathbf{#1}', '\\R': ' \\mathbb{R} ', 'bad name': 'x', '\\e': '' }), { '\\vec': '\\mathbf{#1}', '\\R': '\\mathbb{R}' })
assert.deepEqual(cleanMacros(null), {})
assert.deepEqual(mergeMacros({ '\\v': 'a', '\\w': 'b' }, { '\\v': 'c' }), { '\\v': 'c', '\\w': 'b' })
// KaTeX expands them as notes will: \vec{x} renders like \mathbf{x}.
const m = cleanMacros({ vec: '\\mathbf{#1}' })
const shown = (html: string): string => html.slice(html.indexOf('katex-html'))
assert.equal(shown(katex.renderToString('\\vec{x}', { macros: { ...m } })), shown(katex.renderToString('\\mathbf{x}')))
console.log('macros: ok')
