// npm test — links in notes (P5.9): finding them, writing them safely, naming a URL.
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { findLinks, linkAt, linkMarkdown, looksLikeUrl, nameFromUrl, normaliseUrl } from '../src/renderer/src/components/noteLinks.ts'

let n = 0
const eq = (a: unknown, b: unknown, name: string): void => {
  n++
  assert.deepEqual(a, b, name)
}

// Finding links
const t = 'See [the paper](https://arxiv.org/abs/2101.00001) and https://example.com/x. Not ![img](a.png) or [[Note]].'
const ls = findLinks(t)
eq(ls.length, 2, 'two links')
eq([ls[0].text, ls[0].url], ['the paper', 'https://arxiv.org/abs/2101.00001'], 'markdown link')
eq(t.slice(ls[0].textFrom, ls[0].textTo), 'the paper', 'text range')
eq(ls[1].url, 'https://example.com/x', 'bare URL without the full stop')
eq(findLinks('<https://a.org/b>')[0].url, 'https://a.org/b', 'angle-bracket URL')
eq(findLinks('go to www.site.org now')[0].url, 'www.site.org', 'www link')
const st = EditorState.create({ doc: 'x\nab [c](http://d.e) f' })
eq(linkAt(st, 7)?.text, 'c', 'link at the cursor')
eq(linkAt(st, 5)?.text, 'c', 'touching the start')
eq(linkAt(st, 3), null, 'not on a link')

// What looks like a URL
for (const s of ['https://x.org', 'www.x.org', 'x.org/page', 'en.wikipedia.org', '10.1103/PhysRev.47.777', 'arXiv:2101.00001']) eq(looksLikeUrl(s), true, `url: ${s}`)
for (const s of ['hello world', 'Lorenz', 'e.g.', 'a.b c', '']) eq(looksLikeUrl(s), false, `not url: ${s}`)
eq(normaliseUrl('x.org'), 'https://x.org', 'adds https')
eq(normaliseUrl('10.1103/X.1'), 'https://doi.org/10.1103/X.1', 'DOI')
eq(normaliseUrl('2101.00001'), 'https://arxiv.org/abs/2101.00001', 'arXiv id')

// Writing
eq(linkMarkdown('Lorenz [96]', 'https://en.wikipedia.org/wiki/Lorenz_96_model_(x)'), '[Lorenz (96)](https://en.wikipedia.org/wiki/Lorenz_96_model_%28x%29)', 'brackets made safe')
eq(linkMarkdown('', 'x.org'), '<https://x.org>', 'no name: bare link')
eq(findLinks(linkMarkdown('a b', 'https://x.org/a b'))[0].url, 'https://x.org/a%20b', 'round trip')
// P5.13: a ticket's Markdown link, old (a Windows path with spaces) and new (in <…>)
eq(findLinks('[TES-1: Thing](C:/Users/b/OneDrive - Imperial College London/x/tickets/TES-1.md) after')[0].url, 'C:/Users/b/OneDrive - Imperial College London/x/tickets/TES-1.md', 'Windows path with spaces')
eq(findLinks('[TES-1: Thing](<C:/Users/b/One Drive/tickets/TES-1.md>)')[0].url, 'C:/Users/b/One Drive/tickets/TES-1.md', 'path in <…>')
eq(findLinks('[a passage](cite:k2020a#page=4)')[0].url, 'cite:k2020a#page=4', 'reference link')

// Names
eq(nameFromUrl('https://en.wikipedia.org/wiki/Lorenz_96_model'), 'Lorenz 96 model', 'wiki page')
eq(nameFromUrl('https://arxiv.org/abs/2101.00001'), 'arXiv:2101.00001', 'arXiv')
eq(nameFromUrl('https://github.com/owner/repo/tree/main'), 'owner/repo', 'GitHub')
eq(nameFromUrl('https://www.example.com/'), 'example.com', 'site only')
eq(nameFromUrl('https://x.com/status/18273645512345'), 'x.com', 'ids keep the site')

console.log(`noteLinks: ${n} checks passed`)
