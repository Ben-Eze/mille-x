// P9 · bibliography: BibTeX for the items a project uses. Formatted styles are produced in the renderer.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Item } from '@shared/types'
import { outputsDir } from './data'

const esc = (s: string): string => s.replace(/([&%$#_])/g, '\\$1')

function authorField(authors: string[]): string {
  return authors
    .map((a) => {
      if (a.includes(',')) return a
      const parts = a.trim().split(/\s+/)
      return parts.length > 1 ? `${parts.pop()}, ${parts.join(' ')}` : a
    })
    .join(' and ')
}

export function toBibtex(items: Item[]): string {
  return items
    .filter((i) => i.key)
    .map((i) => {
      const type = i.type === 'paper' || i.type === 'pdf' ? (i.arxiv && (!i.venue || i.venue === 'arXiv') ? 'misc' : 'article') : 'misc'
      const f: [string, string | undefined][] = [
        ['author', i.authors.length ? authorField(i.authors) : undefined],
        ['title', `{${esc(i.title)}}`],
        [type === 'article' ? 'journal' : 'howpublished', i.venue && i.venue !== 'arXiv' ? esc(i.venue) : i.arxiv ? `arXiv:${i.arxiv}` : i.site],
        ['year', i.year ? String(i.year) : undefined],
        ['doi', i.doi],
        ['eprint', i.arxiv],
        ['archivePrefix', i.arxiv ? 'arXiv' : undefined],
        ['url', i.url],
        ['urldate', i.type === 'web' || i.type === 'video' ? i.added.slice(0, 10) : undefined]
      ]
      const body = f.filter(([, v]) => v).map(([k, v]) => `  ${k.padEnd(13)} = {${v}}`).join(',\n')
      return `@${type}{${i.key},\n${body}\n}`
    })
    .join('\n\n')
}

export function writeBib(slug: string, items: Item[]): string {
  const p = join(outputsDir(slug), 'references.bib')
  writeFileSync(p, toBibtex(items) + '\n')
  return p
}
