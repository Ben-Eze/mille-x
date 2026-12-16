// P10.8 · The deck tray: things gathered for a deck (from Notes, the Reader, the Board, file lists), each with an
// optional note, until they're put on a slide. stage\<name>.deck\tray.json (written atomically) + tray\ for files.
// Pure: the main process, the editor and the tests share it.

export type TrayKind = 'image' | 'table' | 'text' | 'quote' | 'ticket' | 'csv'

export interface TrayItem {
  id: string
  /** ISO time */
  added: string
  note: string
  kind: TrayKind
  /** image / csv: a live link to the file (`code:figs/err.png`) or a copy in the deck's tray\ folder */
  src?: { live: string } | { file: string }
  /** text / table / quote / ticket: markdown (maths and citations kept) */
  md?: string
  /** where it came from: a label, and a place to go back to (see `openFrom` in the renderer); a region of a paper's
   *  page: x, y, w, h as fractions of the page (P10.5.17) */
  from?: { label: string; open?: string; region?: number[] }
  /** put on a slide (stays in the tray, faded, until removed or Clear used) */
  used?: boolean
}

/** What a pane hands over to Add to deck: the tray item before it has a deck, an id or a stored file. */
export interface TrayDraft {
  kind: TrayKind
  md?: string
  /** an image or CSV file on disk: linked live when it's in the code or research folder, else copied */
  path?: string
  /** an image's bytes (a pasted picture, a region of a PDF page) */
  bytes?: Uint8Array
  ext?: string
  from?: { label: string; open?: string; region?: number[] }
  /** a suggested note (e.g. the ticket's title); the user can change it */
  note?: string
}

/** A short label for a row when there's no note. */
export function trayLabel(it: Pick<TrayItem, 'kind' | 'md' | 'src' | 'note'> & { from?: TrayItem['from'] }): string {
  if (it.note.trim()) return it.note.trim()
  const line = (it.md ?? '').split('\n').find((l) => l.trim() && !/^\s*\|?\s*:?-{3}/.test(l)) ?? ''
  const text = line.replace(/^[>#\s|*-]+/, '').replace(/[\s|]+$/, '').replace(/\[@[^\]]*\]/g, '').replace(/[*_`$]/g, '').replace(/\s*\|\s*/g, ' · ').trim().slice(0, 80)
  if (text) return text
  // a picture: where it came from (a region of a page: the paper and page), else its file's name
  if (it.from?.label) return it.from.label
  const s = it.src && ('live' in it.src ? it.src.live.split(':').slice(1).join(':') : it.src.file)
  return s ? s.split('/').pop()! : it.kind
}

/** The size a placed item starts at on the 1920 × 1080 slide (text: by its lines; the editor fits images itself). */
export function placedSize(it: Pick<TrayItem, 'kind' | 'md'>, rows = 0): { w: number; h: number } {
  if (it.kind === 'table' || it.kind === 'csv') return { w: 1400, h: Math.min(820, 70 + 58 * Math.max(2, rows)) }
  const lines = (it.md ?? '').split('\n').filter((l) => l.trim()).length || 1
  const chars = (it.md ?? '').length
  const wrapped = Math.max(lines, Math.ceil(chars / 52))
  return { w: it.kind === 'ticket' ? 900 : 1400, h: Math.min(820, 40 + 60 * wrapped) }
}

/** Speaker notes live in the slide as `<aside class="notes">` (hidden on the slide, shown to the presenter). */
export const NOTES_SEL = 'aside.notes'
