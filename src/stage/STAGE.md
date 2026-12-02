# Stage talk (made in mille-X) · format guide

This folder is a **talk**: `index.html` is the whole thing, plain HTML/CSS/JS. mille-X shows it in its Stage editor;
any browser can present it (open `index.html`). `stage.js` is the player; mille-X replaces it on open, so never edit
it. Put images and media in `assets/`. Read this whole file before editing.

## The idea

A talk is not a stack of slides. It is three things kept apart:

- **World**: one big canvas where everything lives, arranged by meaning. Near = related; small/deep = detail.
- **Path**: the order the audience sees things in: a list of **beats**. A beat = a camera position + a state of the world.
  Beat numbers are decimals: insert `2.5` between `2` and `3`, `2.25` between `2` and `2.5`. Whole numbers are
  "scenes"; decimals are builds inside them.
- **Script**: what the speaker says at each beat (`say`). It drives the timing (150 words a minute), the presenter
  view and Read mode (the talk as an article).

Moving between beats is an interpolation: the camera flies (zooms out, travels, zooms in), and any CSS that changes
animates. So you design *states*, not animations.

## Skeleton

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="mx-format" content="stage/1">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Talk title</title>
<style id="mx-theme">
:root{--bg:#0d0f12;--ink:#f1ede4;--muted:#8a8f98;--accent:#ff5a36;--display:'Segoe UI Variable Display','Segoe UI',system-ui,sans-serif;--text:'Segoe UI',system-ui,sans-serif;--mono:'Cascadia Code',Consolas,monospace}
body{font-family:var(--text);color:var(--ink)}
</style>
<style>
/* the talk's own CSS: classes for states, layouts, typography */
</style>
</head>
<body>
<div id="world">
  <section class="frame" id="f-open" data-label="Opening" style="left:0px;top:0px;width:1920px;height:1080px;background:#0d0f12">
    <h1 class="el" id="t-title" style="left:160px;top:380px;width:1600px;font-size:120px">The title</h1>
    <p class="el" id="t-sub" data-in="1.5" data-fx="rise" style="left:160px;top:560px;width:1400px;font-size:40px">Appears at beat 1.5</p>
  </section>
</div>
<script type="application/json" id="mx-path">
{
  "title": "Talk title",
  "target": 900,
  "beats": [
    {"n":"1","view":"f-open","say":"What I say while this is on screen."},
    {"n":"1.5","say":"Builds: no view, so the camera stays where it was."}
  ],
  "cuts": {
    "Short": ["1","1.5"]
  }
}
</script>
<script src="stage.js"></script>
<script>
/* the talk's own live code (optional) */
</script>
</body>
</html>
```

## World

- `#world` is the canvas, in px. Its children are **frames** (`<section class="frame">`) or loose elements.
- A **frame** is a named region (`data-label`), any size, anywhere: 1920×1080 is a screen, but a frame can be a tall
  scroll, a huge poster, a tiny detail. Position with inline `left/top/width/height`. `data-rot="-8"` tilts it (the
  camera tilts with it, so it reads upright when viewed).
- **Elements**: anything inside frames. Give each one you want to address an `id` (unique, readable: `t-title`,
  `fig-errors`) and `class="el"` for absolute positioning (`left/top/width/height` in px, relative to the frame). Inside
  an `.el` use any layout (flex, grid, SVG, canvas).
- Keep ids stable: beats refer to them.

## Path (`<script type="application/json" id="mx-path">`)

One beat per line. Fields:

| field | meaning |
| --- | --- |
| `n` | the beat number, a string: `"3"`, `"3.2"`, `"3.25"`. Order = numeric value |
| `view` | where the camera looks: a frame/element id, `[x,y,w,h]` in world px, or `"all"`. Omit to keep the previous camera |
| `pad` | margin around the view (fraction, e.g. `0.1`); frames default 0, elements 0.06 |
| `rot` | camera tilt in degrees |
| `t` | transition into this beat: `fly` (default when the view changes: zoom-out-travel-zoom-in), `glide` (straight), `cut`, `dip` (through the background colour), `whip` (fast, motion-blurred) |
| `ms` | transition length |
| `set` | classes to change, held from this beat on: `{"fig":"+big -faded","t-1":"+hot"}` |
| `css` | inline styles, held from this beat on: `{"bar-3":"height:420px;background:var(--accent)"}` |
| `dim` | `true`: dim every `[data-dim]` element except the one being viewed (spotlight). `false` turns it off |
| `say` | the script for this beat. Plain text; blank line = paragraph; `**bold**`, `*italic*` |
| `label` | a short name shown in the overview and jump list |
| `dur` | planned seconds (otherwise from `say`) |
| `auto` | seconds after which it advances by itself |

`"title"`, `"subtitle"`, `"target"` (planned length in seconds) and `"cut"` (the default cut) sit at the top level.

**Cuts** are alternative paths through the same world: `"cuts": {"5 min": ["1","2","4","7"]}`. "Full" (every beat)
always exists. A presenter can **detour** to any beat (overview, `/`, number+Enter) and `Backspace` returns.

State at a beat = the document + the `set`/`css` of every earlier beat on the path + lifetimes. Going backwards
works automatically.

## Lifetimes and effects (on elements)

- `data-in="2.3"`: hidden before beat 2.3. `data-out="4"`: gone from beat 4. Either may be omitted.
- `data-fx`: how it appears/disappears: `fade` (default), `rise`, `drop`, `left`, `right`, `scale`, `pop`, `blur`,
  `wipe` (left to right), `reveal` (bottom up), `draw` (SVG strokes draw themselves), `type` (typewriter),
  `count` (numbers count up), `stagger` (children one after another: combine, e.g. `"stagger"`).
  Combine: `data-fx="rise blur"`.
- `data-dim` marks elements that the `dim` spotlight fades.
- `data-morph="key"`: **magic move across places**. When the camera moves from one frame (or element) to another, an
  element in the old view and one in the new view with the same key fly from one to the other with the camera. Use
  it to carry a figure, a word or a number from one scene into the next.
- `data-lod="0.6"`: **semantic zoom**. Shown only when the camera is close enough (screen px per world px ≥ 0.6), so
  detail appears as you zoom in; `data-lod="-0.2"` shows it only when far out (labels for the big picture). A
  1920×1080 frame filling the screen is about 0.67 on a 1280-px-wide window and 1.0 on a 1920 one.
- `data-go="5.2"` on anything makes it a link: clicking it while presenting detours to beat 5.2 (⌫ returns);
  `data-go="back"` returns. For choose-your-path talks, Q&A menus, appendix links.
- Any CSS transition you define in your own classes animates when a beat `set`s that class: define `.big{scale:1.6}`
  and `"set":{"fig":"+big"}` morphs it. Use `translate`, `scale`, `rotate` (individual properties), `opacity`, `filter`,
  `clip-path`, colours, `left/top/width/height`. The player already transitions these.

## Live code

Anything HTML/JS runs: canvas simulations, sliders, charts drawn from data, iframes, video (`<video data-play>` plays
when shown). The player gives you `mx`:

```js
mx.on('beat', ({n, prev, dir, beat}) => { /* n = current beat */ })
mx.reached('3.5')          // true once the talk is at or past 3.5
document.getElementById('sim').addEventListener('mx-focus', start)  // the camera arrived at this element/frame
document.getElementById('sim').addEventListener('mx-blur', stop)
el.addEventListener('mx-enter', …) / 'mx-leave'                     // lifetime starts/ends
mx.mode  // 'present' | 'read' | 'presenter' | 'mirror' | 'thumb' | 'edit'
```

Rules for live code: draw at the element's own pixel size (it's scaled by the camera); start animations on
`mx-focus`/`mx-enter` and stop them on blur/leave; never take keyboard keys the player uses (arrows, space, letters)
unless the element has `data-keys`; make it render something sensible immediately (thumbnails and Read mode use it).
Interactive controls (inputs, buttons) work while presenting.

## Images

`<img class="el" src="assets/fig.png">`. A figure in the project's code or research folder can be **live**:
`<img data-live="code:experiments/run3/fig.png" src="/@live/code/experiments/run3/fig.png">` updates when the file is
regenerated (mille-X does this when you drop a file). Export freezes it.

## Style

- Design for the camera: big type (a 1920×1080 frame wants 40–160 px text), generous space, one idea per view.
- Put words that the speaker *says* in `say`, not on screen. On screen: what words can't do (pictures, numbers, structure).
- Use the theme variables (`var(--accent)` …) so the whole talk can be restyled at once.
- Fonts: use what Windows has (Segoe UI Variable, Bahnschrift, Georgia, Cambria, Cascadia Code, Consolas) or put font
  files in `assets/` with `@font-face`. No network: talks must work offline.
- Maths: MathML (`<math>`) works natively.

## Keys while presenting

→ Space: next · ←: back · O: overview · / or G: go to · 2.5 Enter: jump · ⌫: return from detour · C: switch cut ·
P: presenter window · D: draw · L: laser · B: black · W: white · F: full screen · R: read mode · ?: help
