// P5.5 · A note as plain markdown someone else can open and edit (Typora, Obsidian, VS Code, pandoc): as close to how
// the note reads in mille-X as plain markdown allows. What only mille-X understands becomes text:
//   *bold* (mille-X)          → **bold**
//   [@key, p. 7] · @key       → (Vlachas et al. 2020, p. 7), and a References list at the end
//   [@key] alone on a line    → the reference written out (its card)
//   [passage](cite:key#page=7) → passage (Vlachas et al. 2020, p. 7)
//   [MX-12](ticket:MX-12)     → **MX-12** Title (Doing)
//   [label](event:…)          → label
//   [[Note]]                  → _Note_ (the other note isn't sent)
//   live tables (```tickets, ```csv) → the rows they show now, as an ordinary table
//   table settings comments   → gone; "Table: caption {#tab:x}" → **Table 2.** caption; links to tables → their text
//   pictures                  → the path the caller gives (copied beside the .md); {width=…} dropped
//   LaTeX macros              → written out, so the maths works without them
import type { Item } from './types'
import type { Macros } from './macros'
import { readMathBlock } from './mathBlock'
import { findTables, tableToMd, type Table, type TableAt } from './tables'
import { STATUS_LABEL, type TicketStatus } from './tickets'

export interface PortableCtx {
  item: (key: string) => Item | undefined
  ticket: (key: string) => { key: string; title: string; status: TicketStatus } | undefined
  /** a live table's rows as they are now (null: can't be read) */
  liveTable: (at: TableAt) => Table | null
  /** a picture's path in the note → its path beside the exported .md */
  image: (path: string) => string
  macros: Macros
}

export function authorYear(it: Item): string {
  const last = (a: string): string => (a.includes(',') ? a.split(',')[0] : a.trim().split(/\s+/).pop() ?? a)
  const who = it.authors.length > 2 ? `${last(it.authors[0])} et al.` : it.authors.map(last).join(' & ') || it.site || ''
  return `${who}${it.year ? ` ${it.year}` : ''}`
}

export function apa(it: Item): string {
  const names = it.authors.slice(0, 20).map((a) => {
    const p = a.includes(',') ? a.split(',').map((x) => x.trim()) : [a.trim().split(/\s+/).pop() ?? a, a.trim().split(/\s+/).slice(0, -1).join(' ')]
    return `${p[0]}, ${(p[1] ?? '').split(/[\s-]+/).filter(Boolean).map((n) => n[0] + '.').join(' ')}`.trim()
  })
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : names[0] ?? it.site ?? ''
  const venue = it.venue && it.venue !== 'arXiv' ? it.venue : it.arxiv ? `arXiv:${it.arxiv}` : ''
  return `${who} (${it.year ?? 'n.d.'}). ${it.title}.${venue ? ` ${venue}.` : ''}${it.doi ? ` https://doi.org/${it.doi}` : it.url ? ` ${it.url}` : ''}`
}

// ------------------------------------------------------------------------------------------------ LaTeX macros

/** One argument after a macro: a {group} (its inside), or a single token. */
function readArg(s: string, i: number): { arg: string; end: number } | null {
  while (s[i] === ' ') i++
  if (i >= s.length) return null
  if (s[i] === '{') {
    let depth = 0
    for (let j = i; j < s.length; j++) {
      if (s[j] === '\\') j++
      else if (s[j] === '{') depth++
      else if (s[j] === '}' && --depth === 0) return { arg: s.slice(i + 1, j), end: j + 1 }
    }
    return null
  }
  if (s[i] === '\\') {
    const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i))
    return m ? { arg: m[0], end: i + m[0].length } : null
  }
  return { arg: s[i], end: i + 1 }
}

/** The maths with the user's macros written out (\R → \mathbb{R}, \norm{x} → \lVert x \rVert). */
export function expandMacros(tex: string, macros: Macros): string {
  const names = Object.keys(macros)
  if (!names.length) return tex
  let s = tex
  for (let round = 0; round < 8; round++) {
    let changed = false
    let out = ''
    for (let i = 0; i < s.length; ) {
      const m = s[i] === '\\' ? /^\\([a-zA-Z]+)/.exec(s.slice(i)) : null
      const body = m ? macros[`\\${m[1]}`] ?? macros[m[1]] : undefined
      if (!m || body === undefined) {
        // keep escapes whole (\\, \{) so the next character isn't read as a macro's start
        const n = s[i] === '\\' && m === null ? 2 : m ? m[0].length : 1
        out += s.slice(i, i + n)
        i += n
        continue
      }
      let end = i + m[0].length
      const arity = Math.max(0, ...[...body.matchAll(/#(\d)/g)].map((x) => Number(x[1])))
      const args: string[] = []
      for (let a = 0; a < arity; a++) {
        const r = readArg(s, end)
        if (!r) break
        args.push(r.arg)
        end = r.end
      }
      if (args.length < arity) {
        out += s.slice(i, end)
        i = end
        continue
      }
      let rep = body.replace(/#(\d)/g, (_, d: string) => args[Number(d) - 1] ?? '')
      // a macro without arguments followed by a letter: keep them apart (\R x, not \mathbb{R}x … fine; \alphax isn't)
      if (/[a-zA-Z]$/.test(rep) && /^[a-zA-Z]/.test(s.slice(end))) rep += ' '
      out += rep
      i = end
      changed = true
    }
    s = out
    if (!changed) break
  }
  return s
}

// ------------------------------------------------------------------------------------------------ inline text

const KEY = /[a-z][\w:-]*\d{2,4}[\w:-]*/i.source
const cites = new Set<string>()

function citeText(ctx: PortableCtx, key: string, page?: string): string {
  const it = ctx.item(key)
  if (!it) return `[@${key}${page ? `, p. ${page}` : ''}]`
  cites.add(key)
  return `(${authorYear(it)}${page ? `, p. ${page}` : ''})`
}

/** Text outside code and maths: mille-X's links, chips and bold as plain markdown. */
function textPart(s: string, ctx: PortableCtx, cell = false): string {
  return (
    s
      // pictures: the copied path, without the size
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)(\{[^}]*\})?/g, (_m, alt: string, p: string) => `![${alt}](${ctx.image(p)})`)
      .replace(/\[([^\]]+)\]\(cite:([^)#\s]+)(?:#page=(\d+))?\)/g, (_m, text: string, key: string, page?: string) => `${text} ${citeText(ctx, key, page)}`)
      .replace(/\[([^\]]+)\]\(ticket:([^)\s]+)\)/g, (_m, text: string, key: string) => {
        const t = ctx.ticket(key)
        // in a table cell just the key: its row has the title and status
        return t ? (cell ? `**${t.key}**` : `**${t.key}** ${t.title} (${STATUS_LABEL[t.status]})`) : text
      })
      .replace(/\[([^\]]+)\]\(event:[^)]*\)/g, '$1')
      // links to a table (#tab:x, or another note's): their text
      .replace(/\[([^\]]+)\]\([^)\s]*#[\w:-]+\)/g, (m, text: string) => (/^\[[^\]]+\]\(https?:/.test(m) ? m : text))
      .replace(new RegExp(`\\[((?:@${KEY}(?:,\\s*p+\\.\\s*[\\w–-]+)?;?\\s*)+)\\]`, 'gi'), (_m, inner: string) => {
        const parts = inner.split(';').map((x) => x.trim()).filter(Boolean)
        const found = parts.map((p) => new RegExp(`^@(${KEY})(?:,\\s*p+\\.\\s*([\\w–-]+))?$`, 'i').exec(p))
        if (!found.some((r) => r && ctx.item(r[1]))) return _m // none in the library: as written
        const each = found.map((r, n) => (r ? citeText(ctx, r[1], r[2]).replace(/^\(|\)$/g, '') : parts[n]))
        return `(${each.join('; ')})`
      })
      .replace(new RegExp(`(^|[\\s(])@(${KEY})`, 'gi'), (m, pre: string, key: string) => (ctx.item(key) ? `${pre}${citeText(ctx, key)}` : m))
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, t: string, alias?: string) => `_${(alias ?? t).trim()}_`)
      // *x* is bold in mille-X; **x** is too, and stays
      .replace(/(^|[^*\w\\])\*(?![\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1**$2**')
  )
}

/** A line's text: code spans and maths left alone (macros written out), the rest made portable. */
function inline(line: string, ctx: PortableCtx, cell = false): string {
  let out = ''
  let i = 0
  const re = /(`+)[\s\S]*?\1|\$\$[^$]+\$\$|\$[^$\n]+\$/g
  for (let m = re.exec(line); m; m = re.exec(line)) {
    out += textPart(line.slice(i, m.index), ctx, cell)
    const tok = m[0]
    out += tok.startsWith('$$') ? `$$${expandMacros(tok.slice(2, -2), ctx.macros)}$$` : tok.startsWith('$') ? `$${expandMacros(tok.slice(1, -1), ctx.macros)}$` : tok
    i = m.index + tok.length
  }
  return out + textPart(line.slice(i), ctx, cell)
}

// ------------------------------------------------------------------------------------------------ the note

function tableMd(at: TableAt, t: Table | null): string {
  if (!t || !t.rows.length) return '_(This table could not be read when the note was exported.)_'
  const plain: Table = { ...t, meta: {}, caption: undefined, label: undefined }
  const cap = (at.table.caption ?? t.caption ?? '').replace(/\s*\n\s*/g, ' ').trim()
  const head = at.n ? `**Table ${at.n}.**${cap ? ` ${cap}` : ''}\n\n` : cap ? `${cap}\n\n` : ''
  return head + tableToMd(plain)
}

export function portableMd(md: string, ctx: PortableCtx): string {
  cites.clear()
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const tables = new Map(findTables(lines).map((t) => [t.first, t]))
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const at = tables.get(i)
    if (at) {
      const t = at.live ? ctx.liveTable(at) : at.table
      // a table's cells are text too (chips, citations, bold)
      const done = t ? { ...t, rows: t.rows.map((r) => r.map((c) => inline(c, ctx, true))), caption: t.caption ? inline(t.caption, ctx) : t.caption } : null
      out.push(tableMd({ ...at, table: { ...at.table, caption: at.table.caption ? inline(at.table.caption, ctx) : at.table.caption } }, done))
      i = at.last
      continue
    }
    if (l.startsWith('```')) {
      out.push(l)
      while (i + 1 < lines.length && !lines[i + 1].startsWith('```')) out.push(lines[++i])
      if (i + 1 < lines.length) out.push(lines[++i])
      continue
    }
    if (l.trim().startsWith('$$')) {
      const m = readMathBlock(lines, i)
      if (m) {
        out.push('$$', expandMacros(m.tex, ctx.macros), '$$')
        i = m.end
        continue
      }
    }
    if (/^\s*<!--\s*table:.*-->\s*$/.test(l)) continue
    // a reference card: the reference written out
    const card = new RegExp(`^\\s*\\[@(${KEY})\\]\\s*$`, 'i').exec(l)
    if (card) {
      const it = ctx.item(card[1])
      if (it) {
        cites.add(card[1])
        out.push(`> ${apa(it)}`)
        continue
      }
    }
    out.push(inline(l, ctx))
  }
  const refs = [...cites].map((k) => ctx.item(k)).filter(Boolean) as Item[]
  let text = out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()
  if (refs.length && !/^#+\s*references\s*$/im.test(text)) text += `\n\n## References\n\n${refs.map((r, n) => `${n + 1}. ${apa(r)}`).join('\n')}`
  return text + '\n'
}
