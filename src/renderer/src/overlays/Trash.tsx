// D32 · Recently deleted: tickets (this project's), calendar events and papers you deleted, kept for 30 days. Restore
// puts one back (Show takes you to it); Delete forever removes it now. Notes have theirs in the Notes pane (P5.1).
import { useEffect, useState, type ReactNode } from 'react'
import type { Trashed, TrashKind } from '@shared/types'
import { useStore } from '@/state/store'
import { api, useData } from '@/state/data'
import { openTrash } from '@/state/trash'
import { revealEvent, useCal } from '@/state/calendar'
import { Seg } from '@/components/ui'
import { Icon, type IconName } from '@/components/iconSet'
import { MONTHS, WEEKDAYS, clock } from '@shared/when'
import { Modal, Title } from './Popover'

const KINDS: TrashKind[] = ['ticket', 'event', 'item']
const LABEL: Record<TrashKind, string> = { ticket: 'Tickets', event: 'Events', item: 'Papers' }
const ICON: Record<TrashKind, IconName> = { ticket: 'kanban', event: 'calendar', item: 'page' }

const day = (iso: string): string => {
  const d = new Date(iso)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}
const daysLeft = (t: Trashed): number => Math.max(0, Math.ceil((Date.parse(t.expires) - Date.now()) / 86400000))
const eventWhen = (t: Trashed): string => {
  if (!t.at) return ''
  const d = new Date(t.at)
  return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()]}${t.allDay ? '' : `, ${clock(d)}`}`
}

/** Take you to something you restored. */
function show(t: Trashed): void {
  const s = useStore.getState()
  s.closeOverlay()
  if (t.kind === 'ticket') {
    s.setPane('board', { sel: t.ref, detail: t.ref })
    s.openPane('board')
  } else if (t.kind === 'event') {
    void useCal.getState().load().then(() => revealEvent(t.ref))
  } else {
    s.setPane('library', { sel: t.ref })
    s.openPane('library')
  }
}

export function TrashPanel(): ReactNode {
  const start = useStore((s) => s.overlay?.props?.kind as TrashKind | undefined)
  const [kind, setKind] = useState<TrashKind>(start && KINDS.includes(start) ? start : 'ticket')
  const [list, setList] = useState<Trashed[] | null>(null)
  const project = useData((s) => s.data?.project.name)
  const s = useStore.getState
  const load = (): void => void (window.millex && api<Trashed[]>('trash:list', kind).then(setList).catch(() => setList([])))
  useEffect(() => {
    setList(null)
    load()
  }, [kind])

  const restore = async (t: Trashed): Promise<void> => {
    try {
      await api('trash:restore', t.kind, t.id)
      s().toast(`Restored “${t.title}”`, 'ok', { label: 'Show', run: () => show(t) })
    } catch (e) {
      s().toast((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'warn')
    }
    load()
  }
  const purge = async (t: Trashed): Promise<void> => {
    if (!confirm(`Delete “${t.title}” for good? This can't be undone.`)) return
    await api('trash:purge', t.kind, t.id)
    load()
  }

  return (
    <Modal width={560} spec="D32">
      <Title sub={<>Kept for 30 days, then removed for good. Deleted notes are in Notes › <a href="#" style={{ color: 'var(--accent)', textDecoration: 'none' }} onClick={(e) => { e.preventDefault(); s().closeOverlay(); openTrash('note') }}>Recently deleted</a>.</>}>Recently deleted</Title>
      <Seg options={KINDS} value={kind} onChange={setKind} labels={LABEL} />
      {kind === 'ticket' && project && <span className="muted" style={{ fontSize: 12, marginTop: -4 }}>Tickets of {project}</span>}
      <div className="col-flex" style={{ gap: 2 }}>
        {list?.length === 0 && <span className="muted" style={{ fontSize: 13, padding: '10px 2px' }}>Nothing here.</span>}
        {list?.map((t) => (
          <div key={t.id} className="trash-row">
            <span className="trash-ic"><Icon name={ICON[t.kind]} size={15} /></span>
            <div className="col-flex grow" style={{ gap: 2, minWidth: 0 }}>
              <span className="ell" style={{ fontSize: 13 }}>
                {t.kind === 'ticket' && <span className="mono" style={{ color: 'var(--accent)', marginRight: 7 }}>{t.sub}</span>}
                {t.title}
              </span>
              <span className="muted" style={{ fontSize: 11 }}>
                {t.kind === 'event' ? `${eventWhen(t)} · ` : t.kind === 'item' && t.sub ? `${t.sub} · ` : ''}deleted {day(t.deleted)} · {daysLeft(t)} days left
              </span>
            </div>
            <button className="btn sm pri" onClick={() => void restore(t)}>Restore</button>
            <button className="btn sm ghost" style={{ color: 'var(--bad)' }} title="Delete for good" onClick={() => void purge(t)}>Delete forever</button>
          </div>
        ))}
      </div>
    </Modal>
  )
}
