// Companion state (mock). Phase 9: IndexedDB queue + service worker + sync with the laptop (DS.1, DS.2).
import { create } from 'zustand'
import { SHELF, SRC, type Clip } from '@/mock/world'

export interface Capture {
  id: string
  text: string
  attach: 'Inbox' | 'Current trail' | 'Pick item'
  status: 'queued' | 'on laptop'
  time: string
}

export interface Stroke {
  id: number
  tool: 'pen' | 'highlighter'
  colour: string
  points: [number, number][]
  page: string
}

interface CmpState {
  online: boolean
  captures: Capture[]
  shelf: Clip[]
  follow: boolean
  doc: string
  strokes: Stroke[]
  savedAt: number
  toast: string | null
  setOnline(v: boolean): void
  capture(text: string, attach: Capture['attach']): void
  say(t: string): void
  addStroke(s: Omit<Stroke, 'id'>): void
  erase(id: number): void
  undo(): void
  set(p: Partial<CmpState>): void
}

const now = (): string => new Date().toTimeString().slice(0, 5)

export const useCmp = create<CmpState>((set, get) => ({
  online: false,
  captures: [
    { id: 'p1', text: 'Claude summary · ML weather, sparse obs', attach: 'Current trail', status: 'queued', time: '08:12' },
    { id: 'p2', text: 'LinkedIn post · weather ML', attach: 'Inbox', status: 'on laptop', time: 'yesterday' }
  ],
  shelf: SHELF.filter((c) => !c.fromPhone).slice(0, 4),
  follow: true,
  doc: 'aardvark',
  strokes: [],
  savedAt: 0,
  toast: null,
  setOnline: (v) => {
    set({ online: v })
    if (v) {
      set((s) => ({ captures: s.captures.map((c) => ({ ...c, status: 'on laptop' })) }))
      get().say('Synced · queue sent to the laptop')
    }
  },
  capture: (text, attach) => {
    const c: Capture = { id: String(Date.now()), text: text.slice(0, 80), attach, status: get().online ? 'on laptop' : 'queued', time: now() }
    set((s) => ({ captures: [c, ...s.captures] }))
  },
  say: (t) => {
    set({ toast: t })
    setTimeout(() => get().toast === t && set({ toast: null }), 1800)
  },
  addStroke: (s) => set((st) => ({ strokes: [...st.strokes, { ...s, id: Date.now() + Math.random() }], savedAt: Date.now() })),
  erase: (id) => set((st) => ({ strokes: st.strokes.filter((s) => s.id !== id), savedAt: Date.now() })),
  undo: () => set((st) => ({ strokes: st.strokes.slice(0, -1), savedAt: Date.now() })),
  set: (p) => set(p)
}))

export const SENT = ['graphcast', 'wb2', 'lu'].map((k) => SRC[k])
