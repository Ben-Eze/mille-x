// PR · the research folder must be one OneDrive syncs; if it isn't, the synced mille-x folder is offered.
// (Run with a fake OneDrive folder: the same check covers ~/Library/CloudStorage/OneDrive-… on a Mac.)
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initConfig, readConfig, rootsHealth, suggestRoots, syncedResearchFolder, writeConfig } from '../src/main/config.ts'

const base = mkdtempSync(join(tmpdir(), 'mx-roots-'))
const saved = { c: process.env.OneDriveCommercial, o: process.env.OneDrive, p: process.env.OneDriveConsumer }
try {
  const od = join(base, 'OneDrive - Uni')
  process.env.OneDriveCommercial = od
  delete process.env.OneDrive
  delete process.env.OneDriveConsumer
  initConfig(join(base, 'user'))
  mkdirSync(join(base, 'user'), { recursive: true })

  // No synced mille-x yet: a new one is suggested inside OneDrive
  mkdirSync(od, { recursive: true })
  assert.equal(syncedResearchFolder(), null)
  assert.equal(suggestRoots().research, join(od, 'mille-x'))

  // The other computer's data is in OneDrive; this one uses a local folder: not synced, the synced one is offered
  mkdirSync(join(od, 'mille-x', 'items'), { recursive: true })
  const local = join(base, 'Documents', 'mille-x')
  writeConfig({ ...readConfig(), roots: { researchRoot: local, codeRoot: join(base, 'code'), configuredAt: '' } })
  let h = rootsHealth()
  assert.equal(h.synced, false)
  assert.equal(h.better, join(od, 'mille-x'))
  assert.equal(suggestRoots().research, join(od, 'mille-x')) // a fresh start picks the existing data, not a new folder

  // Using the synced one: all good
  writeConfig({ ...readConfig(), roots: { researchRoot: join(od, 'mille-x'), codeRoot: join(base, 'code'), configuredAt: '' } })
  h = rootsHealth()
  assert.equal(h.synced, true)
  assert.equal(h.better, null)
  console.log('roots: all passed')
} finally {
  for (const [k, v] of [['OneDriveCommercial', saved.c], ['OneDrive', saved.o], ['OneDriveConsumer', saved.p]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v
  rmSync(base, { recursive: true, force: true })
}
