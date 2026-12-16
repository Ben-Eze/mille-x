// P2.7 · rename a reference (paper, page, video…): a box over the title being renamed, from the Library's list (right-click
// › Rename), the Web (right-click a node › Rename), the Reader's title top left (right-click or double-click), or F2
// (item.rename) for the one you're on. Enter or clicking away keeps it, Esc doesn't. Only the title changes: the
// citation key stays (P9.5), so citations to it keep working.
import { useEffect, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import { api, itemById } from '@/state/data'
import { useStore } from '@/state/store'
import { deckFlush } from '@/panes/outputs/deck/control'

type Box = { x: number; y: number; w: number; h: number }
export const useRename = create<{ at: { id: string; box: Box; deck?: string } | null }>(() => ({ at: null }))

/** Rename an item, the box over `over` (the title's element or rect), else near the top of the window. */
export function renameItem(id: string, over?: Element | DOMRect | null): void {
  const r = over instanceof Element ? over.getBoundingClientRect() : over
  const box = r && r.width > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : { x: innerWidth / 2 - 220, y: 90, w: 440, h: 32 }
  useRename.setState({ at: { id, box } })
}

/** P10.7 · rename a presentation (its folder stage\<name>.deck): the box over its name, or near the top. */
export function renameDeck(name: string, over?: Element | DOMRect | null): void {
  renameItem('', over)
  useRename.setState((s) => ({ at: s.at && { ...s.at, deck: name } }))
}

async function saveDeckName(name: string, title: string): Promise<void> {
  const s = useStore.getState()
  try {
    await deckFlush.get(name)?.()
    const to = await api<string>('deck:rename', name, title)
    if (to === name) return
    const o = useStore.getState().panes.outputs
    s.setPane('outputs', { sel: o.sel === name ? to : o.sel, deck: o.deck === name ? to : o.deck })
    s.toast(`Renamed · ${to.replace(/\.deck$/, '')}`, 'ok')
  } catch (e) {
    s.toast(String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'warn')
  }
}

export function RenameBox(): ReactNode {
  const at = useRename((s) => s.at)
  const input = useRef<HTMLInputElement>(null)
  const it = at?.deck ? { id: '', title: at.deck.replace(/\.deck$/, '') } : at ? itemById(at.id) : undefined
  useEffect(() => {
    // after the menu that opened it has closed (it hands focus back as it goes)
    const t = setTimeout(() => {
      input.current?.focus()
      input.current?.select()
    }, 0)
    return () => clearTimeout(t)
  }, [at])
  if (!at || !it) return null
  let done = false
  const finish = (keep: boolean): void => {
    if (done) return
    done = true
    const title = input.current?.value.replace(/\s+/g, ' ').trim() ?? ''
    useRename.setState({ at: null })
    if (!keep || !title || title === it.title) return
    if (at.deck) return void saveDeckName(at.deck, title)
    void api('item:update', it.id, { title }).then(() => useStore.getState().toast(`Renamed · ${title}`, 'ok'))
  }
  const w = Math.min(innerWidth - 16, Math.max(at.box.w, 320))
  const x = Math.max(8, Math.min(at.box.x, innerWidth - w - 8))
  const h = Math.max(at.box.h, 30)
  return (
    <input
      ref={input}
      className="fld rename-box"
      data-spec-id="P2.7"
      defaultValue={it.title}
      aria-label={at.deck ? 'Name of the presentation' : 'Title'}
      style={{ position: 'fixed', zIndex: 300, left: x, top: at.box.y + at.box.h / 2 - h / 2, width: w, height: h, fontSize: 13, padding: '0 8px', boxShadow: '0 0 0 2px var(--accent), 0 8px 24px rgb(0 0 0 / calc(.4 * var(--sh)))' }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      onBlur={() => finish(true)}
    />
  )
}
