# CLAUDE.md · mille-X

You are building **mille-X**, a desktop research environment for its author, a researcher. This file is your standing context. The full design is in `docs/`; read it before writing code.

## Status

**Working app (29 Nov 2026).** Phases 0–10 are implemented in a first version on real files (see README *What
works* / *Not yet*). Main-process modules: `data.ts` (research-root store), `ingest.ts`, `views.ts` (web views),
`terminals.ts` (node-pty), `outputs.ts`, `server.ts` (companion sync on port 4321). Test without touching real data:
`npx electron . --sandbox` / `--selftest`; add `--hidden` for automated runs (`src/main/quiet.ts`: the window is
invisible, click-through and never takes focus; links, files and the text clipboard are stood in for, so tests never
disturb the user); `npm run shots -- --sandbox --only=A2 --shot-delay=4000` screenshots a
scene (native web views don't appear in screenshots). `npm test` runs unit tests.

Defaults chosen for open questions so far: Q2 side columns auto (live ≥1600px, chips below, thin strip when split
on small screens; the user's laptop is 1280×800 CSS px); Q6 map opens Around the paper you're reading and Q7 other apps' copies are never caught (both answered by D29);
Q8 dark; Q11 tab groups by opener ("Trail"). Leader `o` = project (the spec's `p` is already "pane…").

## Read first

| File | What |
| --- | --- |
| `docs/03-brief-and-decisions.md` | Why: north star, every requirement, every decision (D1–D26), open questions |
| `docs/01-interface.md` | What it looks like: every region, pane, control and shortcut, by spec ID |
| `docs/02-features-and-integrations.md` | How: architecture, data on disk, each feature's behaviour, phases, acceptance criteria |
| `mille-x-handoff/design/screens/` (local archive, untracked) | Reference frames from the demo videos (dark IDE-like look, layout, components) |
| `design/mockup-canvas/` | Source of the 15 mockup artboards + 3 shared components (`.dc.html` = annotated HTML/CSS; needs the canvas runtime to render, so read it as markup). Live mockup: https://claude.ai/artifact/Swku9FNPhqF3oQpwzGFodT |
| `design/html-renderer/shell-renderer.html` | A working HTML/CSS renderer of the whole shell: call `window.render(state)`. Closest thing to a front end; reuse its CSS and structure |
| `mille-x-handoff/demo-videos/videos/` (local archive, untracked) | 21 feature stories + 1 long start-to-finish story (mp4) |
| `mille-x-handoff/demo-videos/renderer/*.py` (ported to `src/renderer/src/mock/`) | State fixtures for every screen in the videos: reuse as mock data |
| `mille-x-handoff/experiments/l96-sparse/` | Real Lorenz-96 experiment used in the long story (not part of the app) |

Spec doc (living version, may receive comments): https://claude.ai/artifact/KZkqqsr7LxyAPrhVXUkS1w.
Predecessor project for reference only: BibWeb, the author's earlier project (abandoned; don't port its code blindly).

## Non-negotiables

1. **North star:** the user actually uses this while researching; everything integrates into one experience. If a flow
   forces the user out of mille-X or into copy-paste, it's wrong.
2. **Free on Windows.** Windows first; open-source dependencies only.
3. **Claude via subscription only.** Claude Code = the `claude` CLI in an embedded terminal (node-pty + xterm.js);
   claude.ai = embedded web view. **Never** add Anthropic API or Agent SDK calls or API keys.
4. **Files are the source of truth, one copy.** Research root in OneDrive
   (`…\OneDrive\mille-x\`: `papers\`, `web\`, `inbox\`, `projects\<slug>\`), code root
   `D:\mille-x\` (git, never OneDrive). Both chosen on first run. The SQLite index is a **local per-machine cache**
   rebuilt from plain files; never put a live database in OneDrive. Write JSON atomically.
5. **Layout rules:** focus area in the centre; side columns of stacked, shrinking panes; **no overlapping windows,
   no perspective**; split in one gesture; cutouts only on native panes; tab groups, never long tab rows; F11 focus
   mode.
6. **Keyboard first:** every action is a registered command with a key; palette, leader menu, cheat sheet and hints
   are generated from the registry.
7. **Spec IDs everywhere:** every component carries its ID (`data-spec-id="P4.5"`) and a build-time component →
   file map exists, for the developer panel (DV). Use IDs in names and commit messages.
8. **Self-editing safely:** stable build for research, Dev build (this repo, hot reload) for changes; promote with
   one command; back up the index before schema changes.

## Stack (proposed; confirm with the user if you want to deviate)

Electron + TypeScript; React (or Solid) + Vite; WebContentsView (persistent partition) for Browser/Overleaf/claude.ai;
PDF.js; Monaco; CodeMirror 6 or TipTap for notes; KaTeX; xterm.js + node-pty; better-sqlite3 (FTS5); chokidar;
Fastify (HTTPS) for companion PWAs; Tailscale for the secure address (fallback mkcert); citeproc-js; electron-builder.

## Branches

- **Every change goes on a branch, never straight onto `main`.** Before the first edit, `git switch -c <type>/<name>`
  (`feat/…`, `fix/…`, `docs/…`, `chore/…`; spec IDs welcome, e.g. `feat/p5-notes-images`). One branch per request or
  topic. Commit there.
- Merge into `main` (`git merge --no-ff <branch>`) only when the user asks; push only when asked.
- Enforced by `.claude/hooks/require-branch.mjs` (PreToolUse): file edits and `git commit` on `main` are refused.
  Merging, pushing and resolving a merge in progress on `main` are allowed.

## Working with the user

- **Tell the user in mille-X when something is ready** (DV.6): when a feature or fix is committed on its branch and
  ready to merge/build, when a build is installed, or when you are blocked on their answer, run
  `node scripts/notify.mjs "Feature implemented: <what>, ready to merge/build"` (one short line; `--to=dev` /
  `--to=sandbox` for those builds). They keep VS Code closed while you work and rely on this.
- **Add `--merge`** to that notification when merging and building is the natural next step (committed, tested, on
  its feature branch): the card gets a Merge & build button and mille-X does it itself (merge into main where it is
  checked out, typecheck, `promote`), then offers Restart. Leave it off when you want the user to look first.
- **Never ask the user to close mille-X to build.** `npm run promote` while stable is open stages the build
  (`mille-X.next`) and stable shows "Update ready" [Restart]; restarting or closing it swaps the new version in.

- The user sends reports from the developer panel (`.millex/dev/reports/*.md` + screenshot) once DV exists: they contain
  the screen, spec IDs, source files, recent actions and errors. Start from the report.
- Unanswered open questions (Q2, Q4–Q11 in `docs/03`): build the default, keep it easy to change, and list what you
  assumed.
- Keep `docs/` in sync when the design changes; the spec IDs are the contract between docs, mockup and code.
