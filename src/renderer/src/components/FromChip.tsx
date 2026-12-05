// P4.9 · "from" chip: why this item is here. "← Vlachas 2020 · ref [31] · p. 7": click goes back to that paper at that
// page; × removes the link (the opens stay). Shown only for real follows (links-v2), never for a guess.
import type { ReactNode } from 'react'
import { isFollow } from '@shared/journeys'
import { whyLabel } from '@shared/around'
import type { TrailEvent } from '@shared/types'
import { api, itemById, paneFor, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { useStore } from '@/state/store'
import { Icon } from './icons'

/** The latest follow that brought you to this item. */
export function followTo(id: string | undefined, trails: TrailEvent[]): TrailEvent | undefined {
  if (!id) return undefined
  for (let i = trails.length - 1; i >= 0; i--) if (trails[i].item === id && isFollow(trails[i])) return trails[i]
  return undefined
}

export function FromChip({ id }: { id?: string }): ReactNode {
  const trails = useData((s) => s.data?.trails)
  const e = followTo(id, trails ?? [])
  const from = itemById(e?.from)
  if (!e || !from) return null
  const why = whyLabel(e.how, e.why)
  const back = (): void => {
    openItem(from)
    if (e.why?.page && paneFor(from) === 'reader') useStore.getState().setPane('reader', { gotoPage: e.why.page })
  }
  return (
    <span className="from-chip" data-spec-id="P4.9" title={`Followed from ${from.title}${e.why?.page ? `, page ${e.why.page}` : ''} · click: go back there`} onClick={back}>
      <Icon name="back" size={11} />
      <span className="t">{shortLabel(from).split(' · ')[0]} · {why}</span>
      <span
        className="x"
        title="Remove this link"
        onClick={(ev) => {
          ev.stopPropagation()
          void api('trail:unlink', id, from.id).then(() => useStore.getState().toast('Link removed', 'ok'))
        }}
      >
        <Icon name="close" size={10} />
      </span>
    </span>
  )
}
