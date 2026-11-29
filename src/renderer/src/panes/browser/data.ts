import { BLOG, SRC, YT } from '@/mock/world'

export type PageKind = 'arxiv' | 'blog' | 'youtube' | 'github' | 'search' | 'site'

export interface Tab {
  t: string
  url: string
  site: string
  kind: PageKind
  from?: string
  status: { text: string; tone: 'ok' | 'warn' }
  src?: string
}

export interface Group {
  name: string
  c: string
  tabs: Tab[]
}

export const BROWSER_GROUPS: Group[] = [
  {
    name: 'GraphCast trail', c: '#7FB8FF',
    tabs: [
      { t: 'arXiv · GraphCast', url: `arxiv.org/abs/${SRC.graphcast.arxiv}`, site: 'arxiv.org', kind: 'arxiv', src: 'graphcast', status: { text: 'In library · key', tone: 'ok' } },
      { t: 'DeepMind blog · GraphCast', url: BLOG.url, site: 'deepmind.google', kind: 'blog', from: 'Lam 2023', status: { text: 'In library', tone: 'ok' } },
      { t: 'CMCC lecture · Remi Lam', url: YT.url, site: 'youtube.com', kind: 'youtube', from: 'Lam 2023', status: { text: 'Video detected', tone: 'warn' } },
      { t: 'google-deepmind/graphcast', url: 'github.com/google-deepmind/graphcast', site: 'github.com', kind: 'github', from: 'Lam 2023', status: { text: 'Repository detected', tone: 'warn' } },
      { t: 'WeatherBench 2 · arXiv', url: `arxiv.org/abs/${SRC.wb2.arxiv}`, site: 'arxiv.org', kind: 'arxiv', src: 'wb2', from: 'Lam 2023', status: { text: 'In library', tone: 'ok' } }
    ]
  },
  {
    name: 'Aardvark', c: '#F2A541',
    tabs: [
      { t: 'arXiv · Aardvark Weather', url: `arxiv.org/abs/${SRC.aardvark.arxiv}`, site: 'arxiv.org', kind: 'arxiv', src: 'aardvark', from: 'Rasp 2024', status: { text: 'Paper detected (arXiv)', tone: 'warn' } },
      { t: 'Scholar · end-to-end weather', url: 'scholar.google.com/scholar?q=end-to-end+data-driven+weather', site: 'scholar.google.com', kind: 'search', from: 'Rasp 2024', status: { text: 'Not saved', tone: 'warn' } },
      { t: 'WeatherBench 2 · scorecards', url: 'sites.research.google/weatherbench', site: 'sites.research.google', kind: 'site', from: 'Rasp 2024', status: { text: 'Not saved', tone: 'warn' } }
    ]
  },
  {
    name: 'Toy models', c: '#B59CFF',
    tabs: [
      { t: 'Lorenz 96 model · Wikipedia', url: 'en.wikipedia.org/wiki/Lorenz_96_model', site: 'wikipedia.org', kind: 'site', from: 'Claude chat', status: { text: 'Not saved', tone: 'warn' } },
      { t: 'LinkedIn · weather ML post', url: 'linkedin.com/posts/weather-ml', site: 'linkedin.com', kind: 'site', from: 'Phone capture', status: { text: 'In library', tone: 'ok' } }
    ]
  }
]

export const SEARCH_RESULTS = [
  { t: 'End-to-end data-driven weather prediction', u: 'nature.com › articles › s41586-025-08897-0', d: 'Allen, Markou, Tebbutt, … Turner · Nature 2025 · Aardvark Weather ingests raw observations…', hot: true },
  { t: 'Aardvark Weather: end-to-end data-driven weather forecasting', u: 'arxiv.org › abs › 2404.00411', d: 'Vaughan et al. 2024 · arXiv preprint (v1)' },
  { t: 'FuXi-DA: a generalized deep learning data assimilation framework', u: 'arxiv.org › abs › 2404.08522', d: 'Xu et al. 2024 · assimilating satellite observations' },
  { t: 'GenCast: diffusion-based ensemble forecasting', u: 'nature.com › articles › s41586-024-08252-9', d: 'Price et al. 2024 · Nature' }
]
