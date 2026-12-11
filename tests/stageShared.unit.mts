// P10.7 · presentations shared between projects: stage\<name>.deck with deck.json; the move from projects\*\outputs\
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRootFolders, initConfig, writeConfig } from '../src/main/config.ts'
import { deckProjects, deleteOutput, listDecks, listOutputTrash, listOutputs, migrateDecks, restoreOutput, setDeckProjects, stageDir } from '../src/main/data.ts'

const base = mkdtempSync(join(tmpdir(), 'mx-stage-'))
try {
  const research = join(base, 'research')
  initConfig(join(base, 'user'))
  writeConfig({ version: 1, roots: { researchRoot: research, codeRoot: join(base, 'code'), configuredAt: new Date().toISOString() } })
  createRootFolders(research, join(base, 'code'))
  const deck = (dir: string, title: string): void => {
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), `<title>${title}</title>`)
    writeFileSync(join(dir, 'assets', 'a.png'), 'png')
  }
  const out = (slug: string): string => join(research, 'projects', slug, 'outputs')
  for (const slug of ['phd-a', 'phd-b']) {
    mkdirSync(out(slug), { recursive: true })
    writeFileSync(join(research, 'projects', slug, 'project.json'), JSON.stringify({ slug, name: slug, size: 'Small', created: '', members: [], codeFolders: [] }))
  }
  deck(join(out('phd-a'), 'weekly.deck'), 'A')
  deck(join(out('phd-b'), 'weekly.deck'), 'B')
  writeFileSync(join(out('phd-b'), 'page.html'), '<p>stays</p>')
  deck(join(out('phd-b'), '.trash', `${Date.now() - 60_000}__old.deck`), 'Old')
  mkdirSync(join(out('phd-a'), 'half.deck')) // no index.html: not a deck (yet), left alone

  // the move: every deck into stage\, linked to its project; a name taken gets -2; files and half-synced folders stay
  assert.equal(migrateDecks(), 3)
  assert.deepEqual(listDecks().map((d) => `${d.name}:${d.projects?.join('+')}`).sort(), ['weekly-2.deck:phd-b', 'weekly.deck:phd-a'])
  assert.match(readFileSync(join(stageDir(), 'weekly-2.deck', 'index.html'), 'utf8'), /B/)
  assert.ok(existsSync(join(stageDir(), 'weekly.deck', 'assets', 'a.png')), 'assets move with it')
  assert.ok(existsSync(join(out('phd-b'), 'page.html')), 'other outputs stay in the project')
  assert.ok(existsSync(join(out('phd-a'), 'half.deck')))
  assert.equal(JSON.parse(readFileSync(join(stageDir(), '.moved.json'), 'utf8')).length, 3)
  // a second run changes nothing
  assert.equal(migrateDecks(), 0)

  // every project lists every presentation; its own files only
  assert.deepEqual(listOutputs('phd-a').map((o) => o.name).sort(), ['weekly-2.deck', 'weekly.deck'])
  assert.deepEqual(listOutputs('phd-b').map((o) => o.name).sort(), ['page.html', 'weekly-2.deck', 'weekly.deck'])

  // links: at least one project
  assert.deepEqual(setDeckProjects('weekly.deck', ['phd-a', 'phd-b', 'phd-a']), ['phd-a', 'phd-b'])
  assert.deepEqual(deckProjects('weekly.deck'), ['phd-a', 'phd-b'])
  assert.throws(() => setDeckProjects('weekly.deck', []), /at least one project/)

  // delete → stage\.trash, listed from any project; restore keeps its projects; one deleted before the move is linked
  // to the project it came from
  deleteOutput('phd-a', 'weekly.deck')
  const trash = listOutputTrash('phd-b')
  assert.deepEqual(trash.map((t) => t.name).sort(), ['old.deck', 'weekly.deck'])
  assert.ok(trash.every((t) => t.id.startsWith('stage/')))
  assert.equal(restoreOutput('phd-b', trash.find((t) => t.name === 'weekly.deck')!.id), 'weekly.deck')
  assert.deepEqual(deckProjects('weekly.deck'), ['phd-a', 'phd-b'])
  assert.equal(restoreOutput('phd-a', trash.find((t) => t.name === 'old.deck')!.id), 'old.deck')
  assert.deepEqual(deckProjects('old.deck'), ['phd-b'])

  // a deck an older build makes later (another computer) comes over at the next start
  deck(join(out('phd-a'), 'later.deck'), 'Later')
  assert.equal(migrateDecks(), 1)
  assert.deepEqual(deckProjects('later.deck'), ['phd-a'])
  console.log('stageShared: all passed')
} finally {
  rmSync(base, { recursive: true, force: true })
}
