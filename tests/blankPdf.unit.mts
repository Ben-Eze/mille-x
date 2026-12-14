// P2.6 · blank paper: a PDF pdf.js opens, with the pages asked for, ruled as asked
import assert from 'node:assert/strict'
import { blankPdf } from '../src/shared/blankPdf.ts'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

for (const [style, pages] of [['blank', 1], ['lined', 10], ['grid', 3]] as const) {
  const src = blankPdf(style, pages, 'iPad note · 14 Dec (test)')
  assert.ok(/^[\x00-\x7f]*$/.test(src), 'ASCII only')
  const doc = await getDocument({ data: new Uint8Array(Buffer.from(src, 'latin1')), verbosity: 0 }).promise
  assert.equal(doc.numPages, pages, style)
  const page = await doc.getPage(pages)
  const [, , w, h] = page.view
  assert.ok(Math.abs(w - 595.28) < 0.1 && Math.abs(h - 841.89) < 0.1, 'A4')
  const ops = await page.getOperatorList()
  assert.equal(ops.fnArray.length > 10, style !== 'blank', `${style}: ruled or not`)
  const meta = await doc.getMetadata()
  assert.equal((meta.info as { Title?: string }).Title, 'iPad note  14 Dec (test)', 'its title (ASCII; brackets escaped)')
}
assert.equal(blankPdf('lined', 0).match(/\/Type \/Page /g)!.length, 1, 'at least one page')
console.log('blankPdf: ok')
