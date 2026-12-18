// P5.5 · Exports of a note for someone else.
// PDF: a hidden mille-X window (?print=<note>) draws the note with the Notes preview itself (cards, chips, tables,
// pictures, maths), in the light theme, then says it's ready and main prints it (outputs.ts). Frozen by nature: what
// the note shows at that moment.
// Markdown: the note made portable (shared/portableMd.ts), its pictures copied beside it.
import { useEffect, useState, type ReactNode } from 'react'
import { findTables } from '@shared/tables'
import { portableMd } from '@shared/portableMd'
import { api, useData } from '@/state/data'
import { useTheme } from '@/state/theme'
import { liveResult } from '@/components/liveData'
import { texMacros } from '@/components/texMacros'
import { Markdown } from '@/components/Markdown'
import { noteImageUrl } from './Notes'

const PRINT_CSS = `
html, body, #root { height: auto !important; overflow: visible !important; background: #fff !important; }
body { user-select: text; }
.note-print { padding: 0; max-width: none; }
.note-print .md { color: var(--text); }
.note-print .tb-scroll, .note-print .scroll { overflow: visible !important; max-height: none !important; }
.note-print .md-img-row, .note-print .md-math, .note-print .tb-wrap, .note-print pre, .note-print [class*='card'] { break-inside: avoid; }
.note-print h1, .note-print h2, .note-print h3, .note-print h4 { break-after: avoid; }
@page { size: A4; margin: 16mm 15mm; }
`

/** Wait until the page stops changing (pictures loaded, live tables read, cards drawn), at most `max` ms. */
async function settled(max = 10000): Promise<void> {
  const t0 = Date.now()
  await document.fonts.ready
  let last = ''
  let same = 0
  while (Date.now() - t0 < max) {
    await Promise.all([...document.images].map((im) => (im.complete ? null : im.decode().catch(() => null))))
    await new Promise((r) => setTimeout(r, 250))
    const now = document.getElementById('root')?.innerHTML ?? ''
    same = now === last && !now.includes('>…<') ? same + 1 : 0
    if (same >= 2) return
    last = now
  }
}

export function NotePrint({ name }: { name: string }): ReactNode {
  const data = useData((s) => s.data)
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    // light, for this window only (never the setting: no localStorage)
    document.documentElement.dataset.theme = 'light'
    document.documentElement.style.colorScheme = 'light'
    useTheme.setState({ theme: 'light' })
    const st = document.createElement('style')
    st.textContent = PRINT_CSS
    document.head.appendChild(st)
  }, [])
  useEffect(() => {
    if (data && text === null) void api<string>('notes:read', name).then((t) => setText(t ?? ''), () => setText(''))
  }, [data, name, text])
  useEffect(() => {
    if (text === null) return
    void settled().then(() => window.millex?.send('print:ready'))
  }, [text])
  if (!data || text === null) return null
  return (
    <div className="note-print" data-spec-id="P5.5">
      <Markdown src={text} h={{ citeExists: (k) => data.allItems.some((i) => i.key === k), resolveImg: noteImageUrl }} />
    </div>
  )
}

/** A picture's file on disk, from the URL the notes use for it (null: on the web, or inline). */
function imageFile(p: string): string | null {
  const u = noteImageUrl(p)
  const m = /^millex-file:\/\/local\/([^?]+)/.exec(u)
  return m ? decodeURIComponent(m[1]) : null
}

/** The note as portable markdown, and the pictures to copy beside it ({ from: file on disk, to: path in the .md }). */
export async function noteMarkdown(text: string, folder: string): Promise<{ md: string; images: { from: string; to: string }[] }> {
  const data = useData.getState().data
  const lines = text.split('\n')
  const live = findTables(lines).filter((t) => t.live)
  // CSV tables are read on demand: ask for each, then give them a moment
  for (let n = 0; n < 20 && live.some((t) => liveResult(t).table.rows.some((r) => r[0] === '…')); n++) await new Promise((r) => setTimeout(r, 150))
  const images: { from: string; to: string }[] = []
  const taken = new Set<string>()
  const md = portableMd(text, {
    item: (k) => data?.allItems.find((i) => i.key === k),
    ticket: (k) => data?.tickets?.find((t) => t.key === k),
    liveTable: (at) => {
      const r = liveResult(at)
      return r.error ? null : r.table
    },
    image: (p) => {
      if (/^(https?|data):/.test(p)) return p
      const from = imageFile(p)
      if (!from) return p
      const known = images.find((i) => i.from === from)
      if (known) return known.to
      const base = from.split(/[\\/]/).pop() ?? 'image.png'
      let to = `${folder}/${base}`
      for (let n = 2; taken.has(to); n++) to = `${folder}/${base.replace(/(\.\w+)?$/, `-${n}$1`)}`
      taken.add(to)
      images.push({ from, to })
      return encodeURI(to)
    },
    macros: texMacros()
  })
  return { md, images }
}
