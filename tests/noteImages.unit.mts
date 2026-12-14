// npm test — picture size and side-by-side pictures in notes (P5.8).
import assert from 'node:assert/strict'
import { captionOf, findImages, fitRow, imageRow, moveImage, widthOf, withCaption, withWidth } from '../src/renderer/src/components/noteImages.ts'

let n = 0
const eq = (a: unknown, b: unknown, name: string): void => {
  n++
  assert.deepEqual(a, b, name)
}

// Reading widths
eq(widthOf('width=40%'), 40, 'width=40%')
eq(widthOf('width="35%"'), 35, 'quoted')
eq(widthOf('width=40'), 40, 'no % sign')
eq(widthOf('height=3cm'), null, 'no width')
eq(widthOf('width=400%'), 100, 'clamped')
eq(findImages('a ![x](p.png){width=30%} b')[0].width, 30, 'found with width')
eq(findImages('![x](p.png)')[0].attrs, '', 'no attrs')

// Rows
eq(imageRow('![a](1.png) ![b](2.png)')?.length, 2, 'row of two')
eq(imageRow('  ![a](1.png)  '), imageRow('  ![a](1.png)  '), 'indented row')
eq(imageRow('see ![a](1.png)'), null, 'text + picture is not a row')
eq(imageRow('plain'), null, 'no pictures')

// Setting a width
const one = findImages('![a](1.png){width=30% .wide}')[0]
eq(withWidth(one, 55), '![a](1.png){width=55% .wide}', 'width replaced, other attrs kept')
eq(withWidth(one, null), '![a](1.png){.wide}', 'width taken off')
eq(withWidth(findImages('![a](1.png)')[0], 42.4), '![a](1.png){width=42%}', 'width added, whole %')
eq(withWidth(findImages('![a](1.png){width=20%}')[0], null), '![a](1.png)', 'braces gone when empty')

// Fitting a row
eq(fitRow(findImages('![a](1.png) ![b](2.png)')), ['![a](1.png){width=49%}', '![b](2.png){width=49%}'], 'two share the room')
eq(fitRow(findImages('![a](1.png){width=60%} ![b](2.png)')), ['![a](1.png){width=60%}', '![b](2.png){width=39%}'], 'the rest takes what is left')
eq(fitRow(findImages('![a](1.png){width=60%} ![b](2.png){width=60%}')), ['![a](1.png){width=49%}', '![b](2.png){width=49%}'], 'too wide: scaled down')
eq(fitRow(findImages('![a](1.png){width=30%} ![b](2.png){width=30%}')), ['![a](1.png){width=30%}', '![b](2.png){width=30%}'], 'fits: untouched')
eq(fitRow(findImages('![a](1.png){width=90%} ![b](2.png)')), ['![a](1.png){width=49%}', '![b](2.png){width=49%}'], 'no room for the new one: all equal')

// Moving
const A = '![a](a.png)'
const B = '![b](b.png)'
const C = '![c](c.png)'
eq(moveImage(`${A}\n${B}`, { line: 1, idx: 0 }, { kind: 'beside', line: 0, idx: 0, side: 'right' }), '![a](a.png){width=49%} ![b](b.png){width=49%}', 'B beside A (right)')
eq(moveImage(`${A}\n${B}`, { line: 1, idx: 0 }, { kind: 'beside', line: 0, idx: 0, side: 'left' }), '![b](b.png){width=49%} ![a](a.png){width=49%}', 'B beside A (left)')
eq(moveImage(`${A}\n\n${B}\nmore`, { line: 2, idx: 0 }, { kind: 'beside', line: 0, idx: 0, side: 'right' }), '![a](a.png){width=49%} ![b](b.png){width=49%}\n\nmore', 'source line removed')
eq(moveImage(`${A} ${B}`, { line: 0, idx: 0 }, { kind: 'beside', line: 0, idx: 1, side: 'right' }), `${B} ${A}`, 'reorder in a row')
eq(moveImage(`${A} ${B}`, { line: 0, idx: 1 }, { kind: 'beside', line: 0, idx: 0, side: 'left' }), `${B} ${A}`, 'reorder in a row (left)')
eq(moveImage(`${A} ${B}`, { line: 0, idx: 0 }, { kind: 'beside', line: 0, idx: 0, side: 'left' }), null, 'onto itself: nothing')
eq(moveImage(`${A} ${B}`, { line: 0, idx: 1 }, { kind: 'beside', line: 0, idx: 0, side: 'right' }), null, 'already there: nothing')
eq(moveImage(`![a](a.png){width=49%} ![b](b.png){width=49%}\n${C}`, { line: 1, idx: 0 }, { kind: 'beside', line: 0, idx: 1, side: 'right' }), '![a](a.png){width=32%} ![b](b.png){width=32%} ![c](c.png){width=32%}', 'third joins: all fit')
eq(moveImage(`![a](a.png){width=49%} ![b](b.png){width=49%}\ntext`, { line: 0, idx: 1 }, { kind: 'line', line: 1, where: 'after' }), '![a](a.png){width=49%}\ntext\n![b](b.png){width=49%}', 'out of a row onto its own line')
eq(moveImage(`${A} ${B}`, { line: 0, idx: 1 }, { kind: 'line', line: 0, where: 'before' }), `${B}\n${A}`, 'out of a row to above it')
eq(moveImage(`${A}\ntext`, { line: 0, idx: 0 }, { kind: 'line', line: 0, where: 'after' }), null, 'next to its own line: nothing')
eq(moveImage(`x\n${A}\ntext`, { line: 1, idx: 0 }, { kind: 'line', line: 0, where: 'after' }), null, 'just above its own line: nothing')
eq(moveImage(`${A}\none\ntwo`, { line: 0, idx: 0 }, { kind: 'line', line: 2, where: 'after' }), `one\ntwo\n${A}`, 'move down')
eq(moveImage(`see ${A} here\n${B}`, { line: 0, idx: 0 }, { kind: 'beside', line: 1, idx: 0, side: 'left' }), 'see here\n![a](a.png){width=49%} ![b](b.png){width=49%}', 'out of a line of text')
eq(moveImage(`${A}\nsee here`, { line: 0, idx: 0 }, { kind: 'beside', line: 1, idx: 0, side: 'left' }), null, 'beside text: not a row')

eq(moveImage(`Figures\n\n${A}\n\n${B}\n\nThe end.`, { line: 4, idx: 0 }, { kind: 'beside', line: 2, idx: 0, side: 'right' }), 'Figures\n\n![a](a.png){width=49%} ![b](b.png){width=49%}\n\nThe end.', 'no double blank left behind')
eq(moveImage(`x\n\n${A}\n\n${B}`, { line: 4, idx: 0 }, { kind: 'beside', line: 2, idx: 0, side: 'right' }), 'x\n\n![a](a.png){width=49%} ![b](b.png){width=49%}', 'no trailing blank left behind')
// Captions (the alt text, unless it's only a stand-in)
const cap = (md: string): string => captionOf(findImages(md)[0])
eq(cap('![Error per step](plot.png)'), 'Error per step', 'a caption')
eq(cap('![](plot.png)'), '', 'no alt: none')
eq(cap('![image](images/pasted-2026-12-14-10-00-00.png)'), '', 'pasted: "image"')
eq(cap('![plot](figs/plot.png)'), '', "the file's own name")
eq(cap('![plot.png](plot.png.link)'), '', 'a linked file dragged in')
eq(cap('![pasted-2026-12-14-10-00-00](images/x.png)'), '', 'a pasted file name')
eq(withCaption(findImages('![](p.png){width=40%}')[0], 'Loss [a]\nnext'), '![Loss a next](p.png){width=40%}', 'set, keeping the size; no brackets or new lines')
eq(withCaption(findImages('![Old](p.png)')[0], '  '), '![](p.png)', 'taken off')
console.log(`noteImages: ${n} passed`)
