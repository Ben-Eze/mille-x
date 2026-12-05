// P8.4 · builds CONTEXT.md for Claude Code from what you're looking at: how you got here (the follows that led to the
// current item), the current item (PDF path, highlights, notes), recent copies, the open note and the last caught claude.ai reply.
import type { Annotations, Clip } from '@shared/types'
import { api, currentTrail, itemById, shortLabel, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { ticketAsText } from '@shared/tickets'

export interface ContextChoice {
  id: 'trail' | 'item' | 'clips' | 'note' | 'reply' | 'tickets'
  label: string
  on: boolean
  available: boolean
}

export function contextChoices(): ContextChoice[] {
  const d = useData.getState().data
  const cur = itemById(useData.getState().current)
  const trail = currentTrail(d?.trails ?? []).map((id) => itemById(id)).filter(Boolean)
  const clips = (d?.shelf ?? []).filter((c) => c.tag !== 'CLAUDE').slice(0, 5)
  const note = d?.notes.find((n) => n.name === useStore.getState().panes.notes.note)
  const reply = d?.shelf.find((c) => c.tag === 'CLAUDE')
  const star = (d?.tickets ?? []).filter((t) => t.star && t.status !== 'done')
  return [
    { id: 'tickets', label: star.length ? `Working on · ${star.map((t) => t.key).join(', ')}` : 'Working on (no starred ticket)', on: star.length > 0, available: star.length > 0 },
    { id: 'trail', label: trail.length > 1 ? `How you got here · ${trail.map((t) => shortLabel(t!).split(' · ')[0]).join(' › ')}` : 'How you got here (nothing followed yet)', on: trail.length > 1, available: trail.length > 1 },
    { id: 'item', label: cur ? `Current item · ${shortLabel(cur)}${cur.file ? ' (PDF path, highlights, notes)' : ''}` : 'Current item (nothing open)', on: !!cur, available: !!cur },
    { id: 'clips', label: `Recent copies · latest ${clips.length}`, on: clips.length > 0, available: clips.length > 0 },
    { id: 'note', label: note ? `Open note · ${note.title}` : 'Open note (none)', on: !!note, available: !!note },
    { id: 'reply', label: reply ? `Last Claude reply · “${reply.text.slice(0, 40)}…”` : 'Last Claude reply (none caught)', on: false, available: !!reply }
  ]
}

const clipLine = (c: Clip): string => `> ${c.text.replace(/\n/g, '\n> ')}\n>\n> — ${c.src}${c.url ? ` (${c.url})` : ''}`

export async function buildContext(on: Set<ContextChoice['id']>): Promise<string> {
  const d = useData.getState().data
  if (!d) return ''
  const out: string[] = [`# Context from mille-X`, '', `Project: ${d.project.name} · written ${new Date().toLocaleString()}`, '']
  if (on.has('tickets')) {
    const star = (d.tickets ?? []).filter((t) => t.star && t.status !== 'done')
    if (star.length) out.push("## What I'm working on (mille-X board)", '', ...star.map((t) => ticketAsText(t) + '\n'), `Start commit messages with the ticket key (e.g. "${star[0].key}: …"); "fixes ${star[0].key}" moves it to Done.`, '')
  }
  if (on.has('trail')) {
    const trail = currentTrail(d.trails).map((id) => itemById(id)).filter(Boolean)
    out.push('## How I got here (references and links I followed)', '', ...trail.map((t, i) => `${i + 1}. ${t!.title}${t!.authors.length ? ` — ${t!.authors.slice(0, 3).join(', ')}${t!.authors.length > 3 ? ' et al.' : ''}` : ''}${t!.year ? ` (${t!.year})` : ''}${t!.url ? ` · ${t!.url}` : ''}`), '')
  }
  if (on.has('item')) {
    const it = itemById(useData.getState().current)
    if (it) {
      out.push('## Current item', '', `**${it.title}**`, it.authors.length ? `${it.authors.join(', ')}${it.year ? ` · ${it.year}` : ''}${it.venue ? ` · ${it.venue}` : ''}` : '', it.key ? `Citation key: \`${it.key}\`` : '')
      const file = await api<string | null>('item:file', it.id)
      if (file) out.push(`PDF: \`${file}\``)
      if (it.url) out.push(`URL: ${it.url}`)
      if (it.abstract) out.push('', '### Abstract', '', it.abstract)
      const ann = await api<Annotations>('ann:get', it.id)
      if (ann.highlights.length) out.push('', '### My highlights', '', ...ann.highlights.map((h) => `- p.${h.page}${h.groups?.length ? ` [${h.groups.join(", ")}]` : ""}: “${h.text}”`))
      if (ann.notes.length) out.push('', '### My notes on it', '', ...ann.notes.map((n) => `- ${n.text}`))
      out.push('')
    }
  }
  if (on.has('clips')) {
    const clips = d.shelf.filter((c) => c.tag !== 'CLAUDE').slice(0, 5)
    if (clips.length) out.push('## Clips', '', ...clips.map(clipLine).join('\n\n').split('\n'), '')
  }
  if (on.has('note')) {
    const name = useStore.getState().panes.notes.note
    if (name) {
      const text = await api<string>('notes:read', name).catch(() => '')
      if (text) out.push('## Open note', '', text.trim(), '')
    }
  }
  if (on.has('reply')) {
    const r = d.shelf.find((c) => c.tag === 'CLAUDE')
    if (r) out.push('## Last reply from Claude (claude.ai)', '', r.text, '')
  }
  return out.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n')
}
