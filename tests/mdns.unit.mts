// DS.3 · the companion's name on the local network
import assert from 'node:assert/strict'
import { addressFor, localName } from '../src/main/mdns.ts'

assert.equal(localName('ROGUE_BEN'), 'mille-x-rogue-ben.local')
assert.equal(localName('Bens-MacBook-Pro.local'), 'mille-x-bens-macbook-pro.local')
assert.equal(localName('___'), 'mille-x-laptop.local')
assert.ok(/^[a-z0-9-]+\.local$/.test(localName('Ünïcode PC (2)')))
const a = addressFor(undefined)
assert.ok(a === null || /^\d+\.\d+\.\d+\.\d+$/.test(a))
console.log('mdns: all passed')
