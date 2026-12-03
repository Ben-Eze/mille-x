// DS.4 · the 6-digit pairing code
import assert from 'node:assert/strict'
import { checkCode, openCode } from '../src/main/pairCode.ts'

const t0 = 1_000_000
const p = openCode(t0)
assert.match(p.code, /^\d{6}$/)
assert.equal(checkCode(p, p.code, t0 + 1000).ok, true)
assert.equal(checkCode(p, `${p.code.slice(0, 3)} ${p.code.slice(3)}`, t0).ok, true) // typed with a space
assert.equal(checkCode(p, p.code, t0 + 11 * 60000).ok, false) // expired
assert.equal(checkCode(null, p.code, t0).ok, false) // none open
let cur = p
const wrong = p.code === '000000' ? '111111' : '000000'
for (let i = 0; i < 9; i++) {
  const r = checkCode(cur, wrong, t0)
  assert.equal(r.ok, false)
  cur = r.next!
}
const last = checkCode(cur, wrong, t0)
assert.equal(last.next, null) // the tenth wrong try closes it
assert.equal(checkCode(last.next, p.code, t0).ok, false)
console.log('paircode: all passed')
