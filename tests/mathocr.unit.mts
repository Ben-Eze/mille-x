// npm test — image → LaTeX (P5.7): the local reader's LaTeX tidying and its "how sure am I" verdicts. The thresholds
// come from real screenshots (see ocr.ts); these cases pin them down.
import assert from 'node:assert/strict'
import { judge, tidy } from '../src/renderer/src/components/mathocr/ocr.ts'

// tidy: spaces only where LaTeX needs them
assert.equal(tidy(String.raw`\frac { a } { b } + c`), String.raw`\frac{a}{b}+c`)
assert.equal(tidy(String.raw`\alpha x + \beta`), String.raw`\alpha x+\beta`)
assert.equal(tidy(String.raw`\nabla p + \nu \nabla ^ { 2 } u`), String.raw`\nabla p+\nu\nabla^{2}u`)
assert.equal(tidy(String.raw`\int _ { 0 } ^ { 1 } f ( x ) \, d x`), String.raw`\int_{0}^{1}f(x)\,dx`)
assert.equal(tidy(String.raw`\operatorname { e } \mathrm { d } 2`), String.raw`\operatorname{e}\mathrm{d}2`)

const toks = (ps: number[], text = 'x'): { text: string; p: number }[] => ps.map((p) => ({ text, p }))
// confident, renders → ok
assert.equal(judge(toks([0.99, 0.98, 0.97]), String.raw`\frac{a}{b}`).verdict, 'ok')
// one doubtful token → unsure, and it's named
const u = judge([{ text: '\\beta', p: 0.4 }, ...toks(Array(9).fill(0.99), 'a')], String.raw`\beta aaaaaaaaa`)
assert.equal(u.verdict, 'unsure')
assert.deepEqual(u.unsure, ['\\beta'])
// low average (blurry/small) → can't read
assert.deepEqual([judge(toks([0.9, 0.6, 0.8, 0.85]), 'x+y').verdict, judge(toks([0.9, 0.6, 0.8, 0.85]), 'x+y').reason], ['fail', 'unreadable'])
// doesn't render (cut off) → can't read
assert.equal(judge(toks([0.99, 0.99]), String.raw`\frac{a`).reason, 'invalid')
// prose read as \mathrm{a~sentence} → text, not maths
assert.equal(judge(toks([0.99, 0.99]), String.raw`\mathrm{The~reduced-order~model~keeps~modes}`).reason, 'text')
// …but maths with a few words in \text is still maths
assert.equal(judge(toks([0.99, 0.99]), String.raw`f(x)=\begin{cases}x^{2}&\text{if }x>0\\0&\text{otherwise}\end{cases}`).verdict, 'ok')
// nothing read
assert.equal(judge([], '').reason, 'empty')
console.log('mathocr: ok')
