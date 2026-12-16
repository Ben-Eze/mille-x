// P8.6 · the guard protects mille-X's own folders, but a research / code root inside one (the sandbox's) stays editable.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { carveOut } from '../src/main/claudeGuard'

const ud = join('C:', 'Temp', 'millex-try-sandbox')
const tree: Record<string, string[]> = { [ud]: ['research', 'code', 'config.json', 'claude-guard'], [join(ud, 'code')]: ['repo', 'other'] }
const list = (d: string): string[] => tree[d] ?? []
const app = join('C:', 'Programs', 'mille-X')

// nothing inside: unchanged
assert.deepEqual(carveOut([app, ud], [join('D:', 'OneDrive', 'mille-x')], list), [app, ud])
// the research root inside the user-data folder: its siblings protected, it isn't
assert.deepEqual(carveOut([ud], [join(ud, 'research')], list), [join(ud, 'code'), join(ud, 'config.json'), join(ud, 'claude-guard')])
// deeper: carved level by level
assert.deepEqual(carveOut([ud], [join(ud, 'research'), join(ud, 'code', 'repo')], list), [join(ud, 'code', 'other'), join(ud, 'config.json'), join(ud, 'claude-guard')])
// a mille-X folder inside a content root stays protected
assert.deepEqual(carveOut([join(ud, 'research', 'x')], [join(ud, 'research')], list), [join(ud, 'research', 'x')])
// case doesn't matter on Windows paths
assert.deepEqual(carveOut([ud.toUpperCase()], [join(ud, 'research')], (d) => list(d.toLowerCase() === ud.toLowerCase() ? ud : d)).length, 3)
console.log('guard ok')
