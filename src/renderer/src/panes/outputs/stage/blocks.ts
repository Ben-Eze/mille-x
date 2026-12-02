// P10.6.3 · Insert library: building blocks for a talk (HTML the canvas drops at the centre of the view, inside the
// frame there). They use theme variables, so a talk's theme restyles them.

export interface Block {
  id: string
  title: string
  hint: string
  w: number
  h?: number
  html: string
  edit?: boolean
}

export const BLOCKS: Block[] = [
  { id: 'title', title: 'Title', hint: 'huge type', w: 1400, edit: true, html: `<h1 class="el" style="margin:0;font:700 128px/1.02 var(--display,system-ui);letter-spacing:-.02em">A headline</h1>` },
  { id: 'text', title: 'Text', hint: 'a paragraph', w: 900, edit: true, html: `<div class="el" style="font-size:40px;line-height:1.4">Some text</div>` },
  { id: 'kicker', title: 'Kicker', hint: 'small caps label', w: 900, edit: true, html: `<div class="el" style="font:700 24px var(--text,system-ui);letter-spacing:.22em;text-transform:uppercase;color:var(--accent)">Section</div>` },
  {
    id: 'number',
    title: 'Big number',
    hint: 'counts up when shown',
    w: 700,
    edit: true,
    html: `<div class="el" data-fx="count" style="font:800 220px/1 var(--display,system-ui);color:var(--accent);font-variant-numeric:tabular-nums">2.3×</div>`
  },
  {
    id: 'bullets',
    title: 'Points, one by one',
    hint: 'stagger',
    w: 1100,
    edit: true,
    html: `<ul class="el" data-fx="stagger" style="margin:0;padding-left:1.1em;font-size:46px;line-height:1.5"><li>First point</li><li>Second point</li><li>Third point</li></ul>`
  },
  {
    id: 'quote',
    title: 'Quote',
    hint: 'with attribution',
    w: 1300,
    edit: true,
    html: `<figure class="el" style="margin:0;font:italic 400 64px/1.25 Georgia,serif"><blockquote style="margin:0">“The words worth remembering.”</blockquote><figcaption style="font:600 26px var(--text,system-ui);font-style:normal;margin-top:24px;color:var(--muted)">— Someone</figcaption></figure>`
  },
  {
    id: 'callout',
    title: 'Hand-drawn circle',
    hint: 'draws itself',
    w: 520,
    h: 300,
    html: `<svg class="el" data-fx="draw" viewBox="0 0 520 300" style="overflow:visible"><path d="M260 18C120 10 18 70 22 150s120 132 250 128 230-60 226-140S360 30 240 40" fill="none" stroke="var(--accent,#ff5a36)" stroke-width="7" stroke-linecap="round"/></svg>`
  },
  {
    id: 'arrow',
    title: 'Arrow',
    hint: 'draws itself',
    w: 420,
    h: 160,
    html: `<svg class="el" data-fx="draw" viewBox="0 0 420 160" style="overflow:visible"><path d="M10 140C120 150 260 120 380 30" fill="none" stroke="var(--accent,#ff5a36)" stroke-width="7" stroke-linecap="round"/><path d="M330 28l52 0l-14 50" fill="none" stroke="var(--accent,#ff5a36)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  },
  {
    id: 'equation',
    title: 'Equation',
    hint: 'MathML',
    w: 1100,
    html: `<div class="el" style="font:56px Cambria,'Cambria Math',serif"><math display="block"><mfrac><mrow><mi>d</mi><msub><mi>x</mi><mi>i</mi></msub></mrow><mrow><mi>d</mi><mi>t</mi></mrow></mfrac><mo>=</mo><mo>(</mo><msub><mi>x</mi><mrow><mi>i</mi><mo>+</mo><mn>1</mn></mrow></msub><mo>−</mo><msub><mi>x</mi><mrow><mi>i</mi><mo>−</mo><mn>2</mn></mrow></msub><mo>)</mo><msub><mi>x</mi><mrow><mi>i</mi><mo>−</mo><mn>1</mn></mrow></msub><mo>−</mo><msub><mi>x</mi><mi>i</mi></msub><mo>+</mo><mi>F</mi></math></div>`
  },
  {
    id: 'code',
    title: 'Code',
    hint: 'monospace panel',
    w: 1200,
    edit: true,
    html: `<pre class="el" style="margin:0;padding:40px 48px;border-radius:20px;background:rgba(255,255,255,.05);font:32px/1.5 var(--mono,Consolas,monospace);white-space:pre-wrap">def forecast(x):\n    return model(x)</pre>`
  },
  {
    id: 'chart',
    title: 'Chart from numbers',
    hint: 'bars that grow (mx-chart)',
    w: 1300,
    h: 700,
    html: `<mx-chart class="el" type="bar" data-fx="reveal" data='{"labels":["A","B","C","D"],"values":[0.23,0.19,1.13,2.3],"errors":[0.05,0.05,0.33,0.51],"unit":"","highlight":3}'></mx-chart>`
  },
  {
    id: 'embed',
    title: 'Web page / demo',
    hint: 'live iframe',
    w: 1600,
    h: 900,
    html: `<iframe class="el" src="about:blank" style="border:0;border-radius:16px;background:#fff"></iframe>`
  },
  {
    id: 'card',
    title: 'Card',
    hint: 'panel with heading',
    w: 900,
    h: 700,
    edit: true,
    html: `<div class="el" style="background:rgba(255,255,255,.05);border-radius:28px;padding:56px;box-sizing:border-box"><h2 style="font:700 64px/1.05 var(--display,system-ui);margin:0 0 20px">Heading</h2><p style="font-size:34px;line-height:1.4;margin:0;opacity:.75">Details that the camera can zoom into.</p></div>`
  }
]
