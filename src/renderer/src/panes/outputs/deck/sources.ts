// P10.5.17 · where an object on a slide came from: a page (or a region of one) of a paper, a note, a ticket, a file
// (linked live, or copied in), a web address. Kept on the object (`data-source`, `data-source-label`,
// `data-source-region`; a live image's `data-live` / a frozen one's `data-origin` are sources too), shown on right-click
// (Source ▸ with a preview) and in the image toolbar, and gone back to in one click.
import { useStore } from '@/state/store'
import { api } from '@/state/data'
import { openFrom } from '@/state/tray'
import { openUrl } from '@/state/open'

export type SourceKind = 'paper' | 'note' | 'ticket' | 'live' | 'file' | 'url'
export interface Source {
  kind: SourceKind
  /** paper:<id>#<page> · note:<name> · ticket:<key> · code:<path> / research:<path> (live) · file:<abs> · url:<url> */
  open: string
  label: string
  /** a region of the page it was cut from: x, y, w, h as fractions of the page */
  region?: [number, number, number, number]
  /** a live image frozen into the deck (its link kept as data-origin) */
  frozen?: boolean
}
/** What an adder knows about where a thing came from (a tray item's `from`). */
export interface From {
  label: string
  open?: string
  region?: number[]
}

const base = (p: string): string => p.split(/[\\/]/).pop() || p
const kindOf = (open: string): SourceKind | null => {
  const k = open.slice(0, open.indexOf(':'))
  if (k === 'paper' || k === 'note' || k === 'ticket' || k === 'file' || k === 'url') return k
  if (k === 'code' || k === 'research') return 'live'
  if (/^https?:/.test(open)) return 'url'
  return null
}

/** Where `el` came from, if that's known. */
export function sourceOf(el: Element): Source | null {
  const open = el.getAttribute('data-source')
  if (open) {
    const kind = kindOf(open)
    if (kind) {
      const reg = el.getAttribute('data-source-region')?.split(',').map(Number)
      const region = reg?.length === 4 && reg.every((n) => Number.isFinite(n)) ? (reg as [number, number, number, number]) : undefined
      return { kind, open: kind === 'url' && !open.startsWith('url:') ? `url:${open}` : open, label: el.getAttribute('data-source-label') || base(open.slice(open.indexOf(':') + 1)), ...(region ? { region } : {}) }
    }
  }
  const live = el.getAttribute('data-live')
  if (live) return { kind: 'live', open: live, label: base(live) }
  const origin = el.getAttribute('data-origin')
  if (origin) return { kind: 'live', open: origin, label: base(origin), frozen: true }
  return null
}

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
/** The attributes that keep a source on a new object (` data-source="…" …`, or '' when nothing is known). */
export function srcAttrs(f: From | null | undefined): string {
  if (!f?.open) return ''
  const reg = f.region?.length === 4 ? ` data-source-region="${f.region.map((n) => Math.round(n * 10000) / 10000).join(',')}"` : ''
  return ` data-source="${attr(f.open)}" data-source-label="${attr(f.label)}"${reg}`
}

/** The absolute path of a live ref (code:… / research:…). */
export const liveFile = (ref: string): Promise<string | null> => api<string | null>('deck:liveFile', ref)

/** Opens the code viewer (P6.2) on a file, at a line. */
export function openInCode(file: string, line?: number): void {
  const s = useStore.getState()
  s.setPane('code', { file, sel: line ? [line, line] : null })
  s.openPane('code')
}

/** Goes to where it came from: the paper at its page, the note, the ticket, the file (in the code viewer; a file outside
 *  the code and research folders: shown in its folder), the web page (in the Browser). */
export async function goToSource(s: Source): Promise<void> {
  const v = s.open.slice(s.open.indexOf(':') + 1)
  if (s.kind === 'paper' || s.kind === 'note' || s.kind === 'ticket') return openFrom(s.open)
  if (s.kind === 'url') return openUrl(v)
  if (s.kind === 'live') {
    const f = await liveFile(s.open)
    if (f) return openInCode(f)
    return useStore.getState().toast('That file is no longer there', 'warn')
  }
  if (s.kind === 'file') window.millex?.showInFolder(v)
}

/** The scripts in the code folder that name a figure's file (what made it, most likely). */
export const madeBy = (ref: string): Promise<{ file: string; line: number; text: string }[]> => api('deck:madeBy', ref)
