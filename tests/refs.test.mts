// Run: npx tsx tests/refs.test.ts <pdf>...  — prints how many references were parsed from each PDF.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readFileSync } from 'node:fs'
import { parseReferences } from '../src/renderer/src/panes/reader/refs.ts'

async function text(path: string): Promise<string[]> {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 }).promise
  const out: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent()
    let s = ''
    let lastY: number | null = null
    for (const it of tc.items as { str: string; hasEOL?: boolean; transform?: number[] }[]) {
      if (!('str' in it)) continue
      const y = it.transform?.[5] ?? 0
      if (lastY !== null && Math.abs(y - lastY) > 2 && !s.endsWith('\n')) s += '\n'
      s += it.str
      if (it.hasEOL) s += '\n'
      lastY = y
    }
    out.push(s)
  }
  return out
}

for (const f of process.argv.slice(2)) {
  const refs = parseReferences(await text(f))
  console.log(`${f.split(/[\/]/).pop()}: ${refs.length} refs, ${refs.filter((r) => r.doi).length} with DOI, ${refs.filter((r) => r.arxiv).length} with arXiv`)
  for (const r of refs.slice(0, 3)) console.log(`  [${r.n}] ${r.text.slice(0, 110)}`)
  const last = refs[refs.length - 1]
  if (last) console.log(`  … [${last.n}] ${last.text.slice(0, 110)}`)
}
