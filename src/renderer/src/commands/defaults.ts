// Default commands and keys, from docs/01-interface.md §4 K.1/K.2. Edit keys in-app (O8) rather than here.
import { META, PANES, canCopy, paneLabel, typeOf, type PaneId, type PaneType } from '@/panes/registry'
import { PRESETS } from '@/state/layout'
import { useStore, activePane, activeType, claudeWeb, normaliseLayout, resolveCopy, type PaneStates } from '@/state/store'
import { applyRailKeys, useRail } from '@/state/rail'
import * as CW from '@/panes/claude/web'
import { undock } from '@/state/windows'
import { backToTalk, inDetour } from '@/state/present'
import { deckCtl, deckEditing, deckHistOk, deckKeysOk, deckTextKeysOk, type DeckAction } from '@/panes/outputs/deck/control'
import { stageCtl, stageKeysOk, type StageAction } from '@/panes/outputs/stage/control'
import { SCENES } from '@/mock/scenes'
import type { Item } from '@shared/types'
import { api, itemById, saveCapture, shortLabel, useData } from '@/state/data'
import { stepHistory } from '@/state/open'
import { rememberCopy, selectionInPaper } from '@/state/clips'
import { openTrash } from '@/state/trash'
import { renameItem } from '@/components/RenameItem'
import { register, type Command } from './registry'
import * as NL from '@/components/notesLive'
import { openLinkEditor } from '@/panes/notes/NoteMenus'
import * as TK from '@/state/tickets'
import * as CAL from '@/panes/calendar/Calendar'
import { backgroundShown, openImgLatex } from '@/state/imgLatexJobs'
import { addHereToDeck, newDeckFromLast } from '@/state/tray'
import { REGION_EVENT } from '@/panes/reader/RegionToDeck'

const S = useStore.getState
const LEADER_PANE: Record<PaneType, string> = { library: 'l', browser: 'b', reader: 'r', notes: 'n', code: 'c', write: 'w', claude: 'k', bib: 'i', outputs: 'o', board: 'j', calendar: 'a' }
const PRESET_LEADER: Record<string, string> = { halves: 'h', thirds: 't', grid: 'q', cutoutCorner: 'c', single: '1', bigStack: 'b' }

const placeholder = (what: string) => () => S().toast(`${what} · placeholder (arrives in a later phase)`, 'info')

function ensureOpen(t: PaneType): void {
  const id = resolveCopy(t)
  if (!S().layout.focus.slots.includes(id) && S().layout.focus.cutout?.pane !== id) S().openPane(id)
}

/** Open / beside for each pane, on the key of its place in the rail (Settings › Layout; a hidden pane has no key but
 *  the palette still opens it). Registered again whenever the rail changes. */
function paneCommands(): Command[] {
  const cmds: Command[] = []
  for (const p of PANES) {
    cmds.push({ id: `pane.open.${p.type}`, title: `Open ${p.name}`, group: 'Panes', keys: p.key ? [`Alt+${p.key}`] : [], leader: `p ${LEADER_PANE[p.type]}`, spec: p.spec, run: () => S().openPane(p.type) })
    cmds.push({ id: `pane.beside.${p.type}`, title: `Open ${p.name} beside`, group: 'Panes', keys: p.key ? [`Alt+Shift+${p.key}`] : [], spec: p.spec, run: () => S().openPane(p.type, 'beside') })
    // ST.5: another copy (not for Map, Library, Bibliography, Board)
    if (canCopy(p.type)) cmds.push({ id: `pane.new.${p.type}`, title: `New ${p.name} (another copy, beside)`, group: 'Panes', spec: 'ST.5', run: () => void S().newCopy(p.type, 'beside') })
  }
  return cmds
}

// L: the rail's order or hidden panes changed → new keys, and the side columns follow (hidden panes leave them)
useRail.subscribe((p, prev) => {
  if (p.order === prev.order && p.hidden === prev.hidden) return
  applyRailKeys(p)
  register(paneCommands())
  useStore.setState((s) => ({ layout: normaliseLayout(s.layout) }))
})

export function registerDefaults(): void {
  const cmds: Command[] = []

  // ---------------------------------------------------------------- panes
  cmds.push(...paneCommands())
  cmds.push({
    id: 'pane.toNewWindow', title: 'Move this pane to a new window (other screen)', group: 'Panes', keys: ['Alt+W'], spec: 'ST.6',
    run: () => {
      const a = activePane()
      if (a) void undock(a)
    }
  })
  cmds.push({
    id: 'pane.newCopy', title: 'New copy of this pane, beside it', group: 'Panes', keys: ['Alt+N'], spec: 'ST.5',
    run: () => {
      const a = activeType()
      if (!a) return
      if (!canCopy(a)) return S().toast(`${META[a].name} exists once (Map, Library, Bibliography and Board can't be copied)`, 'info')
      // A copy starts where this one is (same paper / note / file), so you can look at two places at once.
      const st = S().panes as Record<string, unknown>
      const same = { reader: ['doc'], notes: ['note', 'preview'], code: ['file', 'mode'], claude: ['tab'], outputs: ['sel'] } as Record<string, string[]>
      const from = (st[activePane()!] ?? {}) as Record<string, unknown>
      void S().newCopy(a, 'beside', Object.fromEntries((same[a] ?? []).map((k) => [k, from[k]])))
    }
  })
  // The Reader you're in (with two Readers open, J/K scroll the active one).
  const activeReaderScroll = (): HTMLElement | null => document.querySelector<HTMLElement>('.pane.in-focus.active [data-reader-scroll]') ?? document.querySelector<HTMLElement>('[data-reader-scroll]')
  let lastClosed: PaneId[] = []
  cmds.push(
    // Ctrl+← → are back / forward (T.3); cycling panes through focus moved to Ctrl+Tab (5 Dec 2026)
    { id: 'pane.cycleNext', title: 'Next pane into focus', group: 'Panes', keys: ['Ctrl+Tab'], spec: 'ST', run: () => S().cycle(1) },
    { id: 'pane.cyclePrev', title: 'Previous pane into focus', group: 'Panes', keys: ['Ctrl+Shift+Tab'], spec: 'ST', run: () => S().cycle(-1) },
    { id: 'zone.next', title: 'Move to next zone', group: 'Panes', keys: ['Ctrl+Shift+Right'], spec: 'ST.4', run: () => S().moveZone(1) },
    { id: 'zone.prev', title: 'Move to previous zone', group: 'Panes', keys: ['Ctrl+Shift+Left'], spec: 'ST.4', run: () => S().moveZone(-1) },
    { id: 'pane.toSide', title: 'Send pane to side column', group: 'Panes', keys: ['Ctrl+W'], spec: 'ST', run: () => S().sendToSide() },
    {
      id: 'pane.close', title: 'Close pane', group: 'Panes', keys: ['Ctrl+Shift+W'], spec: 'PH',
      run: () => {
        const a = activePane()
        if (a) {
          lastClosed = [a, ...lastClosed]
          S().closePane(a)
        }
      }
    },
    {
      id: 'pane.reopen', title: 'Reopen closed pane', group: 'Panes', keys: ['Ctrl+Shift+T'], spec: 'ST',
      run: () => {
        const p = lastClosed.shift()
        if (p) S().openPane(p)
      }
    },
    { id: 'pane.pin', title: 'Pin / unpin active pane', group: 'Panes', spec: 'PH', run: () => { const a = activePane(); if (a) S().pin(a) } },
    {
      id: 'side.mode', title: 'Side columns: cycle full / chips / strip / hidden', group: 'Panes', keys: ['Ctrl+\\'], spec: 'ST.2',
      run: () => {
        const order = ['auto', 'full', 'chips', 'strip', 'hidden'] as const
        const m = order[(order.indexOf(S().sideMode) + 1) % order.length]
        S().setSideMode(m)
        S().toast(`Side columns: ${m}`, 'info')
      }
    }
  )

  // ---------------------------------------------------------------- layout
  cmds.push(
    { id: 'layout.picker', title: 'Layout presets…', group: 'Layout', keys: ['Ctrl+Alt+L'], spec: 'ST.4', run: () => S().open('layoutPicker') },
    { id: 'layout.snapLeft', title: 'Snap pane to left half', group: 'Layout', keys: ['Ctrl+Alt+Left'], spec: 'ST.4', run: () => { const a = activePane(); if (a) S().snapTo(a, 'left') } },
    { id: 'layout.snapRight', title: 'Snap pane to right half', group: 'Layout', keys: ['Ctrl+Alt+Right'], spec: 'ST.4', run: () => { const a = activePane(); if (a) S().snapTo(a, 'right') } },
    { id: 'layout.snapUp', title: 'Maximise pane (single)', group: 'Layout', keys: ['Ctrl+Alt+Up'], spec: 'ST.4', run: () => { const a = activePane(); if (a) S().snapTo(a, 'top') } },
    { id: 'layout.snapDown', title: 'Send pane to side column', group: 'Layout', keys: ['Ctrl+Alt+Down'], spec: 'ST.4', run: () => S().sendToSide() },
    { id: 'layout.cutout', title: 'Cutout: dock / cycle corner', group: 'Layout', keys: ['Ctrl+Alt+C'], leader: 'l c', spec: 'ST.4', run: () => S().cutoutCorner() },
    { id: 'layout.popOut', title: 'Pop cutout out into a split', group: 'Layout', spec: 'ST.4', run: () => S().popOut() },
    { id: 'layout.save', title: 'Save layout…', group: 'Layout', keys: ['Ctrl+Alt+S'], leader: 'l s', spec: 'ST.4', run: () => S().open('saveLayout') },
    { id: 'focusMode', title: 'Focus mode', group: 'Layout', keys: ['F11'], leader: 'f', spec: 'FM', run: () => S().toggleFocusMode() }
  )
  for (const p of PRESETS) {
    if (p.id === 'cutoutCorner') continue
    cmds.push({ id: `layout.preset.${p.id}`, title: `Layout: ${p.name}`, group: 'Layout', leader: `l ${PRESET_LEADER[p.id]}`, spec: 'ST.4', run: () => S().preset(p.id) })
  }
  for (let i = 0; i < 9; i++) {
    cmds.push({
      id: `layout.saved.${i + 1}`, title: `Saved layout ${i + 1}`, group: 'Layout', keys: [`Ctrl+${i + 1}`], spec: 'ST.4', hidden: true,
      run: () => S().applySaved(i)
    })
  }

  // ---------------------------------------------------------------- capture
  const browserCmd = (cmd: string): void => void window.dispatchEvent(new CustomEvent('millex:browser-cmd', { detail: cmd }))
  const cur = (): Item | undefined => itemById(useData.getState().current)
  cmds.push(
    {
      // O2 · with text selected in a paper, the capture is that passage, quoted from the paper (links-v2)
      id: 'capture.quick', title: 'Quick capture', group: 'Capture', keys: ['Ctrl+Shift+Space'], leader: 'c', spec: 'O2',
      run: () => {
        const q = selectionInPaper()
        S().open(q ? { id: 'capture', props: { value: q.text, quoted: { item: q.item, page: q.page } } } : 'capture')
      }
    },
    {
      id: 'item.save', title: 'Save to library', group: 'Capture', keys: ['Ctrl+S'], spec: 'P3.3',
      run: () => {
        if (activeType() === 'browser') return browserCmd('save')
        if (activeType() === 'code') return void window.dispatchEvent(new CustomEvent('millex:code-save'))
        const it = cur()
        S().toast(it ? `${shortLabel(it)} is in the library` : 'Nothing to save here · Ctrl+Shift+Space captures anything', 'info')
      }
    },
    {
      // P2.7 · rename the reference you're on: the Library's selected row, else the current item (the Reader's paper,
      // the Browser's page…); the box opens over its title where one shows
      id: 'item.rename', title: 'Rename this reference', group: 'Research', keys: ['F2'], spec: 'P2.7',
      run: () => {
        const a = activePane()
        const sel = a && typeOf(a) === 'library' ? ((S().panes as unknown as Record<string, { sel?: string | null } | undefined>)[a]?.sel ?? null) : null
        const it = (sel && itemById(sel)) || cur()
        if (!it) return S().toast('Nothing to rename here', 'info')
        const el =
          document.querySelector(`[data-title-of="${CSS.escape(it.id)}"]`) ??
          document.querySelector(`[data-node="${CSS.escape(it.id)}"]`) ??
          (a ? document.querySelector(`[data-pane-id="${CSS.escape(a)}"] .paper-switch`) : null)
        renameItem(it.id, el)
      }
    },
    {
      // SH.3 · copy and pin: stays in the clipboard history however much you copy after it
      id: 'clip', title: 'Copy and pin to the clipboard history', group: 'Capture', keys: ['Ctrl+Shift+C'], leader: 's p', spec: 'SH.3',
      run: () => {
        const a = activePane() ?? 'notes'
        if (typeOf(a) === 'browser') return browserCmd('clip')
        const sel = window.getSelection()?.toString().trim()
        if (!sel) return S().toast('Select some text first', 'info')
        // from a paper: its page too, and pasting into a note makes a reference card (P5.11)
        const p = selectionInPaper()
        const it = (p && itemById(p.item)) || cur()
        void api('clipboard:write', sel)
        rememberCopy(sel, p?.item, p?.page, a)
        S().addClip({ tag: typeOf(a) === 'code' ? 'CODE' : 'TEXT', text: sel, src: it ? `${shortLabel(it).split(' · ')[0]}${p?.page ? ` · p. ${p.page}` : ''}` : paneLabel(a), srcPane: a, srcItem: it?.id, page: p?.page, pinned: true })
        S().toast('Copied and pinned', 'ok')
      }
    },
    { id: 'clips.history', title: 'Clipboard history (1–9 pastes)', group: 'Capture', keys: ['Ctrl+Shift+V'], leader: 's v', spec: 'SH', run: () => S().open('clips') },
    {
      // D32 · what you deleted, kept 30 days: the kind of the pane you're in (notes: the Notes pane's own list)
      id: 'trash.open', title: 'Recently deleted (tickets, events, papers, notes)', group: 'Research', leader: 'o d', spec: 'D32',
      run: () => {
        const t = typeOf(activePane() ?? 'board')
        openTrash(t === 'notes' ? 'note' : t === 'calendar' ? 'event' : t === 'library' || t === 'reader' ? 'item' : 'ticket')
      }
    },
    {
      id: 'send.ipad', title: 'Send to iPad', group: 'Capture', keys: ['Ctrl+I'], spec: 'D1',
      run: () => {
        const it = cur()
        if (!it) return S().toast('Open a paper first', 'info')
        void api('item:update', it.id, { tags: [...new Set([...it.tags, 'ipad'])] })
        S().toast(`Sent to iPad · ${shortLabel(it)} (appears in its reading list)`, 'ok')
      }
    },
    {
      id: 'library.sample', title: 'Add three sample papers (GraphCast → WeatherBench 2 → Aardvark)', group: 'Capture', spec: 'P2',
      run: async () => {
        S().toast('Fetching three papers from arXiv…', 'info')
        try {
          const a = await saveCapture('arXiv:2212.12794', { openedFrom: undefined, how: 'start' })
          const b = await saveCapture('arXiv:2308.15560', { openedFrom: a.id, how: 'cited' })
          await saveCapture('arXiv:2404.00411', { openedFrom: b.id, how: 'search' })
          S().toast('Added GraphCast, WeatherBench 2 and Aardvark Weather (PDFs in papers\\)', 'ok')
        } catch (e) {
          S().toast(`Couldn't fetch: ${(e as Error).message}`, 'warn')
        }
      }
    }
  )

  // ---------------------------------------------------------------- board (P11)
  const selTicket = (): ReturnType<typeof TK.ticketByKey> => TK.ticketByKey(S().panes.board.sel)
  const onSel = (f: (t: NonNullable<ReturnType<typeof TK.ticketByKey>>) => unknown) => () => {
    const t = selTicket()
    if (t) void f(t)
  }
  cmds.push(
    { id: 'board.new', title: 'New ticket (selected text goes in as a quote)', group: 'Capture', keys: ['Ctrl+Alt+N'], leader: 'b n', spec: 'O9', run: () => void TK.newTicket() },
    // Ctrl+Alt+N pressed in another app (src/main/index.ts): what you copied there is quoted
    { id: 'board.newFromApp', title: 'New ticket from another app', group: 'Capture', spec: 'O9', hidden: true, run: () => void TK.newTicket(true) },
    { id: 'board.open', title: 'Open the board', group: 'Research', leader: 'b b', spec: 'P11', run: () => S().openPane('board') },
    {
      id: 'board.working', title: 'Working on: open the starred ticket', group: 'Research', leader: 'b w', spec: 'T.7',
      run: () => {
        const t = TK.starred()[0]
        if (!t) return S().toast('No starred ticket · S on a card stars it', 'info')
        S().setPane('board', { sel: t.key, detail: t.key })
        S().openPane('board')
      }
    },
    {
      id: 'board.promoteStarred', title: 'Promote the starred ticket (→ next column)', group: 'Research', leader: 'b p', spec: 'T.7',
      run: () => {
        const list = TK.starred()
        if (list.length !== 1) return S().toast(list.length ? 'Several starred tickets · promote one from the top-right stack' : 'No starred ticket', 'info')
        void TK.promote(list[0])
      }
    },
    {
      id: 'board.copyPrefix', title: 'Copy commit prefix of the starred ticket', group: 'Research', leader: 'b c', spec: 'P11.5',
      run: () => {
        const t = S().layout.focus.active === 'board' ? selTicket() ?? TK.starred()[0] : TK.starred()[0]
        if (!t) return S().toast('Star a ticket first', 'info')
        TK.copyTicket(t, 'commit')
      }
    },
    { id: 'board.left', title: 'Board: select left', group: 'Pane keys', keys: ['Left'], scope: 'board', spec: 'P11', run: () => TK.moveSelection(-1, 0) },
    { id: 'board.right', title: 'Board: select right', group: 'Pane keys', keys: ['Right'], scope: 'board', spec: 'P11', run: () => TK.moveSelection(1, 0) },
    { id: 'board.up', title: 'Board: select up', group: 'Pane keys', keys: ['Up'], scope: 'board', spec: 'P11', run: () => TK.moveSelection(0, -1) },
    { id: 'board.down', title: 'Board: select down', group: 'Pane keys', keys: ['Down'], scope: 'board', spec: 'P11', run: () => TK.moveSelection(0, 1) },
    { id: 'board.moveUp', title: 'Board: move card up', group: 'Pane keys', keys: ['Shift+Up'], scope: 'board', spec: 'P11', run: () => void TK.reorderSelected(-1) },
    { id: 'board.moveDown', title: 'Board: move card down', group: 'Pane keys', keys: ['Shift+Down'], scope: 'board', spec: 'P11', run: () => void TK.reorderSelected(1) },
    { id: 'board.toNext', title: 'Board: move card to next column', group: 'Pane keys', keys: [']'], scope: 'board', spec: 'P11', run: onSel((t) => { const n = TK.nextStatus(t.status); if (n) return TK.moveTo(t, n) }) },
    { id: 'board.toPrev', title: 'Board: move card to previous column', group: 'Pane keys', keys: ['['], scope: 'board', spec: 'P11', run: onSel((t) => { const p = TK.prevStatus(t.status); if (p) return TK.moveTo(t, p) }) },
    { id: 'board.star', title: 'Board: star / unstar (working on it)', group: 'Pane keys', keys: ['S'], scope: 'board', spec: 'T.7', run: onSel(TK.toggleStar) },
    { id: 'board.detail', title: 'Board: open ticket', group: 'Pane keys', keys: ['Enter'], scope: 'board', spec: 'P11.3', run: onSel((t) => S().setPane('board', { detail: t.key })) },
    { id: 'board.copy', title: 'Board: copy commit prefix', group: 'Pane keys', keys: ['C'], scope: 'board', spec: 'P11.5', run: onSel((t) => TK.copyTicket(t, 'commit')) },
    { id: 'board.claude', title: 'Board: send ticket to Claude Code', group: 'Pane keys', keys: ['K'], scope: 'board', spec: 'P8', run: onSel(TK.sendToClaude) },
    { id: 'board.remind', title: 'Board: set a reminder', group: 'Pane keys', keys: ['R'], scope: 'board', spec: 'P11.6', run: onSel((t) => TK.focusWhen(t, 'remind')) },
    { id: 'board.deadline', title: 'Board: set a deadline', group: 'Pane keys', keys: ['D'], scope: 'board', spec: 'P11.6', run: onSel((t) => TK.focusWhen(t, 'deadline')) },
    { id: 'board.filter', title: 'Board: filter', group: 'Pane keys', keys: ['/'], scope: 'board', spec: 'P11.4', run: () => (document.querySelector('[data-spec-id="P11.4"] input') as HTMLInputElement | null)?.focus() }
  )

  // ---------------------------------------------------------------- calendar (P12)
  const cal = (): PaneStates['calendar'] => S().panes.calendar
  const calView = (view: PaneStates['calendar']['view']) => () => CAL.calSet({ view, offset: 0 })
  cmds.push(
    { id: 'calendar.new', title: 'New calendar event', group: 'Capture', keys: ['Ctrl+Alt+E'], leader: 'a n', spec: 'P12.4', run: () => CAL.newEvent() },
    { id: 'calendar.open', title: 'Open the calendar', group: 'Research', leader: 'a a', spec: 'P12', run: () => S().openPane('calendar') },
    {
      id: 'calendar.history', title: 'Calendar: show what got done (history)', group: 'Research', keys: ['H'], scope: 'calendar', leader: 'a h', spec: 'P12.5',
      run: () => {
        CAL.calSet({ history: !cal().history })
        if (S().layout.focus.active !== 'calendar') S().openPane('calendar')
      }
    },
    { id: 'calendar.add', title: 'Calendar: type an event (“lunch fri 1pm”)', group: 'Pane keys', keys: ['N'], scope: 'calendar', spec: 'P12.7', run: () => document.querySelector<HTMLInputElement>('.cal-quick, .cal-form .cal-title')?.focus() },
    { id: 'calendar.today', title: 'Calendar: back to today', group: 'Pane keys', keys: ['T'], scope: 'calendar', spec: 'P12.2', run: () => CAL.calSet({ offset: 0 }) },
    { id: 'calendar.prev', title: 'Calendar: earlier (seven days, or a month)', group: 'Pane keys', keys: ['['], scope: 'calendar', spec: 'P12.2', run: () => CAL.calSet({ offset: cal().offset - (cal().view === 'week' ? 7 : 1) }) },
    { id: 'calendar.next', title: 'Calendar: later (seven days, or a month)', group: 'Pane keys', keys: [']'], scope: 'calendar', spec: 'P12.2', run: () => CAL.calSet({ offset: cal().offset + (cal().view === 'week' ? 7 : 1) }) },
    { id: 'calendar.weeks', title: 'Calendar: week (the next seven days)', group: 'Pane keys', keys: ['W'], scope: 'calendar', spec: 'P12.2', run: calView('week') },
    { id: 'calendar.month', title: 'Calendar: month', group: 'Pane keys', keys: ['M'], scope: 'calendar', spec: 'P12.2', run: calView('month') },
    { id: 'calendar.agenda', title: 'Calendar: agenda (day by day)', group: 'Pane keys', keys: ['A'], scope: 'calendar', spec: 'P12.3', run: calView('agenda') }
  )

  // ---------------------------------------------------------------- research
  const step = (dir: -1 | 1) => () => void (stepHistory(dir) || S().toast(dir < 0 ? 'Nothing to go back to' : 'Nothing further on', 'info'))
  cmds.push(
    { id: 'palette', title: 'Search or run a command', group: 'Research', keys: ['Ctrl+K'], spec: 'O1', run: () => S().open('palette') },
    // P4.8: the Reader's paper switcher, from anywhere (opens the Reader if needed)
    { id: 'reader.switch', title: 'Switch paper', group: 'Research', keys: ['Ctrl+O'], leader: 'r s', spec: 'P4.8', run: () => { ensureOpen('reader'); setTimeout(() => window.dispatchEvent(new CustomEvent('millex:reader-switch')), 60) } },
    { id: 'nav.back', title: 'Back (to the paper and page you left)', group: 'Research', keys: ['Ctrl+Left', 'Ctrl+['], leader: 't b', spec: 'T.3', run: step(-1) },
    { id: 'nav.forward', title: 'Forward', group: 'Research', keys: ['Ctrl+Right', 'Ctrl+]'], leader: 't f', spec: 'T.3', run: step(1) },
    { id: 'journeys.open', title: 'Journeys: what you followed, by session', group: 'Research', leader: 't t', spec: 'P1.8', run: () => { ensureOpen('library'); S().setPane('library', { view: 'journeys' }) } },
    { id: 'map.around', title: 'Web: around this paper', group: 'Research', leader: 't m', spec: 'P1.7', run: () => { ensureOpen('library'); S().setPane('library', { view: 'web', lens: 'around', focus: null }) } },
    {
      id: 'map.add', title: 'Add to map', group: 'Research', keys: ['Ctrl+M'], spec: 'P1',
      run: () => {
        const it = cur()
        if (!it) return S().toast('Open an item first', 'info')
        void api('item:addToProject', it.id)
        S().toast(`${shortLabel(it)} is on the map`, 'ok')
      }
    },
    {
      id: 'cite.copy', title: 'Copy \\cite{key}', group: 'Research', keys: ['Ctrl+.'], spec: 'P9',
      run: () => {
        const k = cur()?.key
        if (!k) return S().toast('Open an item with a citation key first', 'info')
        void api('clipboard:write', `\\cite{${k}}`)
        S().toast(`Copied \\cite{${k}}`, 'ok')
      }
    },
    { id: 'note.new', title: 'New note', group: 'Research', keys: ['Ctrl+N'], spec: 'P5', run: async () => { const n = await api<string>('notes:create', 'Untitled note'); S().setPane('notes', { note: n, preview: false }); ensureOpen('notes') } },
    {
      id: 'note.onItem', title: 'Note on current item', group: 'Research', keys: ['Ctrl+Shift+N'], spec: 'P5',
      run: async () => {
        const it = cur()
        if (!it) return S().toast('Open an item first', 'info')
        const title = `Notes · ${shortLabel(it)}`
        const existing = useData.getState().data?.notes.find((n) => n.title === title)
        const name = existing?.name ?? (await api<string>('notes:create', title, `On @${it.key ?? it.id}: ${it.title}\n\n`))
        S().setPane('notes', { note: name, preview: false })
        S().openPane('notes', 'beside')
      }
    },
    { id: 'tab.new', title: 'New browser tab', group: 'Research', keys: ['Ctrl+T'], spec: 'TG', run: () => { ensureOpen('browser'); browserCmd('newTab') } },
    { id: 'browser.zoomIn', title: 'Browser: zoom in', group: 'Pane keys', keys: ['Ctrl+=', 'Ctrl+Shift+='], scope: 'browser', spec: 'P3.2', run: () => browserCmd('zoomIn') },
    { id: 'browser.zoomOut', title: 'Browser: zoom out', group: 'Pane keys', keys: ['Ctrl+-'], scope: 'browser', spec: 'P3.2', run: () => browserCmd('zoomOut') },
    { id: 'browser.zoomReset', title: 'Browser: actual size (100%)', group: 'Pane keys', keys: ['Ctrl+0'], scope: 'browser', spec: 'P3.2', run: () => browserCmd('zoomReset') },
    { id: 'group.next', title: 'Next tab group', group: 'Research', keys: ['Ctrl+Shift+G'], leader: 'g n', spec: 'TG', run: () => browserCmd('nextGroup') },
    { id: 'group.tree', title: 'Tab tree', group: 'Research', leader: 'g t', spec: 'TG.4', run: () => S().setPane('browser', { tree: !S().panes.browser.tree }) },
    { id: 'library.inbox', title: 'Inbox · from phone', group: 'Research', spec: 'PR.6', run: () => S().open({ id: 'inbox' }) }
  )

  // ---------------------------------------------------------------- claude
  cmds.push(
    { id: 'claude.handover', title: 'Hand over context', group: 'Claude', keys: ['Ctrl+Shift+H'], leader: 'k h', spec: 'P8.4', run: () => { ensureOpen('claude'); S().setPane('claude', { ctxOpen: true, tab: 'code' }) } },
    {
      id: 'claude.catch', title: 'Catch reply → clipboard history', group: 'Claude', keys: ['Ctrl+Shift+R'], leader: 'k r', spec: 'P8.4',
      run: async () => {
        const t = (await api<string>('clipboard:read')).trim()
        if (!t) return S().toast('Copy Claude’s reply first (the copy button under the reply), then Ctrl+Shift+R', 'info')
        S().addClip({ tag: 'CLAUDE', text: t.slice(0, 4000), src: S().panes.claude.tab === 'web' ? 'claude.ai' : 'Claude Code', srcPane: 'claude' })
        S().toast('Reply caught to the clipboard history', 'ok')
      }
    },
    {
      id: 'vscode.install', title: 'Install the VS Code extension', group: 'Claude', spec: 'P6.5',
      run: async () => {
        try {
          await api('vscode:install')
          S().toast('VS Code extension installed · in VS Code run “Developer: Reload Window” (or restart it)', 'ok')
        } catch (e) {
          S().toast(`Couldn't install: ${(e as Error).message}`, 'warn')
        }
      }
    },
    { id: 'claude.newSession', title: 'New Claude Code session', group: 'Claude', spec: 'P8.2', run: placeholder('New Claude Code session') },
    { id: 'claude.web.back', title: 'claude.ai: back', group: 'Claude', leader: 'k b', spec: 'P8.3', run: () => CW.webBack(claudeWeb()) },
    { id: 'claude.web.reload', title: 'claude.ai: reload', group: 'Claude', leader: 'k l', spec: 'P8.3', run: () => CW.webReload(claudeWeb()) },
    { id: 'claude.web.new', title: 'claude.ai: new chat', group: 'Claude', leader: 'k n', spec: 'P8.3', run: () => { ensureOpen('claude'); S().setPane('claude', { tab: 'web' }); CW.webNewChat(claudeWeb()) } },
    { id: 'claude.web.signOut', title: 'claude.ai: sign out (switch account)', group: 'Claude', leader: 'k o', spec: 'P8.3', run: () => { ensureOpen('claude'); void CW.webSignOut(claudeWeb()) } },
    { id: 'claude.web.signOutAll', title: 'claude.ai: sign out, and of the Microsoft / Google sign-in', group: 'Claude', leader: 'k s', spec: 'P8.3', run: () => { ensureOpen('claude'); void CW.webSignOut(claudeWeb(), true) } }
  )

  // ---------------------------------------------------------------- help + settings
  cmds.push(
    { id: 'cheatsheet', title: 'Keyboard cheat sheet', group: 'Help', keys: ['Ctrl+/'], leader: '?', spec: 'O5', run: () => S().open('cheatsheet') },
    { id: 'leader', title: 'Leader menu', group: 'Help', keys: ['Ctrl+Space'], spec: 'O6', hidden: true, run: () => S().open('leader') },
    { id: 'keymap', title: 'Edit keymap', group: 'Help', spec: 'O8', run: () => S().open('keymap') },
    { id: 'settings', title: 'Settings', group: 'Help', keys: ['Ctrl+,'], spec: 'T.6', run: () => S().open('settings') },
    { id: 'devices', title: 'Devices and sync', group: 'Help', spec: 'T.5', run: () => S().open('devices') },
    { id: 'project.switch', title: 'Switch project', group: 'Help', leader: 'o o', spec: 'PR.1', run: () => S().open('projects') },
    { id: 'project.new', title: 'New project…', group: 'Help', leader: 'o n', spec: 'PR.2', run: () => S().open('newProject') },
    { id: 'project.merge', title: 'Merge project into…', group: 'Help', leader: 'o m', spec: 'PR.5', run: () => S().open('merge') },
    { id: 'roots', title: 'Choose storage roots…', group: 'Help', spec: 'PR', run: () => S().open('firstRun') }
  )

  // ---------------------------------------------------------------- dev
  cmds.push(
    { id: 'dev.panel', title: 'Developer panel', group: 'Dev', keys: ['Ctrl+Shift+D'], leader: 'd d', spec: 'DV', run: () => S().setDev(!S().devOpen) },
    { id: 'dev.reportNow', title: 'Report this now', group: 'Dev', keys: ['Ctrl+Alt+R'], leader: 'd r', spec: 'DV.3', run: () => window.dispatchEvent(new CustomEvent('millex:report-now')) },
    { id: 'dev.specIds', title: 'Show spec IDs', group: 'Dev', leader: 'd i', spec: 'DV.4', run: () => useStore.setState((s) => ({ specIds: !s.specIds })) },
    { id: 'dev.pick', title: 'Pick element for a report', group: 'Dev', leader: 'd p', spec: 'DV.2', run: () => useStore.setState({ devOpen: true, picking: true }) },
    { id: 'dev.companions', title: 'Preview iPad + phone companions', group: 'Dev', leader: 'd c', spec: 'D1', run: () => SCENES.find((s) => s.id === 'A9')!.apply() },
    { id: 'dev.resetLayout', title: 'Reset layout to default', group: 'Dev', spec: 'ST.4', run: () => SCENES[0].apply() }
  )

  // ---------------------------------------------------------------- scenes (mock artboards)
  for (const sc of SCENES) {
    cmds.push({ id: `scene.${sc.id}`, title: `Scene ${sc.id} · ${sc.title}`, group: 'Scenes', spec: sc.id, run: () => { sc.apply(); useStore.setState({ scene: sc.id }) } })
  }

  // ---------------------------------------------------------------- notes formatting (P5.2; act on the open note editor)
  const fmt = (f: (v: NonNullable<ReturnType<typeof NL.activeNotesView>>) => boolean) => () => {
    const v = NL.activeNotesView()
    if (!v) return S().toast('Open a note in Edit mode first', 'info')
    f(v)
    v.focus()
  }
  cmds.push(
    { id: 'notes.bullet', title: 'Notes: bullet list', group: 'Pane keys', keys: ['Ctrl+Shift+8'], spec: 'P5.2', run: fmt(NL.toggleBullet) },
    { id: 'notes.numbered', title: 'Notes: numbered list', group: 'Pane keys', keys: ['Ctrl+Shift+7'], spec: 'P5.2', run: fmt(NL.toggleNumbered) },
    { id: 'notes.task', title: 'Notes: checklist', group: 'Pane keys', keys: ['Ctrl+Shift+9'], spec: 'P5.2', run: fmt(NL.toggleTask) },
    { id: 'notes.lettered', title: 'Notes: lettered list a) b) c)', group: 'Pane keys', keys: ['Ctrl+Shift+6'], spec: 'P5.2', run: fmt(NL.toggleLettered) },
    { id: 'notes.roman', title: 'Notes: roman list i) ii) iii)', group: 'Pane keys', keys: ['Ctrl+Shift+5'], spec: 'P5.2', run: fmt(NL.toggleRoman) },
    {
      id: 'notes.imgLatex', title: 'Notes: image → LaTeX…', group: 'Pane keys', keys: ['Ctrl+Alt+T'], leader: 'n i', spec: 'P5.7',
      run: () => {
        const v = NL.activeNotesView()
        if (!v) return S().toast('Open a note in Edit mode first', 'info')
        openImgLatex(v)
      }
    },
    {
      id: 'notes.imgLatexBackground', title: 'Image → LaTeX: keep writing while it reads (to the background)', group: 'Pane keys', keys: ['Ctrl+Alt+T'], spec: 'P5.7.1',
      when: () => S().overlay?.id === 'imgLatex',
      run: () => void (backgroundShown() || S().toast('Nothing to wait for: it goes to the background while it’s reading', 'info'))
    },
    { id: 'notes.macros', title: 'Notes: LaTeX macros…', group: 'Pane keys', leader: 'n m', spec: 'P5.6', run: () => S().open({ id: 'settings', props: { tab: 'Macros' } }) },
    { id: 'notes.inlineCode', title: 'Notes: inline code', group: 'Pane keys', keys: ['Ctrl+E'], spec: 'P5.2', run: fmt(NL.insertInlineCode) },
    { id: 'notes.codeBlock', title: 'Notes: code block', group: 'Pane keys', keys: ['Ctrl+Shift+K'], spec: 'P5.2', run: fmt(NL.insertCodeBlock) },
    { id: 'notes.inlineMath', title: 'Notes: inline maths $…$', group: 'Pane keys', keys: ['Ctrl+Shift+M'], spec: 'P5.2', run: fmt(NL.insertInlineMath) },
    { id: 'notes.list', title: 'Notes: show / hide the notes list', group: 'Pane keys', keys: ['Ctrl+Shift+L'], spec: 'P5.1', run: () => S().setPane('notes', { list: !S().panes.notes.list }) },
    { id: 'notes.mathBlock', title: 'Notes: maths block $$…$$', group: 'Pane keys', keys: ['Ctrl+Alt+M'], spec: 'P5.2', run: fmt(NL.insertMathBlock) },
    { id: 'notes.link', title: 'Notes: link… (add, name or edit a link)', group: 'Pane keys', keys: ['Ctrl+Alt+K'], leader: 'n l', spec: 'P5.9', run: fmt((v) => (openLinkEditor(v), true)) },
    {
      id: 'notes.ticketLinks', title: 'Notes: turn old ticket keys (MX-12) in this note into ticket cards and chips', group: 'Pane keys', spec: 'P5.12',
      run: fmt((v) => {
        const n = NL.upgradeTicketKeys(v)
        S().toast(n ? `${n} ticket key${n === 1 ? '' : 's'} made into tickets · Ctrl+Z undoes it` : 'No old ticket keys in this note', n ? 'ok' : undefined)
        return true
      })
    }
  )
  // Only while you're typing in a note (they share keys with app commands such as Ctrl+I = Send to iPad).
  const inNote = (): boolean => !!NL.activeNotesView()?.hasFocus
  cmds.push(
    { id: 'notes.bold', title: 'Notes: bold *…*', group: 'Pane keys', keys: ['Ctrl+B'], spec: 'P5.2', when: inNote, run: fmt(NL.toggleBold) },
    { id: 'notes.italic', title: 'Notes: italic _…_', group: 'Pane keys', keys: ['Ctrl+I'], spec: 'P5.2', when: inNote, run: fmt(NL.toggleItalic) },
    { id: 'notes.h1', title: 'Notes: heading 1 (#)', group: 'Pane keys', keys: ['Ctrl+Alt+1'], spec: 'P5.2', when: inNote, run: fmt((v) => NL.setHeading(v, 1)) },
    { id: 'notes.h2', title: 'Notes: heading 2 (##)', group: 'Pane keys', keys: ['Ctrl+Alt+2'], spec: 'P5.2', when: inNote, run: fmt((v) => NL.setHeading(v, 2)) },
    { id: 'notes.h3', title: 'Notes: heading 3 (###)', group: 'Pane keys', keys: ['Ctrl+Alt+3'], spec: 'P5.2', when: inNote, run: fmt((v) => NL.setHeading(v, 3)) },
    // P10.5: while editing a text box in a deck
    { id: 'deck.bold', title: 'Deck: bold', group: 'Pane keys', keys: ['Ctrl+B'], spec: 'P10.5', when: () => deckEditing, run: () => void document.execCommand('bold') },
    { id: 'deck.italic', title: 'Deck: italic', group: 'Pane keys', keys: ['Ctrl+I'], spec: 'P10.5', when: () => deckEditing, run: () => void document.execCommand('italic') },
    { id: 'deck.underline', title: 'Deck: underline', group: 'Pane keys', keys: ['Ctrl+U'], spec: 'P10.5', when: () => deckEditing, run: () => void document.execCommand('underline') },
    // P5.8: the picture the cursor is on
    { id: 'notes.imgWider', title: 'Notes: picture wider', group: 'Pane keys', keys: ['Ctrl+Alt+='], spec: 'P5.8', when: inNote, run: fmt((v) => NL.resizeImage(v, 10) || (S().toast('Put the cursor on a picture’s line', 'info'), false)) },
    { id: 'notes.imgNarrower', title: 'Notes: picture narrower', group: 'Pane keys', keys: ['Ctrl+Alt+-'], spec: 'P5.8', when: inNote, run: fmt((v) => NL.resizeImage(v, -10) || (S().toast('Put the cursor on a picture’s line', 'info'), false)) },
    { id: 'notes.imgBeside', title: 'Notes: picture beside the one above', group: 'Pane keys', keys: ['Ctrl+Alt+J'], spec: 'P5.8', when: inNote, run: fmt((v) => NL.imageBeside(v) || (S().toast('Put the cursor on a picture, below another picture', 'info'), false)) },
    { id: 'notes.imgApart', title: 'Notes: picture onto its own line', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+J'], spec: 'P5.8', when: inNote, run: fmt((v) => NL.imageApart(v) || (S().toast('Put the cursor on a picture in a row', 'info'), false)) },
    { id: 'notes.h0', title: 'Notes: plain text (no heading)', group: 'Pane keys', keys: ['Ctrl+Alt+0'], spec: 'P5.2', when: inNote, run: fmt((v) => NL.setHeading(v, 0)) },
    // P5.15: a table (\table and the toolbar do the same: pick its size)
    { id: 'notes.table', title: 'Notes: table… (pick its size)', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+T'], leader: 'n t', spec: 'P5.15.2', run: fmt((v) => NL.insertTable(v) || (S().toast('A table can’t go inside a table', 'info'), false)) },
    // P5.15.9: live tables (their rows from the tickets or a file)
    { id: 'notes.ticketTable', title: 'Notes: a live table of tickets', group: 'Pane keys', spec: 'P5.15.9', run: fmt((v) => NL.insertTicketTable(v)) },
    { id: 'notes.csvTable', title: 'Notes: a table from a CSV…', group: 'Pane keys', spec: 'P5.15.9', run: fmt((v) => NL.insertCsvTable(v)) }
  )
  // P5.15.3 / P5.15.5: while a table's cell (or a block of cells) is being edited; Ctrl+Alt+arrows snap panes elsewhere
  const inTable = (): boolean => !!NL.activeTable()
  const tb = (f: (t: NonNullable<ReturnType<typeof NL.activeTable>>) => void) => (): void => {
    const t = NL.activeTable()
    if (t) f(t)
  }
  cmds.push(
    { id: 'table.moveUp', title: 'Table: move the row up', group: 'Pane keys', keys: ['Ctrl+Alt+Up'], spec: 'P5.15.3', when: inTable, run: tb((t) => t.move(-1, 0)) },
    { id: 'table.moveDown', title: 'Table: move the row down', group: 'Pane keys', keys: ['Ctrl+Alt+Down'], spec: 'P5.15.3', when: inTable, run: tb((t) => t.move(1, 0)) },
    { id: 'table.moveLeft', title: 'Table: move the column left', group: 'Pane keys', keys: ['Ctrl+Alt+Left'], spec: 'P5.15.3', when: inTable, run: tb((t) => t.move(0, -1)) },
    { id: 'table.moveRight', title: 'Table: move the column right', group: 'Pane keys', keys: ['Ctrl+Alt+Right'], spec: 'P5.15.3', when: inTable, run: tb((t) => t.move(0, 1)) },
    { id: 'table.rowAbove', title: 'Table: insert a row above', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+Up'], spec: 'P5.15.5', when: inTable, run: tb((t) => t.insertRow(false)) },
    { id: 'table.rowBelow', title: 'Table: insert a row below', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+Down'], spec: 'P5.15.5', when: inTable, run: tb((t) => t.insertRow(true)) },
    { id: 'table.colLeft', title: 'Table: insert a column left', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+Left'], spec: 'P5.15.5', when: inTable, run: tb((t) => t.insertCol(false)) },
    { id: 'table.colRight', title: 'Table: insert a column right', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+Right'], spec: 'P5.15.5', when: inTable, run: tb((t) => t.insertCol(true)) },
    { id: 'table.deleteRow', title: 'Table: delete the row', group: 'Pane keys', keys: ['Ctrl+Alt+Backspace'], spec: 'P5.15.5', when: inTable, run: tb((t) => t.deleteRows()) },
    { id: 'table.deleteCol', title: 'Table: delete the column', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+Backspace'], spec: 'P5.15.5', when: inTable, run: tb((t) => t.deleteCols()) },
    { id: 'table.delete', title: 'Table: delete the table', group: 'Pane keys', spec: 'P5.15.5', when: inTable, run: tb((t) => t.deleteTable()) },
    { id: 'table.headerRow', title: 'Table: header row on / off', group: 'Pane keys', spec: 'P5.15.5', when: inTable, run: tb((t) => t.toggleHeaderRow()) },
    { id: 'table.headerCol', title: 'Table: header column on / off', group: 'Pane keys', spec: 'P5.15.5', when: inTable, run: tb((t) => t.toggleHeaderCol()) },
    { id: 'table.alignLeft', title: 'Table: align the column left', group: 'Pane keys', spec: 'P5.15.5', when: inTable, run: tb((t) => t.align('l')) },
    { id: 'table.alignCentre', title: 'Table: centre the column', group: 'Pane keys', spec: 'P5.15.5', when: inTable, run: tb((t) => t.align('c')) },
    { id: 'table.alignRight', title: 'Table: align the column right', group: 'Pane keys', spec: 'P5.15.5', when: inTable, run: tb((t) => t.align('r')) },
    // P5.15.6–7: the bar's items
    { id: 'table.style', title: 'Table: style (Grid, Paper, Plain)', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+S'], spec: 'P5.15.7', when: inTable, run: tb((t) => t.cycleStyle()) },
    { id: 'table.colour', title: 'Table: cell colour…', group: 'Pane keys', spec: 'P5.15.7', when: inTable, run: tb((t) => t.barMenu(null, 'colour')) },
    { id: 'table.best', title: 'Table: bold the best in the column…', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+B'], spec: 'P5.15.7', when: inTable, run: tb((t) => t.barMenu(null, 'best')) },
    { id: 'table.sig', title: 'Table: significant figures…', group: 'Pane keys', spec: 'P5.15.7', when: inTable, run: tb((t) => t.barMenu(null, 'sig')) },
    { id: 'table.total', title: 'Table: total / mean / min / max row…', group: 'Pane keys', spec: 'P5.15.7', when: inTable, run: tb((t) => t.barMenu(null, 'total')) },
    { id: 'table.fit', title: 'Table: fit the columns to their content', group: 'Pane keys', spec: 'P5.15.7', when: inTable, run: tb((t) => t.fitColumns()) },
    { id: 'table.copyLatex', title: 'Table: copy as LaTeX', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+L'], spec: 'P5.15.6', when: inTable, run: tb((t) => t.copyLatex()) },
    { id: 'table.caption', title: 'Table: caption and label', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+C'], spec: 'P5.15.8', when: inTable, run: tb((t) => t.focusCaption()) },
    { id: 'table.copyRef', title: 'Table: copy a link to it (Table 2)', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+K'], spec: 'P5.15.8', when: inTable, run: tb((t) => t.copyRef()) },
    { id: 'table.toWrite', title: 'Table: put it into the paper (Write)', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+W'], spec: 'P5.15.8', when: inTable, run: tb((t) => t.toWrite()) },
    { id: 'table.sort', title: 'Table: sort by the column (A → Z, Z → A)', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+O'], spec: 'P5.15.9', when: inTable, run: tb((t) => t.cycleSort()) },
    { id: 'table.merge', title: 'Table: merge the cells selected / split the cell', group: 'Pane keys', keys: ['Ctrl+Alt+Shift+M'], spec: 'P5.15.9', when: inTable, run: tb((t) => t.mergeOrSplit()) },
    { id: 'table.statusCol', title: 'Table: status column on / off', group: 'Pane keys', spec: 'P5.15.9', when: inTable, run: tb((t) => t.toggleStatusCol()) },
    { id: 'table.freeze', title: 'Table: freeze a live table (an ordinary table)', group: 'Pane keys', spec: 'P5.15.9', when: inTable, run: tb((t) => t.freeze()) }
  )

  // P10.6.7: the Stage editor (while focus is in it; the canvas is an iframe that forwards its keys here)
  const st = (a: StageAction) => () => stageCtl.active?.(a)
  const stageCmd = (id: StageAction, title: string, keys: string[], spec = 'P10.6'): Command => ({ id: `stage.${id}`, title: `Stage: ${title}`, group: 'Pane keys', keys, spec, when: stageKeysOk, run: st(id) })
  cmds.push(
    stageCmd('next', 'next beat', ['Alt+Right', 'PageDown'], 'P10.6.5'),
    stageCmd('prev', 'previous beat', ['Alt+Left', 'PageUp'], 'P10.6.5'),
    stageCmd('addBuild', 'add a build beat after this one (2 → 2.5)', ['Ctrl+Enter'], 'P10.6.5'),
    stageCmd('addScene', 'add a scene beat with the current view (2 → 3)', ['Ctrl+Shift+Enter'], 'P10.6.5'),
    stageCmd('camera', 'set this beat’s camera to the view (or the selection)', ['C'], 'P10.6.3'),
    stageCmd('record', 'record changes into this beat (auto-key)', ['R'], 'P10.6.4'),
    stageCmd('script', 'canvas / script view', ['Alt+S'], 'P10.6.6'),
    stageCmd('read', 'open Read mode', ['Alt+R'], 'P10.6.9'),
    stageCmd('present', 'present from the start', ['F5'], 'P10.6.8'),
    stageCmd('presentHere', 'present from this beat', ['Shift+F5'], 'P10.6.8'),
    stageCmd('undo', 'undo', ['Ctrl+Z']),
    stageCmd('redo', 'redo', ['Ctrl+Y', 'Ctrl+Shift+Z']),
    stageCmd('ask', 'ask Claude about this beat / selection', ['Alt+A'], 'P10.6.11'),
    stageCmd('director', 'Director: recipes for Claude', ['Alt+D'], 'P10.6.11'),
    stageCmd('frame', 'new frame', ['F'], 'P10.6.3'),
    stageCmd('text', 'new text', ['T'], 'P10.6.3'),
    stageCmd('insert', 'insert a block…', ['Ctrl+I'], 'P10.6.3'),
    stageCmd('interact', 'interact with live elements (on/off)', ['I'], 'P10.6.3'),
    stageCmd('ghosts', 'show hidden elements as ghosts (on/off)', ['G'], 'P10.6.3'),
    stageCmd('path', 'show the camera path (on/off)', ['P'], 'P10.6.3'),
    stageCmd('fit', 'zoom to fit everything', ['Shift+1'], 'P10.6.3'),
    stageCmd('delBeat', 'delete this beat', ['Ctrl+Backspace'], 'P10.6.5'),
    stageCmd('versions', 'versions…', ['Ctrl+Alt+H'], 'P10.6.10')
  )

  // P10.8: gather things for a deck from anywhere
  cmds.push(
    {
      id: 'deck.fromLast', title: 'New deck from the last one (next week: dates moved on, tray empty)', group: 'Research', leader: 'o w', spec: 'P10.5.11',
      run: () => void newDeckFromLast()
    },
    { id: 'deck.addTo', title: 'Add to deck… (the selected text, table, picture, passage or ticket)', group: 'Research', leader: 'o a', spec: 'P10.8', run: addHereToDeck },
    { id: 'reader.region', title: 'Add a region of a page to a deck (drag a box)', group: 'Research', leader: 'r d', spec: 'P10.8', run: () => { ensureOpen('reader'); setTimeout(() => window.dispatchEvent(new CustomEvent(REGION_EVENT)), 60) } }
  )

  // P10.5: the deck editor (while focus is in it and no text is being edited). Figma's keys where it has them.
  const dk = (a: DeckAction) => () => deckCtl.active?.(a)
  const deckCmd = (id: DeckAction, title: string, keys: string[], spec = 'P10.5'): Command => ({ id: `deck.${id}`, title: `Deck: ${title}`, group: 'Pane keys', keys, spec, when: deckKeysOk, run: dk(id) })
  cmds.push(
    { ...deckCmd('undo', 'undo', ['Ctrl+Z']), when: () => deckKeysOk() || deckHistOk() },
    { ...deckCmd('redo', 'redo', ['Ctrl+Y', 'Ctrl+Shift+Z']), when: () => deckKeysOk() || deckHistOk() },
    deckCmd('selectAll', 'select everything on the slide', ['Ctrl+A'], 'P10.5.1'),
    deckCmd('nextObj', 'select the next object', ['Tab'], 'P10.5.1'),
    deckCmd('prevObj', 'select the previous object', ['Shift+Tab'], 'P10.5.1'),
    deckCmd('delete', 'delete (objects, or the slide in the strip)', ['Delete', 'Backspace'], 'P10.5.1'),
    deckCmd('duplicate', 'duplicate (objects, or the slide in the strip)', ['Ctrl+D'], 'P10.5.4'),
    deckCmd('copy', 'copy (objects, or the slide in the strip)', ['Ctrl+C'], 'P10.5.4'),
    deckCmd('cut', 'cut', ['Ctrl+X'], 'P10.5.4'),
    deckCmd('paste', 'paste (objects, slides, images, text)', ['Ctrl+V'], 'P10.5.4'),
    deckCmd('copyStyle', 'copy formatting', ['Ctrl+Alt+C'], 'P10.5.4'),
    deckCmd('pasteStyle', 'paste formatting', ['Ctrl+Alt+V'], 'P10.5.4'),
    deckCmd('group', 'group', ['Ctrl+G'], 'P10.5.1'),
    deckCmd('ungroup', 'ungroup', ['Ctrl+Shift+G'], 'P10.5.1'),
    deckCmd('lock', 'lock / unlock', ['Ctrl+Shift+L'], 'P10.5.1'),
    deckCmd('alignLeft', 'align left', ['Alt+A'], 'P10.5.2'),
    deckCmd('alignCentre', 'align centres (horizontally)', ['Alt+H'], 'P10.5.2'),
    deckCmd('alignRight', 'align right', ['Alt+D'], 'P10.5.2'),
    deckCmd('alignTop', 'align top', ['Alt+W'], 'P10.5.2'),
    deckCmd('alignMiddle', 'align middles (vertically)', ['Alt+V'], 'P10.5.2'),
    deckCmd('alignBottom', 'align bottom', ['Alt+S'], 'P10.5.2'),
    deckCmd('distH', 'distribute horizontally', ['Alt+Shift+H'], 'P10.5.2'),
    deckCmd('distV', 'distribute vertically', ['Alt+Shift+V'], 'P10.5.2'),
    deckCmd('front', 'bring to front', ['Ctrl+Shift+]'], 'P10.5.2'),
    deckCmd('forward', 'bring forward', ['Ctrl+]'], 'P10.5.2'),
    deckCmd('backward', 'send backward', ['Ctrl+['], 'P10.5.2'),
    deckCmd('back', 'send to back', ['Ctrl+Shift+['], 'P10.5.2'),
    deckCmd('left', 'nudge left (no selection: previous slide)', ['Left'], 'P10.5.1'),
    deckCmd('right', 'nudge right (no selection: next slide)', ['Right'], 'P10.5.1'),
    deckCmd('up', 'nudge up', ['Up'], 'P10.5.1'),
    deckCmd('down', 'nudge down', ['Down'], 'P10.5.1'),
    deckCmd('left10', 'nudge left 10 px', ['Shift+Left'], 'P10.5.1'),
    deckCmd('right10', 'nudge right 10 px', ['Shift+Right'], 'P10.5.1'),
    deckCmd('up10', 'nudge up 10 px', ['Shift+Up'], 'P10.5.1'),
    deckCmd('down10', 'nudge down 10 px', ['Shift+Down'], 'P10.5.1'),
    deckCmd('edit', 'edit the text / enter the group', ['Enter']),
    deckCmd('text', 'add a text box', ['T']),
    deckCmd('image', 'add an image…', ['Ctrl+Shift+I']),
    deckCmd('newSlide', 'new slide', ['Ctrl+M']),
    deckCmd('dupSlide', 'duplicate the slide', ['Ctrl+Shift+D']),
    deckCmd('nextSlide', 'next slide', ['PageDown']),
    deckCmd('prevSlide', 'previous slide', ['PageUp']),
    deckCmd('present', 'present from the start (keeps a copy of what was shown)', ['F5'], 'P10.9'),
    deckCmd('presentHere', 'present from this slide', ['Shift+F5'], 'P10.9'),
    deckCmd('practice', 'practice (the same windows; keeps nothing)', ['Ctrl+F5'], 'P10.9'),
    deckCmd('presentAudience', 'present the slides only (no presenter view)', ['Ctrl+Alt+F5'], 'P10.9'),
    deckCmd('build', 'appears on click (on / off for the selection)', ['Alt+Shift+N'], 'P10.5.12'),
    deckCmd('rename', 'rename the presentation', ['F2'], 'P10.7'),
    // P10.9.1 · during a detour from a talk (the main window showing a jump link's place to the audience)
    { id: 'present.back', title: 'Back to the presentation (from a detour)', group: 'Research', keys: ['Ctrl+Shift+F5', 'Backspace'], spec: 'P10.9.1', when: inDetour, run: backToTalk },
    deckCmd('tray', 'show / hide the tray (things gathered with Add to deck…)', ['Alt+T'], 'P10.8'),
    { ...deckCmd('versions', 'history: compare versions', ['Ctrl+Alt+H'], 'P10.5.14'), when: () => deckKeysOk() || deckHistOk() },
    { ...deckCmd('commit', 'history: commit (keep this version, with a message)', ['Ctrl+Shift+S'], 'P10.5.14'), when: () => deckKeysOk() || deckHistOk() },
    { ...deckCmd('histNext', 'history: next change', ['F7'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histPrev', 'history: previous change', ['Shift+F7'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histView', 'history: deck / slide view', ['V'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histAnimate', 'history: animate the changes', ['A'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histText', 'history: word diff in text on / off', ['T'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histOnly', 'history: only changed slides', ['C'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histAuto', 'history: show / hide the autosaves', ['S'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histRevert', 'history: revert (the object picked, else the slide)', ['R'], 'P10.5.14'), when: deckHistOk },
    { ...deckCmd('histRestore', 'history: restore the old version (A)', ['Ctrl+Alt+Shift+Z'], 'P10.5.14'), when: deckHistOk },
    // P10.5.6 · the text's format (Figma's keys where it has them)
    { ...deckCmd('bigger', 'bigger text', ['Ctrl+Shift+.'], 'P10.5.6'), when: deckTextKeysOk },
    { ...deckCmd('smaller', 'smaller text', ['Ctrl+Shift+,'], 'P10.5.6'), when: deckTextKeysOk },
    deckCmd('textLeft', 'text: align left', ['Ctrl+Alt+L'], 'P10.5.6'),
    deckCmd('textCentre', 'text: centre', ['Ctrl+Alt+T'], 'P10.5.6'),
    deckCmd('textRight', 'text: align right', ['Ctrl+Alt+Shift+R'], 'P10.5.6'),
    deckCmd('textJustify', 'text: justify', ['Ctrl+Alt+J'], 'P10.5.6'),
    deckCmd('anchor', 'text: top / middle / bottom of the box', ['Alt+Shift+A'], 'P10.5.6'),
    deckCmd('spacing', 'text: line spacing (1 · 1.15 · 1.3 · 1.5)', ['Alt+Shift+L'], 'P10.5.6'),
    deckCmd('fit', 'text: shrink to fit on / off', ['Alt+Shift+S'], 'P10.5.6'),
    deckCmd('font', 'text: next font (theme · serif · mono)', ['Alt+Shift+F'], 'P10.5.6'),
    deckCmd('colour', 'text: next colour (theme · muted · accent…)', ['Alt+Shift+C'], 'P10.5.6'),
    deckCmd('toMd', 'text: make an older box markdown (edited like a note)', ['Alt+Shift+M'], 'P10.5.5'),
    // P10.5.7–9 · shapes, lines and arrows (drag on the slide to draw; Enter: put one in the middle), images
    deckCmd('rect', 'draw a rectangle', ['R'], 'P10.5.7'),
    deckCmd('round', 'draw a rounded rectangle', ['Shift+R'], 'P10.5.7'),
    deckCmd('ellipse', 'draw an ellipse', ['O'], 'P10.5.7'),
    deckCmd('tri', 'draw a triangle', ['Shift+T'], 'P10.5.7'),
    deckCmd('callout', 'draw a callout', ['Shift+C'], 'P10.5.7'),
    deckCmd('line', 'draw a line (its ends stick to shapes)', ['L'], 'P10.5.8'),
    deckCmd('arrow', 'draw an arrow (its ends stick to shapes)', ['Shift+L'], 'P10.5.8'),
    deckCmd('table', 'add a table', ['Ctrl+Alt+Shift+T'], 'P10.5.5'),
    deckCmd('equation', 'add an equation', ['Ctrl+Shift+E'], 'P10.5.5'),
    deckCmd('fill', 'shape: next fill', ['Alt+Shift+B'], 'P10.5.7'),
    deckCmd('stroke', 'shape / line: next outline colour', ['Alt+Shift+O'], 'P10.5.7'),
    deckCmd('width', 'shape / line: next outline width', ['Alt+Shift+W'], 'P10.5.7'),
    deckCmd('dash', 'shape / line: solid · dashed · dotted', ['Alt+Shift+D'], 'P10.5.7'),
    deckCmd('heads', 'line: arrowheads (none · end · start · both)', ['Alt+Shift+E'], 'P10.5.8'),
    deckCmd('route', 'line: straight / elbow', ['Alt+Shift+R'], 'P10.5.8'),
    deckCmd('crop', 'image: crop (Enter or Esc when done)', ['Alt+Shift+X'], 'P10.5.9'),
    deckCmd('feedback', 'open the last talk’s feedback note', ['Ctrl+Alt+F'], 'P10.10'),
    deckCmd('sorter', 'slide sorter (all slides in a grid) on / off', ['Ctrl+Alt+G'], 'P10.5.11'),
    deckCmd('hideSlide', 'hide the slide (skipped when presenting) / show it', ['Ctrl+Alt+Shift+H'], 'P10.5.11'),
    deckCmd('section', 'start a section at this slide / rename it', ['Ctrl+Alt+Shift+N'], 'P10.5.11'),
    deckCmd('layout', 'slide layout…', ['Alt+Shift+P'], 'P10.5.11'),
    deckCmd('theme', 'theme: colours, fonts, footer, logo…', ['Alt+Shift+T'], 'P10.5.11'),
    deckCmd('notes', 'speaker notes (open and type there / close)', ['Alt+Shift+Z'], 'P10.5.11'),
    deckCmd('snap', 'insert a snapshot: tickets, this week, deadlines, a note section…', ['Alt+Shift+I'], 'P10.5.15'),
    deckCmd('snapRefresh', 'refresh the snapshot from its source', ['Ctrl+Alt+Shift+F'], 'P10.5.15'),
    deckCmd('refsSlide', 'references slide (the papers cited in the deck)', ['Ctrl+Alt+Shift+Y'], 'P10.5.16'),
    deckCmd('cardLook', 'card: as the slide · light · dark · see-through', ['Alt+Shift+Y'], 'P10.5.18'),
    deckCmd('cardMono', 'card: black & white on / off', ['Alt+Shift+Q'], 'P10.5.18'),
    deckCmd('zoomIn', 'zoom in (or Ctrl+wheel, a pinch)', ['Ctrl+=', 'Ctrl+Shift+='], 'P10.5.19'),
    deckCmd('zoomOut', 'zoom out', ['Ctrl+-'], 'P10.5.19'),
    deckCmd('zoomFit', 'zoom to fit the slide', ['Ctrl+0', 'Shift+1'], 'P10.5.19'),
    deckCmd('zoomSel', 'zoom to the selection', ['Shift+2'], 'P10.5.19'),
    deckCmd('corners', 'image: next corner rounding', ['Alt+Shift+U'], 'P10.5.9'),
    deckCmd('border', 'image: next border', ['Alt+Shift+J'], 'P10.5.9'),
    deckCmd('shadow', 'image: shadow on / off', ['Alt+Shift+K'], 'P10.5.9'),
    deckCmd('replace', 'image: replace… (keeps its place and size)', ['Ctrl+Alt+Shift+I'], 'P10.5.9'),
    deckCmd('source', 'go to where it came from (the paper page, note, ticket, file)', ['Alt+Shift+G'], 'P10.5.17')
  )

  // ---------------------------------------------------------------- pane keys (when not typing)
  // P2 Library, with the map (P1) as its Map view: zoom keys apply there
  const lib = (patch: Partial<PaneStates['library']>) => () => S().setPane('library', patch)
  cmds.push(
    { id: 'map.lensAround', title: 'Library web: Around this paper', group: 'Pane keys', keys: ['A'], scope: 'library', spec: 'P1.7', run: lib({ view: 'web', lens: 'around' }) },
    { id: 'map.lensAll', title: 'Library web: Everything (the whole graph)', group: 'Pane keys', keys: ['E'], scope: 'library', spec: 'P1.2', run: lib({ view: 'web', lens: 'everything' }) },
    { id: 'map.web', title: 'Library: Web view', group: 'Pane keys', keys: ['W', 'M'], leader: 'p w', scope: 'library', spec: 'P1.1', run: () => { ensureOpen('library'); lib({ view: 'web' })() } },
    { id: 'map.journeys', title: 'Library: Journeys view', group: 'Pane keys', keys: ['J'], scope: 'library', spec: 'P1.8', run: lib({ view: 'journeys' }) },
    { id: 'map.list', title: 'Library: List view', group: 'Pane keys', keys: ['L'], scope: 'library', spec: 'P1.1', run: lib({ view: 'list' }) },
    { id: 'reader.highlight', title: 'Reader: highlight selection', group: 'Pane keys', keys: ['H'], scope: 'reader', spec: 'P4.1', run: () => void window.dispatchEvent(new CustomEvent('millex:reader-highlight')) },
    { id: 'reader.note', title: 'Reader: notes', group: 'Pane keys', keys: ['N'], scope: 'reader', spec: 'P4.6', run: () => S().setPane('reader', { tab: 'notes', side: true }) },
    { id: 'reader.refs', title: 'Reader: references', group: 'Pane keys', keys: ['R'], scope: 'reader', spec: 'P4.5', run: () => S().setPane('reader', { tab: 'refs', side: true }) },
    { id: 'reader.side', title: 'Reader: show / hide references and notes', group: 'Pane keys', keys: ['P'], scope: 'reader', spec: 'P4.5', run: () => S().setPane('reader', { side: !S().panes.reader.side }) },
    {
      id: 'reader.status', title: 'Reader: cycle status', group: 'Pane keys', keys: ['S'], scope: 'reader', spec: 'P4.4',
      run: () => { const it = cur(); if (!it) return; const o = ['unread', 'reading', 'read', 'key'] as const; void api('item:update', it.id, { status: o[(o.indexOf(it.status) + 1) % 4] }) }
    },
    { id: 'reader.find', title: 'Reader: find in the PDF', group: 'Pane keys', keys: ['Ctrl+F'], scope: 'reader', spec: 'P4.1', run: () => void window.dispatchEvent(new CustomEvent('millex:reader-find')) },
    { id: 'reader.spring', title: 'Reader: set a spring / spring back', group: 'Pane keys', keys: ['B'], scope: 'reader', spec: 'P4.7', run: () => void window.dispatchEvent(new CustomEvent('millex:reader-spring')) },
    { id: 'reader.springClear', title: 'Reader: remove the spring', group: 'Pane keys', keys: ['Shift+B'], scope: 'reader', spec: 'P4.7', run: () => void window.dispatchEvent(new CustomEvent('millex:reader-spring', { detail: { clear: true } })) },
    { id: 'reader.toIpad', title: 'Reader: show this place on the iPad', group: 'Pane keys', keys: ['I'], scope: 'reader', spec: 'D1.7', run: () => void window.dispatchEvent(new CustomEvent('millex:reader-toipad')) },
    { id: 'reader.trackIpad', title: 'Reader: the iPad follows this Reader live (again: stop)', group: 'Pane keys', keys: ['Shift+I'], scope: 'reader', spec: 'D1.8', run: () => void window.dispatchEvent(new CustomEvent('millex:reader-toipad', { detail: { live: true } })) },
    { id: 'reader.next', title: 'Reader: next page', group: 'Pane keys', keys: ['J'], scope: 'reader', spec: 'P4.2', run: () => activeReaderScroll()?.scrollBy({ top: 500, behavior: 'smooth' }) },
    { id: 'reader.prev', title: 'Reader: previous page', group: 'Pane keys', keys: ['K'], scope: 'reader', spec: 'P4.2', run: () => activeReaderScroll()?.scrollBy({ top: -500, behavior: 'smooth' }) }
  )

  register(cmds)
}
