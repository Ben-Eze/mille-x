// T.7 · the ticket(s) you're working on, always in the top bar (hidden in focus mode). One starred ticket → a chip with
// its checklist progress and a promote button; several → a stack with a count that expands into cards.
import type { ReactNode } from 'react'
import { STATUS_LABEL, checklist, type Ticket } from '@shared/tickets'
import { useStore } from '@/state/store'
import { useData } from '@/state/data'
import { copyTicket, nextStatus, promote, sendToClaude, toggleStar } from '@/state/tickets'
import { Menu, useWindowSize } from '@/components/ui'
import { IconText } from '@/components/icons'
import '@/panes/board/board.css'

function openOnBoard(t: Ticket): void {
  const s = useStore.getState()
  s.setPane('board', { sel: t.key, detail: t.key })
  s.openPane('board')
}

const promoteLabel = (t: Ticket): string => (nextStatus(t.status) === 'done' ? '✓ Done' : `→ ${STATUS_LABEL[nextStatus(t.status)!]}`)

function Progress({ t }: { t: Ticket }): ReactNode {
  const c = checklist(t.body)
  return c.total ? <span className="prog">☑ {c.done}/{c.total}</span> : null
}

export function ActiveTickets(): ReactNode {
  const focusMode = useStore((s) => s.focusMode)
  const all = useData((s) => s.data?.tickets)
  const { w } = useWindowSize()
  const list = (all ?? []).filter((t) => t.star && t.status !== 'done').sort((a, b) => b.updated.localeCompare(a.updated))
  if (focusMode || !list.length) return null
  const top = list[0]
  const titleW = w >= 1600 ? 260 : w >= 1360 ? 180 : 110

  return (
    <div className="active-tix" data-spec-id="T.7">
      <Menu
        align="right"
        width={360}
        trigger={(open) => (
          <div
            className={`stack${list.length > 1 ? ' multi' : ''}`}
            title={list.length > 1 ? `${list.length} tickets you're working on · click to expand` : `${top.key}: ${top.title}\n${STATUS_LABEL[top.status]} · click to open on the board`}
            onClick={() => (list.length > 1 ? open() : openOnBoard(top))}
          >
            <span style={{ color: 'var(--accent)' }}>★</span>
            <span className="k">{top.key}</span>
            <span className="t" style={{ maxWidth: titleW }}>{top.title}</span>
            <Progress t={top} />
            {list.length > 1 && <span className="n">+{list.length - 1}</span>}
            {list.length === 1 && (
              <button className="btn sm ghost go" title={`Promote ${top.key} ${promoteLabel(top)}`} onClick={(e) => { e.stopPropagation(); void promote(top) }}>
                {promoteLabel(top)}
              </button>
            )}
          </div>
        )}
      >
        {(close) => (
          <div className="tix-pop">
            <div className="grp" style={{ padding: '2px 2px 0' }}>Working on · {list.length}</div>
            {list.map((t) => (
              <div key={t.key} className="tix-card">
                <div className="row-flex">
                  <span className="mono" style={{ color: 'var(--accent)', fontSize: 11 }}>{t.key}</span>
                  <span className="chip" style={{ fontSize: 10 }}>{STATUS_LABEL[t.status]}</span>
                  <Progress t={t} />
                  <span className="spacer" style={{ flex: 1 }} />
                  <button className="btn sm ghost" title="Unstar: no longer working on it" onClick={() => void toggleStar(t)}>☆</button>
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.35, cursor: 'pointer' }} onClick={() => { close(); openOnBoard(t) }}>{t.title}</div>
                <div className="row-flex" style={{ flexWrap: 'wrap' }}>
                  <button className="btn sm pri" onClick={() => void promote(t)}>{promoteLabel(t)}</button>
                  <button className="btn sm" onClick={() => copyTicket(t, 'commit')} title="Copy “KEY: title” for a commit message">Copy prefix</button>
                  <button className="btn sm" title="Send to Claude" onClick={() => { close(); sendToClaude(t) }}><IconText icon="toclaude" label="Claude" size={15} /></button>
                  <button className="btn sm ghost" onClick={() => { close(); openOnBoard(t) }}>Open</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Menu>
    </div>
  )
}
