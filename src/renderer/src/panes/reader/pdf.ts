// PDF.js setup and helpers: load PDFs from the research root via millex-file://, extract text with line breaks.
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export { pdfjs }

export const fileUrl = (abs: string): string => `millex-file://local/${encodeURIComponent(abs)}`

const cache = new Map<string, Promise<PDFDocumentProxy>>()

export function loadPdf(abs: string): Promise<PDFDocumentProxy> {
  let p = cache.get(abs)
  if (!p) {
    const base = new URL('./pdfjs/', location.href).toString()
    p = pdfjs.getDocument({ url: fileUrl(abs), cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/' }).promise
    p.catch(() => cache.delete(abs))
    cache.set(abs, p)
  }
  return p
}

interface TextItemLike {
  str: string
  hasEOL?: boolean
  transform?: number[]
}

/** Page text with line breaks (used for references, search and CONTEXT.md). */
export async function pageText(doc: PDFDocumentProxy, n: number): Promise<string> {
  const page = await doc.getPage(n)
  const tc = await page.getTextContent()
  let out = ''
  let lastY: number | null = null
  for (const raw of tc.items as TextItemLike[]) {
    if (!('str' in raw)) continue
    const y = raw.transform?.[5] ?? 0
    if (lastY !== null && Math.abs(y - lastY) > 2 && !out.endsWith('\n')) out += '\n'
    out += raw.str
    if (raw.hasEOL) out += '\n'
    lastY = y
  }
  return out
}

const textCache = new Map<string, Promise<string[]>>()

export function allText(abs: string, doc: PDFDocumentProxy): Promise<string[]> {
  let p = textCache.get(abs)
  if (!p) {
    p = Promise.all(Array.from({ length: doc.numPages }, (_, i) => pageText(doc, i + 1)))
    textCache.set(abs, p)
  }
  return p
}
