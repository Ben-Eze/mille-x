// Scenes: one per mockup artboard (A1–A15), so the whole breadth of the UI is one palette search away
// (Ctrl+K → "scene"). They also drive `npm run shots`, which screenshots each one for review.
import { calSet, newEvent } from '@/panes/calendar/Calendar'
import { DEFAULT_LAYOUT, DEFAULT_PANES, useStore, type State } from '@/state/store'
import type { Layout } from '@/state/layout'
import type { PaneId, PaneType } from '@/panes/registry'
import { useTabs } from '@/state/browser'
import { useData } from '@/state/data'
import { claim, undock } from '@/state/windows'

export interface Scene {
  id: string
  title: string
  apply: () => void
}

const focus = (slots: PaneId[], preset: Layout['focus']['preset'] = slots.length === 2 ? 'halves' : 'single', ratios?: number[]): Layout['focus'] => ({
  preset, slots, ratios: ratios ?? slots.map(() => 1), rowRatio: 1, cutout: null, active: slots[0]
})

function columnsWithout(f: Layout['focus']): Pick<Layout, 'left' | 'right' | 'pinned'> {
  const used = [...f.slots, f.cutout?.pane]
  const left = (['reader', 'library', 'bib'] as PaneType[]).filter((p) => !used.includes(p))
  const right = (['browser', 'claude', 'notes', 'code', 'outputs', 'write', 'board'] as PaneType[]).filter((p) => !used.includes(p) && !left.includes(p))
  return { left, right, pinned: [] }
}

function base(f: Layout['focus'], extra: Partial<State> = {}): void {
  const s = useStore.getState()
  if (s.focusMode) s.toggleFocusMode()
  s.setLayout({ focus: f, ...columnsWithout(f) })
  useStore.setState({
    panes: structuredClone(DEFAULT_PANES) as State['panes'],
    lastOf: {},
    overlay: null,
    dragging: null,
    focusMode: false,
    devOpen: false,
    shelfOpen: false,
    hoverClip: null,
    specIds: false,
    picking: false,
    presenting: null,
    toasts: [],
    hint: null,
    ...extra
  })
}

const pane = useStore.getState

export const SCENES: Scene[] = [
  { id: 'A1', title: 'Shell: Map in focus + Note cutout, stacked side columns', apply: () => base(DEFAULT_LAYOUT.focus) },
  {
    id: 'A2', title: 'Reader in focus + provenance hover on a shelf clip',
    apply: () => {
      base(focus(['reader']))
      pane().setPane('reader', { doc: 'aardvark', hlOutline: true })
    }
  },
  {
    id: 'A2h', title: 'Reader: highlights strip with groups (P4.2/P4.3)',
    apply: () => {
      base(focus(['reader']))
      pane().setPane('reader', { doc: 'aardvark', strip: 'highlights', tab: 'notes', side: true })
    }
  },
  {
    id: 'A10c', title: 'Copies: two Readers and two Notes in a 2×2 (ST.5)',
    apply: () => {
      base(focus(['reader', 'reader#2', 'notes', 'notes#2'], 'grid'))
      const d = useData.getState().data
      const papers = (d?.items ?? []).filter((i) => i.file)
      const notes = d?.notes ?? []
      useStore.getState().setCopy('reader', { doc: papers[0]?.id ?? '' })
      useStore.getState().setCopy('reader#2', { doc: papers[1]?.id ?? papers[0]?.id ?? '' })
      useStore.getState().setCopy('notes', { note: notes[0]?.name ?? '', preview: true })
      useStore.getState().setCopy('notes#2', { note: notes[1]?.name ?? '', preview: true })
    }
  },
  { id: 'A10b', title: 'Copies: two Browsers side by side, the new one on the start page (ST.5)', apply: () => base(focus(['browser', 'browser#2'])) },
  { id: 'W1', title: 'Windows: Notes undocked to its own window (ST.6)', apply: () => { base(focus(['reader', 'notes'])); setTimeout(() => void undock('notes'), 300) } },
  { id: 'W2', title: 'Windows: Browser undocked, its page moves to the new window (ST.6)', apply: () => { base(focus(['reader', 'browser'])); setTimeout(() => void undock('browser'), 300) } },
  { id: 'W1b', title: 'Windows: Notes brought back into the main window (ST.6)', apply: () => { useStore.setState({ overlay: null }); claim('notes', 'beside') } },
  { id: 'A10d', title: 'Layout: drag-and-drop picker while dragging the Browser (ST.4)', apply: () => { base(focus(['reader', 'claude'])); useStore.setState({ dragging: { kind: 'pane', pane: 'browser' } }) } },
  {
    id: 'A3', title: 'Browser with tab groups + quick capture',
    apply: () => base(focus(['browser']), { overlay: { id: 'capture', props: { value: 'https://arxiv.org/abs/2308.15560' } } })
  },
  {
    id: 'A4', title: 'Library + Bibliography (split focus)',
    apply: () => {
      base(focus(['library', 'bib'], 'halves', [2, 1]))
      pane().setPane('library', { sel: 'aa' })
    }
  },
  {
    id: 'A4b', title: 'Library: duplicates (P2.5) · a link and its PDF saved as two items',
    apply: () => {
      base(focus(['library']))
      pane().setPane('library', { view: 'list', filter: 'Duplicates' })
    }
  },
  {
    id: 'A5', title: 'Library: Map view (P1, Themes zoom); List and Tree are its other views',
    apply: () => {
      base(focus(['library']))
      pane().setPane('library', { view: 'web', zoom: 'Themes' })
    }
  },
  { id: 'A6', title: 'Code + Claude Code (split focus)', apply: () => base(focus(['code', 'claude'])) },
  { id: 'A7', title: 'Write (Overleaf) + Outputs', apply: () => base(focus(['write', 'outputs'], 'halves', [2, 1])) },
  {
    id: 'A8', title: 'Notes in focus + command palette + open shelf',
    apply: () => base(focus(['notes']), { shelfOpen: true, overlay: { id: 'palette', props: { q: 'aard' } } })
  },
  {
    id: 'A9', title: 'iPad and phone companions (opens a preview window)',
    apply: () => {
      if (window.millex) window.millex.openCompanionPreview()
      else window.open('companion.html?frame=both', '_blank')
    }
  },
  {
    id: 'A10', title: 'Layouts: preset picker, fill the rest, saved layouts',
    apply: () => {
      base({ preset: 'halves', slots: ['reader', null], ratios: [1, 1], rowRatio: 1, cutout: null, active: 'reader' })
      useStore.setState({ overlay: { id: 'layoutPicker' } })
    }
  },
  {
    id: 'A11', title: 'Focus mode (F11) with a Reader + Notes split',
    apply: () => {
      base(focus(['reader', 'notes']), { lastLayoutName: 'Reading' })
      pane().toggleFocusMode()
    }
  },
  { id: 'A12', title: 'Keyboard: cheat sheet (generated from the command registry)', apply: () => base(DEFAULT_LAYOUT.focus, { overlay: { id: 'cheatsheet' } }) },
  { id: 'A12b', title: 'Keyboard: leader menu', apply: () => base(focus(['reader']), { overlay: { id: 'leader' } }) },
  { id: 'A13', title: 'Sync, devices and offline (T.5 panel)', apply: () => base(focus(['reader']), { overlay: { id: 'devices' } }) },
  {
    id: 'A14', title: 'Developer panel: logs + report to Claude',
    apply: () => {
      base(focus(['reader']), { devOpen: true })
      pane().setPane('reader', { doc: 'aardvark', tab: 'refs' })
    }
  },
  { id: 'A15', title: 'Projects: switcher', apply: () => base(DEFAULT_LAYOUT.focus, { overlay: { id: 'projects' } }) },
  { id: 'A15b', title: 'Projects: new project', apply: () => base(DEFAULT_LAYOUT.focus, { overlay: { id: 'newProject' } }) },
  { id: 'A16', title: 'Present: web slides from a thread (P10.3)', apply: () => base(focus(['outputs']), { presenting: 0 }) },
  {
    id: 'S1', title: 'Stage: a talk open in the editor (P10.6)',
    apply: () => {
      base(focus(['outputs']))
      const pick = (want: string): void => {
        const outs = useData.getState().data?.outputs ?? []
        const hit = outs.find((o) => o.name.startsWith(want)) ?? outs.find((o) => o.kind === 'Deck')
        if (hit) useStore.getState().setPane('outputs', { sel: hit.name, deck: hit.name })
      }
      const want = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('talk')) || 'stage-test'
      if ((useData.getState().data?.outputs ?? []).some((o) => o.name.startsWith(want))) pick(want)
      else void window.millex?.invoke('stage:new', 'Stage test').then(() => setTimeout(() => pick(want), 400))
    }
  },
  {
    id: 'S3', title: 'Stage: the tutorial, loaded from the Stage library (P10.6)',
    apply: () => {
      base(focus(['outputs']))
      void (async () => {
        const outs = useData.getState().data?.outputs ?? []
        let n = outs.find((o) => o.name.startsWith('tutorial-stage-v1'))?.name
        if (!n) n = ((await window.millex?.invoke('stage:libraryLoad', ['tutorial-stage-v1.deck'])) as string[] | undefined)?.[0]
        if (n) setTimeout(() => useStore.getState().setPane('outputs', { sel: n, deck: n }), 500)
      })()
    }
  },
  {
    id: 'S2', title: 'Stage: a classic slide deck made into a talk (P10.6)',
    apply: () => {
      base(focus(['outputs']))
      void (async () => {
        const outs = useData.getState().data?.outputs ?? []
        let talk: string | undefined
        for (const o of outs.filter((x) => x.name.endsWith('-talk.deck'))) if ((await window.millex?.invoke('stage:kind', o.name)) === 'stage') talk = o.name
        if (!talk) {
          for (const o of outs.filter((x) => x.kind === 'Deck')) {
            if ((await window.millex?.invoke('stage:kind', o.name)) === 'slides') {
              talk = (await window.millex?.invoke('stage:fromSlides', o.name)) as string
              break
            }
          }
        }
        if (talk) setTimeout(() => useStore.getState().setPane('outputs', { sel: talk, deck: talk }), 500)
      })()
    }
  },
  { id: 'A17', title: 'Settings: storage roots, devices, Claude, keymap', apply: () => base(focus(['library']), { overlay: { id: 'settings' } }) },
  { id: 'A18', title: 'Browser: YouTube video mode', apply: () => { base(focus(['browser'])); pane().setPane('browser', { group: 0, tab: 2 }) } },
  { id: 'A19', title: 'Claude: claude.ai chat beside the Reader', apply: () => { base(focus(['reader', 'claude'])); pane().setPane('claude', { tab: 'web' }); pane().setPane('reader', { doc: 'aardvark' }) } },
  { id: 'B1', title: 'Browser: an arXiv paper page (live)', apply: () => { base(focus(['browser'])); useTabs.getState().open('https://arxiv.org/abs/2212.12794') } },
  { id: 'C1', title: 'Board: four columns with a ticket open (P11)', apply: () => { base(focus(['board'])); const t = useData.getState().data?.tickets.find((x) => x.star) ?? useData.getState().data?.tickets[0]; useStore.getState().setPane('board', { sel: t?.key ?? null, detail: t?.key ?? null }) } },
  { id: 'C3', title: 'Board: columns only (P11.1)', apply: () => { base(focus(['board'])); const t = useData.getState().data?.tickets.find((x) => x.status === 'todo'); useStore.getState().setPane('board', { sel: t?.key ?? null, detail: null }) } },
  // P12 · Calendar
  { id: 'K1', title: 'Calendar: this week and the next four (P12.2)', apply: () => { base(focus(['calendar'])); calSet({ view: 'weeks', offset: 0, history: false, form: null, sel: null }) } },
  { id: 'K2', title: 'Calendar: with the done history ribbon (P12.5)', apply: () => { base(focus(['calendar'])); calSet({ view: 'weeks', offset: 0, history: true, form: null, sel: null }) } },
  { id: 'K3', title: 'Calendar: new event, typed (P12.4)', apply: () => { base(focus(['calendar'])); calSet({ view: 'weeks', offset: 0, history: false, sel: null }); newEvent({ title: 'Lunch with Sam fri 1pm' }) } },
  { id: 'K4', title: 'Calendar: agenda (P12.3)', apply: () => { base(focus(['calendar'])); calSet({ view: 'agenda', offset: 0, history: true, form: null, sel: null }) } },
  { id: 'K5', title: 'Calendar: month (P12.2)', apply: () => { base(focus(['calendar'])); calSet({ view: 'month', offset: 0, history: false, form: null, sel: null }) } },
  { id: 'C2', title: 'Board beside the Reader, new ticket from a selection (O9)', apply: () => { base(focus(['reader', 'board'])); useStore.getState().open({ id: 'newTicket', props: { draft: { title: 'Implement this', body: '> Half the stations are enough to recover the full state.\n>\n> — Lam 2023 p.4\n', refs: [{ kind: 'item', label: 'Lam 2023 p.4', page: 4 }], from: 'Lam 2023 p.4' } } }) } },
  { id: 'B2', title: 'Browser: YouTube lecture with transcript (live)', apply: () => { base(focus(['browser'])); useTabs.getState().open('https://www.youtube.com/watch?v=PD1v5PCJs_o') } },
  { id: 'E1m', title: 'Notes: preview with $$ maths blocks (P5.2)', apply: () => { base(focus(['notes'])); pane().setPane('notes', { note: 'bayes-test.md', preview: true, trash: false }) } },
  { id: 'E1t', title: 'Notes: Recently deleted (P5.1)', apply: () => { base(focus(['notes'])); pane().setPane('notes', { trash: true, trashSel: null }) } },
  { id: 'E1', title: 'Notes: editing (CodeMirror)', apply: () => { base(focus(['notes'])); pane().setPane('notes', { preview: false }) } },
  {
    id: 'E2', title: 'Code: first file in the project code folder (CodeMirror)',
    apply: () => {
      base(focus(['code']))
      void window.millex?.invoke<{ folders: string[] }>('code:folders').then((r) => pane().setPane('code', { file: `${r.folders[0]}\\l96.py`, sel: [4, 6] }))
    }
  },
  { id: 'A20', title: 'First run: choose storage roots', apply: () => base(DEFAULT_LAYOUT.focus, { overlay: { id: 'firstRun' } }) }
]
