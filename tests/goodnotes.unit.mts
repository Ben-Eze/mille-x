import assert from 'node:assert/strict'
import { matchItem } from '../src/shared/match.ts'
const items = [
  { id: 'a', title: 'Learning skillful medium-range global weather forecasting', key: 'lam2022graphcast' },
  { id: 'b', title: 'End-to-end data-driven weather prediction', key: 'allen2025end' },
  { id: 'c', title: 'WeatherBench 2: A benchmark for the next generation of data-driven global weather models', key: 'rasp2023weatherbench' }
] as never[]
assert.equal((matchItem('lam2022graphcast annotated.pdf', items) as { id: string })?.id, 'a')
assert.equal((matchItem('End-to-end data-driven weather prediction (notes).pdf', items) as { id: string })?.id, 'b')
assert.equal(matchItem('Lecture slides week 3.pdf', items), undefined)
assert.equal(matchItem('weather.pdf', items), undefined)
console.log('goodnotes: all passed')
