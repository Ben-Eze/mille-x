// P2.6 · blank paper to write on with the Pencil (or to annotate on the laptop): an A4 PDF of plain, lined or squared
// pages, written by hand (no dependency). It goes into papers\ like any PDF, so the Reader, the iPad, highlights and
// ink treat it as a paper. Pure: main and the unit tests.

export type PaperStyle = 'blank' | 'lined' | 'grid'
export const PAPER_STYLES: { id: PaperStyle; label: string }[] = [
  { id: 'blank', label: 'Blank' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Squared' }
]

/** A4 in points */
const W = 595.28
const H = 841.89
const MM = 72 / 25.4
const f = (n: number): string => n.toFixed(2).replace(/\.?0+$/, '')

/** The drawing on every page (PDF content stream), '' for plain paper. Lines 8 mm apart under a top margin, with a
 *  margin line on the left; squares of 5 mm. Pale, so ink stands out on them. */
function ruling(style: PaperStyle): string {
  const out: string[] = []
  if (style === 'lined') {
    out.push('0.72 0.8 0.9 RG 0.5 w')
    for (let y = H - 30 * MM; y > 12 * MM; y -= 8 * MM) out.push(`0 ${f(y)} m ${f(W)} ${f(y)} l S`)
    out.push(`0.93 0.62 0.62 RG 0.6 w ${f(25 * MM)} 0 m ${f(25 * MM)} ${f(H)} l S`)
  } else if (style === 'grid') {
    out.push('0.8 0.84 0.9 RG 0.35 w')
    for (let x = 5 * MM; x < W; x += 5 * MM) out.push(`${f(x)} 0 m ${f(x)} ${f(H)} l S`)
    for (let y = H - 5 * MM; y > 0; y -= 5 * MM) out.push(`0 ${f(y)} m ${f(W)} ${f(y)} l S`)
  }
  return out.join('\n')
}

/** A PDF of `pages` A4 pages in `style` (pages share one content stream). ASCII only: write it as latin1. */
export function blankPdf(style: PaperStyle, pages: number, title = ''): string {
  pages = Math.max(1, Math.min(500, Math.round(pages)))
  const objs: string[] = [] // objs[i] is object i + 1
  const content = ruling(style)
  const pageIds = Array.from({ length: pages }, (_, i) => 5 + i)
  objs.push('<< /Type /Catalog /Pages 2 0 R >>')
  objs.push(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pages} >>`)
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  const esc = title.replace(/[^\x20-\x7e]/g, '').replace(/([\\()])/g, '\\$1')
  objs.push(`<< /Title (${esc}) /Producer (mille-X) /PaperStyle /${style} >>`)
  for (let i = 0; i < pages; i++) objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Resources << >> /Contents 3 0 R >>`)
  let pdf = '%PDF-1.4\n'
  const at: number[] = []
  objs.forEach((o, i) => {
    at.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return pdf
}

