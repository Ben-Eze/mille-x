// P2.5 · one work, one item: finding duplicates, merging them with every reference, and a downloaded PDF joining
// the link it came from.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Item } from '../src/shared/types.ts'
import { duplicatePairs, keeper, mergedFields, sameWork } from '../src/shared/dupes.ts'
import { createRootFolders, initConfig, writeConfig } from '../src/main/config.ts'
import * as D from '../src/main/data.ts'
import { mergeItems } from '../src/main/dedupe.ts'
import { addLocalFile } from '../src/main/ingest.ts'

const it = (p: Partial<Item> & Pick<Item, 'id' | 'type' | 'title'>): Item => ({ authors: [], status: 'unread', added: '2026-12-01T00:00:00Z', tags: [], ...p })

// The real case: a web item for the online PDF, and the PDF downloaded from it (renamed to the same title)
const web = it({ id: 'w', type: 'web', title: 'Graph Representation Learning', key: 'candcs', url: 'https://www.cs.mcgill.ca/~wlh/grl_book/files/GRL_Book.pdf', added: '2026-12-01T22:47:10Z' })
const pdf = it({ id: 'p', type: 'pdf', title: 'GRL Book', key: 'anonndgrl', file: '/Users/x/Downloads/GRL_Book.pdf', openedFrom: 'w', status: 'reading', added: '2026-12-02T16:29:21Z' })
assert.equal(sameWork(web, pdf), 'the PDF was downloaded from the link')
assert.equal(sameWork(web, { ...pdf, title: 'Graph Representation Learning', file: 'papers/anonndgrl.pdf' }), 'same title')
assert.equal(sameWork(it({ id: 'a', type: 'paper', title: 'X', arxiv: '2206.00606' }), it({ id: 'b', type: 'web', title: 'Y', arxiv: '2206.00606' })), 'same arXiv id')
// Not the same: two different PDFs, short titles, videos
assert.equal(sameWork(it({ id: 'a', type: 'pdf', title: 'Lecture notes week one', file: 'a.pdf' }), it({ id: 'b', type: 'pdf', title: 'Lecture notes week one', file: 'b.pdf' })), null)
assert.equal(sameWork(it({ id: 'a', type: 'web', title: 'Intro' }), it({ id: 'b', type: 'web', title: 'Intro' })), null)
assert.equal(sameWork(it({ id: 'a', type: 'video', title: 'Graph Representation Learning' }), web), null)

const pairs = duplicatePairs([pdf, web, it({ id: 'z', type: 'paper', title: 'Something else entirely' })])
assert.equal(pairs.length, 1)
assert.deepEqual([pairs[0].keep.id, pairs[0].drop.id], ['w', 'p']) // older, no better metadata either way
// Better metadata wins over age
assert.equal(keeper(it({ id: 'a', type: 'web', title: 't', added: '2020' }), it({ id: 'b', type: 'paper', title: 't', doi: '10.1/x', added: '2026' }))[0].id, 'b')

const m = mergedFields(web, pdf)
assert.equal(m.id, 'w')
assert.equal(m.url, web.url)
assert.equal(m.file, pdf.file)
assert.equal(m.type, 'pdf')
assert.equal(m.status, 'reading')
assert.equal(m.openedFrom, undefined) // pdf was opened from web: no self link

// mergeItems on disk: references move to the kept item
const base = mkdtempSync(join(tmpdir(), 'mx-dupes-'))
try {
  const research = join(base, 'research')
  initConfig(join(base, 'user'))
  writeConfig({ version: 1, roots: { researchRoot: research, codeRoot: join(base, 'code'), configuredAt: new Date().toISOString() } })
  createRootFolders(research, join(base, 'code'))
  const slug = D.currentProject().slug
  const W = D.putItem({ ...web })
  const P = D.putItem({ ...pdf, file: undefined })
  const C = D.putItem(it({ id: 'c', type: 'paper', title: 'Cited later', openedFrom: 'p' }))
  for (const x of [W, P, C]) D.addMember(slug, x.id)
  D.addTrail(slug, { item: 'w', how: 'capture' })
  D.addTrail(slug, { item: 'p', from: 'w', how: 'link' })
  D.saveMap(slug, { ...D.mapState(slug), positions: { p: { x: 5, y: 6 } }, links: [['p', 'c', 'related'], ['w', 'p', 'related']], threads: [{ id: 't', name: 'T', items: ['w', 'p'] }] })
  D.saveAnnotations('p', { highlights: [{ id: 'h1' } as never], ink: [], notes: [] })
  const nd = join(research, 'projects', slug, 'notes')
  mkdirSync(nd, { recursive: true })
  writeFileSync(join(nd, 'n.md'), 'See @anonndgrl and @anonndgrlx.\n')

  const r = mergeItems('w', 'p')
  assert.equal(r.item.id, 'w')
  assert.equal(D.getItem('p'), undefined)
  assert.ok(!existsSync(join(research, 'items', 'p.json')) && existsSync(join(research, 'items', '.merged', 'p.json')))
  assert.equal(D.getItem('c')!.openedFrom, 'w')
  assert.deepEqual(D.getProject(slug).members.filter((x) => x === 'w' || x === 'p'), ['w'])
  const tr = D.trails(slug)
  assert.ok(tr.every((e) => e.item !== 'p' && e.from !== 'p' && e.from !== e.item))
  const map = D.mapState(slug)
  assert.deepEqual(map.positions.w, { x: 5, y: 6 })
  assert.deepEqual(map.links, [['w', 'c', 'related']]) // the w→p link became a self link and went
  assert.deepEqual(map.threads[0].items, ['w'])
  assert.equal(D.annotations('w').highlights.length, 1)
  assert.equal(r.notes, 1)
  assert.equal(readFileSync(join(nd, 'n.md'), 'utf8'), 'See @candcs and @anonndgrlx.\n') // whole keys only

  // A PDF downloaded from a link saved earlier joins that item instead of making a second one
  const L = D.putItem(it({ id: 'l', type: 'web', title: 'Some book', url: 'https://example.org/files/Some_Book.pdf' }))
  D.addMember(slug, L.id)
  const dl = join(base, 'Downloads')
  mkdirSync(dl)
  writeFileSync(join(dl, 'Some_Book.pdf'), '%PDF-1.4 book')
  const got = addLocalFile(join(dl, 'Some_Book.pdf'))
  assert.equal(got.id, 'l')
  assert.ok(got.file?.startsWith('papers/') && got.url && got.type === 'pdf', JSON.stringify(got))
  // …unless asked for a separate item
  writeFileSync(join(dl, 'Other.pdf'), '%PDF-1.4 other')
  const L2 = D.putItem(it({ id: 'l2', type: 'web', title: 'Other', url: 'https://example.org/Other.pdf' }))
  assert.notEqual(addLocalFile(join(dl, 'Other.pdf'), { separate: true }).id, L2.id)
  console.log('dupes: all passed')
} finally {
  rmSync(base, { recursive: true, force: true })
}
