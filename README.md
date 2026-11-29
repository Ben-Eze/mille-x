# mille-X

A desktop research environment: papers, web pages, videos, notes, code, LaTeX and Claude in one keyboard-first
workspace, with a research map that builds itself from the rabbit holes you follow.

> **Status: UI prototype.** The interface is being built first with mock data (Phase 0–1 in
> [docs/02-features-and-integrations.md](docs/02-features-and-integrations.md)). Most buttons show placeholders.

## Run it

Requires Node 20+ on Windows (macOS should work but isn't tested yet).

```sh
npm install
npm run dev          # desktop app (Electron) with hot reload
npm run dev:web      # the same UI in a browser at http://localhost:5173 (no Electron features)
                     # companions: http://localhost:5173/companion.html (open on a phone/iPad on the same Wi-Fi)
npm run typecheck
npm run build        # production bundle into out/
```

## Where things are

| Path | What |
| --- | --- |
| `docs/01-interface.md` | UI spec. Every region has a **spec ID** (T.1, P4.5, …) used in code as `data-spec-id` |
| `docs/02-features-and-integrations.md` | Architecture, data on disk, phases, acceptance criteria |
| `docs/03-brief-and-decisions.md` | Why: requirements, decisions D1–D26, open questions |
| `design/` | Mockup sources (`.dc.html`) and the HTML renderer the demo videos were made with |
| `src/main/` | Electron main process: window, config (storage roots), logger, global shortcuts |
| `src/preload/` | The typed bridge exposed to the UI as `window.millex` |
| `src/renderer/src/` | The UI (React): `shell/`, `panes/`, `overlays/`, `dev/`, `commands/`, `mock/` |
| `src/renderer/src/companion/` | iPad and phone companion web app (D1, D2) |

## Conventions

- **Spec IDs everywhere.** Components carry `data-spec-id="P4.5"`; use IDs in commit messages (`P4.5: …`).
- **Keyboard first.** Every action is a command in `src/renderer/src/commands/`; the palette (Ctrl+K), leader
  menu (Ctrl+Space) and cheat sheet (Ctrl+/) are generated from that registry.
- **Branches:** `feat/<phase-or-area>` off `main`; merge with `--no-ff` once usable.
- **No Anthropic API calls.** Claude is used through the `claude` CLI and claude.ai only.
