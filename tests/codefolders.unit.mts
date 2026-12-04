import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
// one copy of config.ts for the test and data.ts (an ESM import here would be a second copy, never initialised)
const require = createRequire(import.meta.url)
const { createRootFolders, initConfig, writeConfig } = require('../src/main/config.ts') as typeof import('../src/main/config.ts')
const { createProject, getProject, listProjects, localCodeFolder, saveProject, storedCodeFolder } = require('../src/main/data.ts') as typeof import('../src/main/data.ts')
const base = mkdtempSync(join(tmpdir(), 'cf-'))
try {
  const research = join(base, 'research'), code = join(base, 'code', 'mille-x')
  initConfig(base)
  writeConfig({ version: 1, roots: { researchRoot: research, codeRoot: code, configuredAt: new Date().toISOString() } })
  createRootFolders(research, code)
  mkdirSync(join(code, 'rom'), { recursive: true })
  mkdirSync(join(base, 'elsewhere', 'tool'), { recursive: true })
  // the Windows path from the other laptop → this computer's rom
  assert.equal(localCodeFolder(String.raw`C:\Users\benez\code\mille-x\rom`), join(code, 'rom'))
  // a code root with another name there: a tail that exists here
  assert.equal(localCodeFolder(String.raw`D:\work\rom`), join(code, 'rom'))
  // relative (the new way) and a real local folder outside the code root
  assert.equal(localCodeFolder('rom'), join(code, 'rom'))
  assert.equal(localCodeFolder(join(base, 'elsewhere', 'tool')), join(base, 'elsewhere', 'tool'))
  assert.equal(storedCodeFolder(join(code, 'rom', 'sub')), 'rom/sub')
  assert.equal(storedCodeFolder(join(base, 'elsewhere', 'tool')), join(base, 'elsewhere', 'tool'))
  // a project saved with the Windows path reads locally and is stored relative from then on
  const p = createProject('ROM test', 'Big')
  saveProject({ ...p, codeFolders: [String.raw`C:\Users\benez\code\mille-x\rom`] })
  const disk1 = JSON.parse(readFileSync(join(research, 'projects', p.slug, 'project.json'), 'utf8'))
  assert.deepEqual(disk1.codeFolders, [String.raw`C:\Users\benez\code\mille-x\rom`]) // not found → kept as it was
  assert.deepEqual(getProject(p.slug).codeFolders, [join(code, 'rom')])
  assert.deepEqual(listProjects().find((x) => x.slug === p.slug)!.codeFolders, [join(code, 'rom')])
  saveProject(getProject(p.slug))
  const disk2 = JSON.parse(readFileSync(join(research, 'projects', p.slug, 'project.json'), 'utf8'))
  assert.deepEqual(disk2.codeFolders, ['rom'])
  console.log('code folders: all passed')
} finally {
  rmSync(base, { recursive: true, force: true })
}
