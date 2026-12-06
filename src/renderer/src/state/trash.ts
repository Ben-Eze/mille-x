// D32 · Deleting: always a toast that says so, with a link to the Recently deleted it went to. Notes have theirs in the
// Notes pane (P5.1); tickets, calendar events and papers share the Recently deleted panel (overlays/Trash.tsx).
import type { Item, TrashKind } from '@shared/types'
import { useStore } from './store'
import { api, useData } from './data'

export type DeletedKind = TrashKind | 'note'

export function openTrash(kind: DeletedKind): void {
  const s = useStore.getState()
  if (kind === 'note') {
    s.setPane('notes', { trash: true, trashSel: null })
    s.openPane('notes')
    return
  }
  s.open({ id: 'trash', props: { kind } })
}

/** "Deleted “…”" with Recently deleted at its end. */
export function deletedToast(what: string, kind: DeletedKind): void {
  useStore.getState().toast(`Deleted ${what}`, 'ok', { label: 'Recently deleted', run: () => openTrash(kind) })
}

/** D32 · delete a paper (or any library item): out of the library and every project, into Recently deleted. */
export async function deleteItem(it: Item): Promise<void> {
  const s = useStore.getState()
  await api('item:delete', it.id)
  if (s.panes.library.sel === it.id) s.setPane('library', { sel: null })
  if (useData.getState().current === it.id) useData.getState().setCurrent(null)
  deletedToast(`“${it.title}”`, 'item')
}
