// npm test — reference parsing and library matching (P4.5)
import assert from 'node:assert/strict'
import { inLibrary, parseReferences } from '../src/renderer/src/panes/reader/refs.ts'

// Nature style: numbered list without a "References" heading
const nature = parseReferences(['Intro text 1 2 3', 'body', '1. Lam, R. et al. Learning skillful medium-range global weather forecasting. Science 382, 1416–1421 (2023).\n2. Price, I. et al. Probabilistic weather forecasting with machine learning. Nature 637, 84–90 (2025).\n3. Keisler, R. Forecasting global weather with graph neural networks. Preprint at https://arxiv.org/abs/2202.07575 (2022).'])
assert.equal(nature.length, 3)
assert.equal(nature[0].title, 'Learning skillful medium-range global weather forecasting')
assert.equal(nature[2].arxiv, '2202.07575')
assert.ok(inLibrary(nature[0], [{ id: 'x', title: 'GraphCast: Learning skillful medium-range global weather forecasting' } as never]))

// Bracketed list after a heading
const bracket = parseReferences(['text', 'References\n[1] A. Author. A first paper title here. In Proc. 2020.\n[2] B. Author. Second paper title goes here. arXiv:2101.00001, 2021.\n[3] C. Author. Third one. doi:10.1000/xyz123, 2019.'])
assert.equal(bracket.length, 3)
assert.equal(bracket[1].arxiv, '2101.00001')
assert.equal(bracket[2].doi, '10.1000/xyz123')
console.log('refs: all passed')
