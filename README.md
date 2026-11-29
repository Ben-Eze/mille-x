# mille-X

A desktop research environment: papers, web pages, videos, notes, code, LaTeX and Claude in one keyboard-first
workspace, with a research map that builds itself from the rabbit holes you follow.

> **Status: UI prototype.** The whole interface exists with mock data (Phases 0–1 in
> [docs/02-features-and-integrations.md](docs/02-features-and-integrations.md)), plus the iPad and phone companions.
> Most buttons are placeholders; real features (PDFs, web views, the Claude terminal, sync) come next.

## Run it

Requires Node 20+ on Windows (macOS should work but isn't tested yet).

```sh
npm install
npm run dev          # desktop app (Electron) with hot reload
npm run dev:web      # the same UI in a browser at http://localhost:5174 (no Electron features)
npm run typecheck
npm run build        # production bundle into out/
npm run shots        # screenshot every scene into shots/1280x800/ for review
```

**Try the companions on your phone or iPad:** run `npm run dev:web`, then open
`http://<your-laptop-ip>:5174/companion.html` on a device on the same Wi-Fi (Windows may ask to allow Node through
the firewall). Inside the desktop app, Ctrl+K → "Preview iPad + phone companions" opens both in device frames.

## Getting around the prototype

| Key | What |
| --- | --- |
| Ctrl+K | Palette. Type **scene** to jump to any mockup screen (A1–A20) |
| Ctrl+/ | Cheat sheet (generated from the command registry) |
| Ctrl+Space | Leader menu |
| Alt+1…0 | Open a pane · Alt+Shift+1…0 beside |
| Ctrl+← / → | Cycle panes through the focus |
| Ctrl+Alt+L | Layout presets · drag a pane header or side card into the focus to snap it |
| F11 | Focus mode |
| Ctrl+\\ | Side columns: auto / full / chips / strip / hidden |
| Ctrl+Shift+D | Developer panel (logs, spec IDs, report to Claude) · Ctrl+Alt+R reports the current screen |

## Where things are

| Path | What |
| --- | --- |
| `docs/01-interface.md` | UI spec. Every region has a **spec ID** (T.1, P4.5, …) used in code as `data-spec-id` |
| `docs/02-features-and-integrations.md` | Architecture, data on disk, phases, acceptance criteria |
| `docs/03-brief-and-decisions.md` | Why: requirements, decisions D1–D26, open questions |
| `design/` | Mockup sources (`.dc.html`) and the HTML renderer the demo videos were made with |
| `src/main/` | Electron main process: window, config (storage roots), logger, global shortcuts, reports |
| `src/preload/` | The typed bridge exposed to the UI as `window.millex` (types in `src/shared/api.ts`) |
| `src/renderer/src/shell/` | Top bar (T), rail (L), stage + layouts (ST, ST.4), shelf (SH) |
| `src/renderer/src/panes/` | P1–P10, one folder each |
| `src/renderer/src/overlays/` | O1–O8 and the panels (devices, settings, projects) |
| `src/renderer/src/commands/` | Command registry and default keys (K) |
| `src/renderer/src/state/` | Store and the pure layout model (`layout.ts`) |
| `src/renderer/src/mock/` | Mock research world and scenes |
| `src/renderer/src/dev/` | Developer panel (DV) |
| `src/renderer/src/companion/` | iPad (D1) and phone (D2) companion web app |

## Conventions

- **Spec IDs everywhere.** Components carry `data-spec-id="P4.5"`; a build-time map (`virtual:spec-map`) links
  IDs to source lines for developer-panel reports. Use IDs in commit messages (`P4.5: …`).
- **Keyboard first.** Every action is a command in `src/renderer/src/commands/`; the palette, leader menu and
  cheat sheet are generated from that registry, so add the command rather than a bare click handler.
- **Branches:** `feat/<phase-or-area>` off `main`; merge with `--no-ff` once usable.
- **No Anthropic API calls.** Claude is used through the `claude` CLI and claude.ai only.
