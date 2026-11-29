// Mock research world for the UI phase. Ported from the demo-video fixtures (world.py, features.py, longstory.py):
// a PhD project on ML weather forecasting with real sources and the real Lorenz-96 toy experiment.
// Everything here is placeholder data; real data arrives with Phase 4+ (items, library, map from trails).
import l96Code from './assets/l96_sparse.py?raw'
import plotCode from './assets/plot.py?raw'
import resultsJson from './assets/results.json?raw'
import l96Png from './assets/l96_results.png'

export { l96Png }

export type Status = 'unread' | 'reading' | 'read' | 'key'
export type ItemType = 'Paper' | 'Web' | 'Video' | 'Repo' | 'Local PDF' | 'Note' | 'Snippet'

export const RESEARCH_ROOT = '…\\OneDrive - Imperial College London\\mille-x'
export const CODE_DIR = 'D:\\mille-x\\phd-thesis\\l96-sparse'

export interface Source {
  id: string
  t: string
  short: string
  authors?: string
  arxiv?: string
  cat?: string
  key: string
  file?: string
  venue?: string
  year: number
}

const pdf = (k: string): string => `${RESEARCH_ROOT}\\papers\\${k}.pdf`

export const SRC: Record<string, Source> = {
  graphcast: { id: 'graphcast', t: 'Learning skillful medium-range global weather forecasting', short: 'Lam 2023 · GraphCast', authors: 'Lam, Sanchez-Gonzalez, Willson, Wirnsberger, Fortunato, … Battaglia', venue: 'Science', year: 2023, arxiv: '2212.12794', cat: 'cs.LG', key: 'lam2023graphcast', file: pdf('lam2023graphcast') },
  wb2: { id: 'wb2', t: 'WeatherBench 2: A benchmark for the next generation of data-driven global weather models', short: 'Rasp 2024 · WeatherBench 2', authors: 'Rasp, Hoyer, Merose, Langmore, Battaglia, … Sha', venue: 'JAMES', year: 2024, arxiv: '2308.15560', cat: 'physics.ao-ph', key: 'rasp2024weatherbench', file: pdf('rasp2024weatherbench') },
  aardvark: { id: 'aardvark', t: 'End-to-end data-driven weather prediction', short: 'Allen 2025 · Aardvark Weather', authors: 'Allen, Markou, Tebbutt, Requeima, Bruinsma, … Turner', venue: 'Nature', year: 2025, arxiv: '2404.00411', cat: 'physics.ao-ph', key: 'allen2025aardvark', file: pdf('allen2025aardvark') },
  pangu: { id: 'pangu', t: 'Accurate medium-range global weather forecasting with 3D neural networks', short: 'Bi 2023 · Pangu-Weather', authors: 'Bi, Xie, Zhang, Chen, Gu, Tian', venue: 'Nature', year: 2023, key: 'bi2023pangu' },
  lu: { id: 'lu', t: 'Reservoir observers: model-free inference of unmeasured variables in chaotic systems', short: 'Lu 2017 · Reservoir observers', authors: 'Lu, Pathak, Hunt, Girvan, Brockett, Ott', venue: 'Chaos', year: 2017, key: 'lu2017reservoir', file: pdf('lu2017reservoir') },
  pathak: { id: 'pathak', t: 'Model-free prediction of large spatiotemporally chaotic systems from data', short: 'Pathak 2018 · Model-free prediction', authors: 'Pathak, Hunt, Girvan, Lu, Ott', venue: 'Phys. Rev. Lett.', year: 2018, key: 'pathak2018model' },
  chatto: { id: 'chatto', t: 'Data-driven predictions of a multiscale Lorenz 96 chaotic system', short: 'Chattopadhyay 2020 · L96 + ML', authors: 'Chattopadhyay, Hassanzadeh, Subramanian', venue: 'NPG', year: 2020, key: 'chattopadhyay2020data' },
  era5: { id: 'era5', t: 'The ERA5 global reanalysis', short: 'Hersbach 2020 · ERA5', authors: 'Hersbach, Bell, Berrisford, … Thépaut', venue: 'QJRMS', year: 2020, key: 'hersbach2020era5', file: pdf('hersbach2020era5') }
}

export const BLOG = {
  url: 'deepmind.google/discover/blog/graphcast-ai-model-for-faster-and-more-accurate-global-weather-forecasting',
  title: 'GraphCast: AI model for faster and more accurate global weather forecasting',
  site: 'Google DeepMind blog',
  date: '14 November 2023',
  by: 'Remi Lam on behalf of the GraphCast team',
  quote: 'GraphCast makes forecasts at the high resolution of 0.25 degrees longitude/latitude'
}

export const YT = {
  url: 'youtube.com/watch?v=lZlm1YSdQ9E',
  title: 'GraphCast: Learning skillful medium-range global weather forecasting',
  channel: 'CMCC Lectures · Remi Lam (Google DeepMind) · 22 Feb 2024'
}

export const AARD_QUOTE = 'ingests raw observations and outputs global gridded forecasts and local station forecasts'

export const GRAPHCAST_REFS = [
  { t: 'Rasp 2020 · WeatherBench (original)', inlib: false },
  { t: 'Hersbach 2020 · The ERA5 global reanalysis', inlib: true },
  { t: 'Bi 2023 · Pangu-Weather', inlib: true },
  { t: 'Pathak 2022 · FourCastNet', inlib: false },
  { t: 'Keisler 2022 · Forecasting global weather with GNNs', inlib: false },
  { t: 'Battaglia 2018 · Relational inductive biases', inlib: false },
  { t: 'Rasp 2024 · WeatherBench 2', inlib: true }
]

// ---------------------------------------------------------------- shelf (SH)
export type ClipTag = 'TEXT' | 'LINK' | 'VIDEO' | 'CODE' | 'PHONE' | 'CLAUDE' | 'IMG' | 'MATH'
export const TAG_COLOURS: Record<ClipTag, string> = {
  TEXT: '#7FB8FF', LINK: '#9AA3AE', VIDEO: '#FF5C5C', CODE: '#E58B6B', PHONE: '#F2A541', CLAUDE: '#D97757', IMG: '#5FD39A', MATH: '#B59CFF'
}
export interface Clip {
  id: string
  tag: ClipTag
  text: string
  src: string
  /** which pane shows the source (O4 provenance highlight) and which map node pulses */
  srcPane?: string
  srcNode?: string
  pinned?: boolean
  isNew?: boolean
  fromPhone?: boolean
  created: string
}

export const SHELF: Clip[] = [
  { id: 'c1', tag: 'CLAUDE', text: 'Toy test: L96, half observed, reservoir observer…', src: 'claude.ai · toy test', srcPane: 'claude', created: '11:52' },
  { id: 'c2', tag: 'TEXT', text: AARD_QUOTE, src: 'Allen 2025 · abstract', srcPane: 'reader', srcNode: 'aa', created: '11:20' },
  { id: 'c3', tag: 'VIDEO', text: '18:42 · on training with ERA5', src: 'CMCC lecture · YouTube', srcPane: 'browser', srcNode: 'yt', created: '10:47' },
  { id: 'c4', tag: 'TEXT', text: BLOG.quote, src: 'DeepMind blog · 14 Nov 2023', srcPane: 'browser', srcNode: 'blog', created: '10:31' },
  { id: 'c5', tag: 'CODE', text: 'def step(self, r, p): …', src: 'l96_sparse.py:79', srcPane: 'code', created: '12:10' },
  { id: 'c6', tag: 'PHONE', text: 'Claude summary: ML weather, sparse obs', src: 'Phone · 08:12', fromPhone: true, pinned: true, created: '08:12' },
  { id: 'c7', tag: 'LINK', text: 'arxiv.org/abs/2404.00411', src: 'Browser · Allen 2025', srcPane: 'browser', srcNode: 'aa', created: '11:02' },
  { id: 'c8', tag: 'MATH', text: 'dx_i/dt = (x_{i+1} − x_{i−2}) x_{i−1} − x_i + F', src: 'Notes · Toy test', srcPane: 'notes', srcNode: 'note', created: '12:30' }
]

// ---------------------------------------------------------------- map (P1)
export interface MapNode { id: string; label: string; x: number; y: number; status?: Status; trail?: boolean; video?: boolean; note?: boolean; ghost?: boolean; theme: string; year?: number; type: ItemType; srcId?: string }
export type EdgeKind = 'trail' | 'link' | 'note' | 'ghost'
export const MAP_REGIONS = [
  { id: 'em', label: 'Global ML emulators', x: 30, y: 30, w: 560, h: 330, c: 'rgba(127,184,255,.05)', sub: '5 items · 1 thread', tint: 'rgba(127,184,255,.10)' },
  { id: 'e2e', label: 'End-to-end from observations', x: 620, y: 30, w: 440, h: 260, c: 'rgba(242,165,65,.05)', sub: '2 items · 1 thread', tint: 'rgba(242,165,65,.10)' },
  { id: 'bd', label: 'Benchmarks & data', x: 30, y: 390, w: 560, h: 250, c: 'rgba(95,211,154,.05)', sub: '3 items', tint: 'rgba(95,211,154,.10)' },
  { id: 'toy', label: 'Toy models', x: 620, y: 320, w: 440, h: 320, c: 'rgba(181,156,255,.05)', sub: '4 items · 1 note', tint: 'rgba(181,156,255,.10)' }
]
export const MAP_NODES: MapNode[] = [
  { id: 'gc', label: 'Lam 2023 · GraphCast', x: 60, y: 90, status: 'key', trail: true, theme: 'em', year: 2023, type: 'Paper', srcId: 'graphcast' },
  { id: 'pg', label: 'Bi 2023 · Pangu-Weather', x: 90, y: 230, status: 'unread', theme: 'em', year: 2023, type: 'Paper', srcId: 'pangu' },
  { id: 'blog', label: 'DeepMind blog · GraphCast', x: 300, y: 160, status: 'read', theme: 'em', year: 2023, type: 'Web' },
  { id: 'yt', label: 'CMCC lecture · Remi Lam', x: 290, y: 270, status: 'read', video: true, theme: 'em', year: 2024, type: 'Video' },
  { id: 'aa', label: 'Allen 2025 · Aardvark Weather', x: 650, y: 90, status: 'key', trail: true, theme: 'e2e', year: 2025, type: 'Paper', srcId: 'aardvark' },
  { id: 'wb', label: 'Rasp 2024 · WeatherBench 2', x: 80, y: 450, status: 'read', trail: true, theme: 'bd', year: 2024, type: 'Paper', srcId: 'wb2' },
  { id: 'era', label: 'Hersbach 2020 · ERA5', x: 330, y: 540, status: 'reading', theme: 'bd', year: 2020, type: 'Paper', srcId: 'era5' },
  { id: 'l96', label: 'Lorenz 1996 · L96 model', x: 650, y: 380, status: 'read', theme: 'toy', year: 1996, type: 'Paper' },
  { id: 'lu', label: 'Lu 2017 · Reservoir observers', x: 820, y: 460, status: 'key', theme: 'toy', year: 2017, type: 'Paper', srcId: 'lu' },
  { id: 'note', label: 'Toy test: L96, half sensors', x: 660, y: 560, note: true, theme: 'toy', type: 'Note' },
  { id: 'pathak', label: 'Pathak 2018 · Model-free prediction', x: 800, y: 210, ghost: true, theme: 'e2e', year: 2018, type: 'Paper', srcId: 'pathak' },
  { id: 'chatto', label: 'Chattopadhyay 2020 · L96 + ML', x: 830, y: 380, ghost: true, theme: 'toy', year: 2020, type: 'Paper', srcId: 'chatto' }
]
export const MAP_EDGES: [string, string, EdgeKind][] = [
  ['gc', 'wb', 'trail'], ['wb', 'aa', 'trail'], ['gc', 'blog', 'link'], ['gc', 'yt', 'link'], ['gc', 'pg', 'link'],
  ['aa', 'pg', 'link'], ['wb', 'era', 'link'], ['aa', 'lu', 'link'], ['note', 'lu', 'note'], ['note', 'l96', 'note'],
  ['aa', 'pathak', 'ghost'], ['lu', 'chatto', 'ghost']
]
export const SUGGESTION_REASON: Record<string, string> = {
  pathak: 'cited by 3 of your items',
  chatto: 'cited by Lu 2017 and 2 others'
}

// ---------------------------------------------------------------- trail (T.3 / O3)
export const TRAIL = [
  { label: 'Lam 2023', title: 'Lam 2023 · GraphCast', time: '09:40', how: 'start' },
  { label: 'Rasp 2024', title: 'Rasp 2024 · WeatherBench 2', time: '10:05', how: 'cited [45]' },
  { label: 'Allen 2025', title: 'Allen 2025 · Aardvark Weather', time: '11:02', how: 'search' }
]

// ---------------------------------------------------------------- library (P2)
export interface LibRow { id: string; t: string; authors: string; y?: number; type: ItemType; loc: string; s: Status; from?: string; usedIn: string[]; notes: number; added: string; key?: string; fromPhone?: boolean; home?: string; missing?: boolean }
export const LIB_ROWS: LibRow[] = [
  { id: 'gc', t: 'Learning skillful medium-range global weather forecasting', authors: 'Lam et al.', y: 2023, type: 'Paper', loc: '…\\papers\\lam2023graphcast.pdf', s: 'key', usedIn: ['PhD thesis', 'Weekend · Koopman'], notes: 2, added: '27 Nov', key: 'lam2023graphcast' },
  { id: 'wb', t: 'WeatherBench 2', authors: 'Rasp et al.', y: 2024, type: 'Paper', loc: '…\\papers\\rasp2024weatherbench.pdf', s: 'read', from: 'Lam 2023', usedIn: ['PhD thesis'], notes: 1, added: '27 Nov', key: 'rasp2024weatherbench' },
  { id: 'blog', t: 'GraphCast: AI model for faster and more accurate global weather forecasting', authors: 'Google DeepMind', y: 2023, type: 'Web', loc: 'deepmind.google', s: 'read', from: 'Lam 2023', usedIn: ['PhD thesis'], notes: 0, added: '28 Nov' },
  { id: 'yt', t: 'CMCC Lectures · Remi Lam · GraphCast', authors: 'CMCC', y: 2024, type: 'Video', loc: 'youtube.com', s: 'read', from: 'Lam 2023', usedIn: ['PhD thesis'], notes: 1, added: '28 Nov' },
  { id: 'aa', t: 'End-to-end data-driven weather prediction', authors: 'Allen et al.', y: 2025, type: 'Paper', loc: '…\\papers\\allen2025aardvark.pdf', s: 'key', from: 'WeatherBench 2', usedIn: ['PhD thesis'], notes: 3, added: '28 Nov', key: 'allen2025aardvark' },
  { id: 'repo', t: 'google-deepmind/graphcast', authors: 'Google DeepMind', type: 'Repo', loc: 'github.com', s: 'unread', from: 'Lam 2023', usedIn: ['PhD thesis'], notes: 0, added: '28 Nov' },
  { id: 'lu', t: 'Reservoir observers', authors: 'Lu et al.', y: 2017, type: 'Paper', loc: '…\\papers\\lu2017reservoir.pdf', s: 'key', from: 'Claude chat', usedIn: ['PhD thesis'], notes: 1, added: '29 Nov', key: 'lu2017reservoir' },
  { id: 'era', t: 'The ERA5 global reanalysis', authors: 'Hersbach et al.', y: 2020, type: 'Local PDF', loc: '…\\papers\\hersbach2020era5.pdf', s: 'reading', from: 'Lam 2023', usedIn: ['PhD thesis'], notes: 0, added: '29 Nov', key: 'hersbach2020era5' },
  { id: 'pg', t: 'Accurate medium-range global weather forecasting with 3D neural networks', authors: 'Bi et al.', y: 2023, type: 'Paper', loc: '…\\papers\\bi2023pangu.pdf', s: 'unread', from: 'Lam 2023', usedIn: ['PhD thesis'], notes: 0, added: '28 Nov', key: 'bi2023pangu', missing: true },
  { id: 'ph1', t: 'Claude summary: ML weather, sparse obs', authors: 'Phone capture', type: 'Note', loc: 'inbox\\', s: 'unread', usedIn: ['PhD thesis'], notes: 0, added: '29 Nov', fromPhone: true },
  { id: 'sindy', t: 'Discovering governing equations from data (SINDy)', authors: 'Brunton et al.', y: 2016, type: 'Paper', loc: '…\\papers\\brunton2016sindy.pdf', s: 'read', usedIn: ['Weekend · Koopman', 'PhD thesis'], notes: 1, added: '15 Nov', key: 'brunton2016discovering', home: 'Weekend · Koopman' },
  { id: 'koop', t: 'Deep learning for universal linear embeddings of nonlinear dynamics', authors: 'Lusch et al.', y: 2018, type: 'Paper', loc: '…\\papers\\lusch2018deep.pdf', s: 'reading', usedIn: ['Weekend · Koopman'], notes: 0, added: '16 Nov', key: 'lusch2018deep', home: 'Weekend · Koopman' }
]

// ---------------------------------------------------------------- bibliography (P9)
export interface BibEntry { key: string; authors: string; year: number; title: string; venue: string; used?: string; type: 'article' | 'misc' | 'online'; url?: string; missing?: string }
export const BIB: BibEntry[] = [
  { key: 'lam2023graphcast', authors: 'Lam, R. and Sanchez-Gonzalez, A. and Willson, M. and others', year: 2023, title: 'Learning skillful medium-range global weather forecasting', venue: 'Science', used: 'ml-weather-sparse.html', type: 'article' },
  { key: 'allen2025aardvark', authors: 'Allen, A. and Markou, S. and Tebbutt, W. and others', year: 2025, title: 'End-to-end data-driven weather prediction', venue: 'Nature', used: 'ml-weather-sparse.html', type: 'article' },
  { key: 'rasp2024weatherbench', authors: 'Rasp, S. and Hoyer, S. and Merose, A. and others', year: 2024, title: 'WeatherBench 2: A benchmark for the next generation of data-driven global weather models', venue: 'Journal of Advances in Modeling Earth Systems', used: 'ml-weather-sparse.html', type: 'article' },
  { key: 'lu2017reservoir', authors: 'Lu, Z. and Pathak, J. and Hunt, B. and others', year: 2017, title: 'Reservoir observers: Model-free inference of unmeasured variables in chaotic systems', venue: 'Chaos', used: 'ml-weather-sparse.html', type: 'article' },
  { key: 'pathak2018model', authors: 'Pathak, J. and Hunt, B. and Girvan, M. and Lu, Z. and Ott, E.', year: 2018, title: 'Model-free prediction of large spatiotemporally chaotic systems from data', venue: 'Physical Review Letters', type: 'article' },
  { key: 'bi2023pangu', authors: 'Bi, K. and Xie, L. and Zhang, H. and others', year: 2023, title: 'Accurate medium-range global weather forecasting with 3D neural networks', venue: 'Nature', type: 'article' },
  { key: 'deepmind2023graphcastblog', authors: 'Lam, R.', year: 2023, title: 'GraphCast: AI model for faster and more accurate global weather forecasting', venue: 'Google DeepMind blog', type: 'online', url: 'https://deepmind.google/discover/blog/graphcast-ai-model-for-faster-and-more-accurate-global-weather-forecasting/', missing: 'urldate' }
]

// ---------------------------------------------------------------- outputs (P10)
export const SLIDES = [
  { kicker: 'LAB MEETING · 1 DEC', title: 'Can ML weather models work where stations are sparse?', big: true, sub: 'A one-day scan of the literature plus a toy test.', bullets: ['Two routes for ML weather forecasting', 'A toy test: Lorenz-96 with half the sensors', 'What to try next on real data'] },
  { kicker: 'TWO ROUTES', title: 'Most ML forecasters start from an analysis; Aardvark starts from observations', bullets: ['GraphCast and Pangu-Weather learn from ERA5 and run from an existing analysis, so they inherit its gaps [Lam 2023; Bi 2023]', 'Aardvark learns from raw observations end to end: global grids and local station forecasts [Allen 2025]', 'WeatherBench 2 is the shared yardstick for both [Rasp 2024]'], refs: 'Lam et al. 2023 · Bi et al. 2023 · Allen et al. 2025 · Rasp et al. 2024' },
  { kicker: 'TOY TEST · LORENZ-96, 40 VARIABLES', title: 'Half the sensors: a reservoir observer halves the error on the unseen ones', bullets: ['Local ESN forecasts stay valid for 2.3 ± 0.5 Lyapunov times (local quadratic: 1.1, persistence: 0.2)', 'Hidden variables from neighbours: RMSE 1.09 → 0.53 with an ESN observer'], img: true, refs: 'Method after Pathak et al. 2018 and Lu et al. 2017 · code: l96_sparse.py' },
  { kicker: 'NEXT + REFERENCES', title: 'Next: thin ERA5 to West African station density', bullets: ['Does end-to-end training beat analysis-based emulators when inputs are sparse?', 'Score with WeatherBench 2 metrics'], refList: ['Lam et al. (2023) Science · arXiv:2212.12794', 'Allen et al. (2025) Nature · doi:10.1038/s41586-025-08897-0', 'Rasp et al. (2024) JAMES · arXiv:2308.15560', 'Bi et al. (2023) Nature (Pangu-Weather)', 'Lu et al. (2017) Chaos 27', 'Pathak et al. (2018) Phys. Rev. Lett. 120', 'Lorenz (1996) ECMWF Seminar on Predictability', 'Google DeepMind blog, 14 Nov 2023 · CMCC lecture, youtu.be/lZlm1YSdQ9E'] }
] as const
export type Slide = (typeof SLIDES)[number]

export const OUTPUTS = [
  { id: 'deck', tag: 'WEB', c: '#5FD39A', t: 'ml-weather-sparse', s: '4 slides · cites 8 · from thread “ML weather, sparse obs”', kind: 'Web' },
  { id: 'tex', tag: 'TEX', c: '#7FB8FF', t: 'lab-report.tex', s: 'Overleaf · cites 3', kind: 'LaTeX' },
  { id: 'md', tag: 'MD', c: '#B59CFF', t: 'toy-test-l96.md', s: 'from note · cites 2', kind: 'Markdown' },
  { id: 'pdf', tag: 'PDF', c: '#E58B6B', t: 'reading-notes-week48.pdf', s: 'built 28 Nov', kind: 'PDF' },
  { id: 'code', tag: 'CODE', c: '#E58B6B', t: 'l96-sparse/', s: 'D:\\mille-x\\phd-thesis · 4 files', kind: 'Code' }
]

// ---------------------------------------------------------------- code (P6)
export const CODE_FILES: Record<string, string> = {
  'l96_sparse.py': l96Code,
  'plot.py': plotCode,
  'results.json': resultsJson,
  'CONTEXT.md': '# Context from mille-X\n\n## Trail\nLam 2023 › Rasp 2024 › Allen 2025\n\n## Items\n- Allen 2025 · Aardvark Weather\n  …\\papers\\allen2025aardvark.pdf\n  3 highlights\n\n## Clips\n> ingests raw observations and outputs global gridded forecasts and local station forecasts\n\n## Note\nToy test: L96, half sensors\n'
}
export const SNIPPETS = ['rk4_step.py', 'era5_download.sh', 'plot_style.mplstyle', 'bibtex_clean.py']
export const REPOS = ['google-deepmind/graphcast', 'google-research/weatherbench2', 'ourobouros/lorenz96']

// ---------------------------------------------------------------- notes (P5)
export const NOTES = [
  { id: 'toy', title: 'Toy test: L96, half sensors', kind: 'Thread', updated: '12:40' },
  { id: 'aard', title: 'Aardvark reading notes', kind: 'Item', updated: '11:31' },
  { id: 'gc', title: 'GraphCast reading notes', kind: 'Item', updated: '10:12' },
  { id: 'daily', title: 'Daily · 29 Nov', kind: 'Daily', updated: '09:05' },
  { id: 'ink1', title: 'Ink · Aardvark p.1', kind: 'Ink', updated: '11:48' },
  { id: 'free', title: 'Questions for supervisor', kind: 'Free', updated: 'yesterday' }
]

// ---------------------------------------------------------------- claude (P8)
export const CLAUDE_Q = 'Is there a cheap toy experiment to test whether a learned model can infer weather variables that aren’t observed?'
export const CLAUDE_A =
  'Try Lorenz-96 with 40 variables, a standard toy model of the atmosphere. Observe only every other variable and train a reservoir computer to infer the hidden ones (a ‘reservoir observer’, Lu et al. 2017); compare it with averaging the two neighbours. For forecasting, compare persistence, a linear model and local echo state networks (Pathak et al. 2018), scored by valid prediction time in Lyapunov times.'
export const CONTEXT_ITEMS = [
  { label: 'Current trail · Lam 2023 › Rasp 2024 › Allen 2025', on: true },
  { label: 'Selected item · Allen 2025 (PDF path + 3 highlights)', on: true },
  { label: 'Clip · ‘ingests raw observations…’', on: true },
  { label: 'Note · Toy test: L96, half sensors', on: true },
  { label: 'claude.ai reply · toy test for sparse sensors', on: false }
]

// ---------------------------------------------------------------- write (P7)
export const TEX = `\\documentclass{article}
\\usepackage[numbers]{natbib}
\\begin{document}

\\section{Related work}

Global ML emulators such as GraphCast
~\\cite{lam2023graphcast} are trained on ERA5
and start from an analysis. End-to-end
systems learn from raw observations
~\\cite{allen2025aardvark}.

\\bibliography{references}
\\end{document}`

// ---------------------------------------------------------------- projects (PR)
export interface Project { id: string; name: string; size: 'Big' | 'Small'; items: number; repos: number; codeOnly?: boolean; slug: string }
export const PROJECTS: Project[] = [
  { id: 'phd', name: 'PhD · ML weather', size: 'Big', items: 42, repos: 2, slug: 'phd-thesis' },
  { id: 'millex', name: 'mille-X (the app itself)', size: 'Big', items: 0, repos: 1, codeOnly: true, slug: 'mille-x' },
  { id: 'koopman', name: 'Weekend · Koopman operators', size: 'Small', items: 9, repos: 0, slug: 'weekend-koopman' },
  { id: 'sourdough', name: 'Weekend · Sourdough models', size: 'Small', items: 5, repos: 0, slug: 'weekend-sourdough' }
]

// ---------------------------------------------------------------- devices (T.5 / DS)
export interface Device { id: 'ipad' | 'phone'; name: string; state: 'connected' | 'syncing' | 'offline'; detail: string; queued: number }
export const DEVICES: Device[] = [
  { id: 'ipad', name: 'iPad Pro', state: 'connected', detail: 'Synced 2 s ago · 4 papers stored offline', queued: 0 },
  { id: 'phone', name: 'iPhone', state: 'offline', detail: 'Offline · last seen 08:12 · 3 captures queued on the phone', queued: 3 }
]

export const INBOX = [
  { tag: 'PHONE', text: 'Claude summary: ML weather, sparse obs', time: '08:12' },
  { tag: 'LINK', text: 'LinkedIn post · weather ML', time: '08:20' },
  { tag: 'INK', text: 'iPad · ink page “try thinned ERA5?”', time: '11:48' }
]
