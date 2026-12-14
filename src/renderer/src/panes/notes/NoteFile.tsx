// P5.16 · A file beside notes, open in the Notes pane: code with its highlighting (editable unless it's linked read-only),
// a CSV as a live table (or its text to edit), a picture. Linked files follow the file on disk; the link's settings
// (whether edits go to the file, or make it a copy here) are in the pane header (LinkMenu).
import type { ReactNode } from 'react'
import type { NoteMeta } from '@shared/types'
import { liveToMd } from '@shared/tables'
import { CodeEditor } from '@/components/CodeEditor'
import { langSupport } from '@/components/codeLangs'
import { Markdown } from '@/components/Markdown'
import { Menu } from '@/components/ui'
import { Icon } from '@/components/icons'
import { api } from '@/state/data'
import { useStore } from '@/state/store'

/** The markdown of a live table showing a CSV in Notes (its path from the project folder: notes/…). */
export const csvTableMd = (name: string): string => liveToMd({ rows: [], align: [], meta: {} }, { kind: 'csv', arg: `notes/${name}`, columns: null, align: [] })

/** What dragging a file from the list into a note puts there: a picture, a live table, or (code) its card. */
export function dropFor(n: NoteMeta): { card?: string; title?: string } {
  if (n.kind === 'image') return { card: `![${n.title}](${n.name})` }
  if (n.kind === 'csv') return { card: csvTableMd(n.name) }
  return { title: n.title }
}

const editable = (m: NoteMeta): boolean => !m.link || (m.link.write && !m.link.missing)

export function FileView({ meta, text, url, preview, onChange }: { meta: NoteMeta; text: string; url: string; preview: boolean; onChange: (t: string) => void }): ReactNode {
  if (meta.link?.missing) {
    return (
      <div className="col-flex" style={{ gap: 8, maxWidth: 520 }}>
        <strong>Can't find the linked file</strong>
        <span className="muted" style={{ wordBreak: 'break-all' }}>{meta.link.path}</span>
        <span className="muted">It may have moved, or not be synced to this computer yet. It shows again once it's back.</span>
      </div>
    )
  }
  if (meta.kind === 'image') {
    return (
      <div data-spec-id="P5.16" style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
        <img src={url} alt={meta.title} draggable={false} style={{ maxWidth: '100%', borderRadius: 6, background: 'repeating-conic-gradient(var(--bg-hover) 0 25%, transparent 0 50%) 0 0 / 16px 16px' }} />
      </div>
    )
  }
  if (meta.kind === 'csv' && preview) {
    return (
      <div data-spec-id="P5.16">
        <Markdown src={csvTableMd(meta.name)} />
      </div>
    )
  }
  const ro = !editable(meta)
  return (
    <div data-spec-id="P5.16" style={{ height: '100%', minHeight: 200 }}>
      <CodeEditor value={text} onChange={ro ? undefined : onChange} readOnly={ro} language={meta.kind === 'code' ? langSupport(meta.lang ?? '') : undefined} gutter />
    </div>
  )
}

/** P5.16 · A linked file's header button: where it is, whether edits change it, and making it a copy here. */
export function LinkMenu({ meta, onCopied }: { meta: NoteMeta; onCopied: (name: string) => void }): ReactNode {
  const l = meta.link!
  const toast = useStore.getState().toast
  return (
    <Menu
      align="right"
      width={300}
      trigger={(o) => (
        <button className={`btn${l.write ? ' on' : ''}`} data-spec-id="P5.16" title={`Linked to ${l.path}${l.write ? ' · edits change the file' : ' · read-only'}`} onClick={o}>
          <Icon name="link" size={15} /> <span className="muted">{l.write ? '✎' : '🔒'}</span>
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="muted" style={{ fontSize: 11.5, padding: '6px 10px', wordBreak: 'break-all' }}>{l.path}</div>
          <div className={`menu-item${l.write ? ' on' : ''}`} onClick={() => void api('notes:linkWrite', meta.name, !l.write)}>
            <span style={{ width: 16, display: 'inline-block' }}>{l.write ? '✓' : ''}</span>Edits change the file on disk
          </div>
          <div
            className="menu-item"
            title="Keep the file as it is now in Notes, no longer following the one on disk"
            onClick={async () => {
              close()
              onCopied(await api<string>('notes:unlink', meta.name))
              toast(`“${meta.title}” is now a copy in Notes`, 'ok')
            }}
          >
            <span style={{ width: 16, display: 'inline-block' }} />Make it a copy here (unlink)
          </div>
        </>
      )}
    </Menu>
  )
}
