# Test plan · branch merges

A checklist for testing features after they were merged into `main` without being tried first. Tick the boxes in
VS Code or in mille-X Notes (it renders `- [ ]` as checkboxes). Newest merge round first.

---

## Round 1 · 30 Nov 2026 · nine branches merged into `main`

### Branch record

Merged into `main` in this order (`main` was `8498358`, now `5f04026`; pushed to origin). Each merge is a `--no-ff`
merge commit, so any one can be reverted on its own with `git revert -m 1 <merge>`.

| # | Branch | Spec | Branch tip | Merge commit | Conflicts resolved |
| --- | --- | --- | --- | --- | --- |
| 0 | `tools/try-branches` | Tools | `f7d8535` | (already on local `main`, now pushed) | none |
| 1 | `feat/browser-google-default` | P3.2 | `eb8fba6` | `25543c9` | none |
| 2 | `feat/editors` | P5.2, P6.2 | `1f93a20` | `3cbdd2a` | none |
| 3 | `feat/goodnotes` | P5.4, D1 | `9bfd9b6` | `04a0684` | none |
| 4 | `feat/https-companions` | DS.1, DS.3 | `e948ddf` | `d6cf204` | none |
| 5 | `feat/merge-projects` | PR.5 | `bb69117` | `80b4903` | `src/main/index.ts` (kept both registrations), README |
| 6 | `feat/phone-media` | D2.2, D2.3 | `2e53ff9` | `fd6fe5d` | **`Markdown.tsx`**: image syntax from phone-media combined with the new `$`/`$$` maths rules from editors; README |
| 7 | `feat/search` | D13 | `de5f15e` | `99dc88d` | `src/main/index.ts` (registrations + both selftest blocks), README |
| 8 | `feat/youtube-transcripts` | P3.5 | `fb1aaab` | `b914f29` | `ipc-data.ts` imports, `mock/scenes.ts` (kept B2 and E1/E2), README |
| 9 | `feat/app-icon` | T.0 | `b1f5fb2` | `30320c2` | `package.json` scripts (`icons` + `try`), window title keeps the "trying" label and gets the icon |

**Not merged:**
- `feat/code-vscode` (P6, VS Code in the Code pane): another agent is working on it in `c:\dev\mille-x-work` and has
  uncommitted work there. It branched from the old `main` (`8498358`), so it should merge `main` in before it is
  merged back. Expect small conflicts in `src/main/index.ts`, `server.ts`, `views.ts` and `Code.tsx` (the editors
  branch rewrote the Code pane).
- `feat/board` (P11 Board): next, not started.

**Older branches** (`feat/phase0-skeleton` … `feat/stable-build`, `chore/oss-prep`, `docs/status`, `feat/browser`,
`feat/claude-code`, `feat/companions-*`, `feat/data-ingest`, `feat/map-notes`, `feat/reader`, `feat/vscode`) were
already in `main` before this round. They and the nine above can be deleted whenever you like.

**Checked before merging into `main`:** `npm run typecheck` clean · `npm test` (refs, goodnotes) passes ·
`npx electron . --selftest` passes (ingest, outputs, project merge + undo restores every file exactly, full-text
search) · screenshots of the notes editor and palette search look right at 1280×800.

### How to test

Restart mille-X from `c:\dev\mille-x` (`npm run dev`); new packages are already installed. For anything risky to
your real data (project merge, GoodNotes), use `npx electron . --sandbox` first.

### 1 · Notes editor (P5.2, `feat/editors`)
- [ ] Open a note: it edits in place (CodeMirror), prose in a proportional font, headings bigger
- [ ] Type `- ` → bullet shows as •; indent with Tab → ◦, then ▪
- [ ] `- [ ] task` shows a checkbox; clicking it toggles `[x]` and strikes the text through
- [ ] Enter at the end of a list item continues the list; Enter on an empty item ends it
- [ ] Toolbar and keys: bullet Ctrl+Shift+8 · numbered Ctrl+Shift+7 · checklist Ctrl+Shift+9 · inline code Ctrl+E ·
      code block Ctrl+Shift+K · inline maths Ctrl+Shift+M · maths block Ctrl+Alt+M
- [ ] `$x^2$` renders with KaTeX; moving the cursor inside shows the source again
- [ ] `$$ \frac{a}{b} $$` on its own lines renders as a block; while editing it, a live preview shows underneath
- [ ] `costs $5 and $10` stays plain text (not maths)
- [ ] Fenced ```` ```python ```` block gets a code background and syntax colours (also js/ts/json)
- [ ] `@` → citation autocomplete from the library; `[[` → completes notes and items
- [ ] Ctrl+F searches inside the note; Ctrl+Z / Ctrl+Y undo/redo
- [ ] Preview toggle: same maths rules, nested lists, code fences with a language label, `+` bullets
- [ ] Notes still save (switch note and back, or check the `.md` file on disk)
- [ ] Shortcuts appear in tooltips and the cheat sheet (Ctrl+/)

### 2 · Code editor (P6.2, `feat/editors`)
- [ ] Code pane opens a file from the project's code folder with highlighting (Python, JS/TS, JSON)
- [ ] Always editable; Ctrl+S saves (check on disk)
- [ ] Select lines → **Clip lines** puts them on the shelf with file:line source
- [ ] Select lines → **VS Code at line** opens VS Code at that line
- [ ] Folding, bracket matching, Ctrl+F work

### 3 · Browser default search (P3.2, `feat/browser-google-default`)
- [ ] Typing words (not a URL) in the address bar searches Google web, not Scholar
- [ ] Start-page search box → Google
- [ ] Ctrl+T new tab opens google.com
- [ ] Scholar / Semantic Scholar shortcuts on the start page still go where they did

### 4 · YouTube transcripts (P3.5, `feat/youtube-transcripts`)
- [ ] Open a YouTube video with captions in the Browser: a transcript panel appears beside it
- [ ] The highlighted line follows playback
- [ ] Search box filters/jumps within the transcript
- [ ] Click a line → video seeks to that time
- [ ] **Clip moment** → shelf card with a timestamped link (`&t=…s`); clicking it opens the video at that second
- [ ] **Note at time** → appends to a note called `Video notes · <title>` with a link that opens the video at that time
- [ ] After saving the video to the library, `web\<item>\transcript.json` exists; reopening works offline
- [ ] A video without captions shows a sensible "no transcript" state (no error)

### 5 · Full-text search (D13, `feat/search`)
- [ ] First start builds the index in the background (it may take a minute with many PDFs); the app stays responsive
- [ ] Ctrl+K, type a word that's only inside a PDF's body → **Full text** group with highlighted snippets and page numbers
- [ ] Enter on a PDF hit → Reader opens at that page
- [ ] Hits also come from notes, clips, and your own highlights/annotations
- [ ] **This project / All projects** scope changes the results
- [ ] Add a new note with an unusual word → searchable within a few seconds
- [ ] Index file is in `%LOCALAPPDATA%\…\index.sqlite`, **not** in OneDrive
- [ ] Delete the index file, restart → it rebuilds

### 6 · Project merge (PR.5, `feat/merge-projects`) · try in `--sandbox` first
- [ ] Project switcher → on a Small project, **Merge into…** shows a preview of what moves
- [ ] After merging: the small project's items appear as one labelled theme on the big project's map
- [ ] Its notes and outputs are in the big project, prefixed `<small>--`
- [ ] Trails, clips, links and code folders carried over
- [ ] The small project is gone from the switcher and sits in `projects\_archived\`
- [ ] Switcher shows a **Merged** section with **Undo**; Undo restores both projects as they were
- [ ] Map **Move to theme** works per project (moving in one project doesn't move it in another)

### 7 · GoodNotes (P5.4, D1, `feat/goodnotes`) · try in `--sandbox` first
- [ ] Settings › Storage → choose the GoodNotes export folder
- [ ] Export an annotated paper from GoodNotes whose file name contains its citation key or title → it attaches
      to that paper; Reader shows an **Original / GoodNotes** toggle
- [ ] Export something unrelated → appears in the Library inbox, tagged `goodnotes`
- [ ] Files stay where they are (not copied/moved)
- [ ] A file added while mille-X is closed is picked up on next start

### 8 · Phone photos and voice notes (D2.2, D2.3, `feat/phone-media`)
- [ ] Phone companion → **Photo** (camera or library) → shelf card on the laptop with a **thumbnail**
      (in a sandbox run one card showed a broken image: check it with a real photo)
- [ ] Photo file is in `<research root>\inbox\`, downscaled JPEG (≤1600 px)
- [ ] Shelf card ⋯ → **Open photo** opens it
- [ ] Drag the photo card onto a note → "Photo embedded" toast; the image shows in **Preview**
      (it probably shows as `![…](inbox/…)` text in the live editor; say if you want it rendered there too)
- [ ] Voice note (needs the HTTPS address, see 9): records, shows a live transcript when the phone supports it,
      lands as a shelf card with the transcript; **Play voice note** plays it
- [ ] Phone offline: take a photo → it queues; back online → it uploads once (no duplicates)
- [ ] Shelf filter **From phone** and **Images** include the photo card

### 9 · Secure address and offline companions (DS.1, DS.3, `feat/https-companions`) · needs Tailscale
- [ ] Without Tailscale: T.5 Devices panel shows setup steps (install, MagicDNS + HTTPS certificates, Check again)
- [ ] With Tailscale: one click turns on `tailscale serve`; the pairing QR switches to the `https://…ts.net` address
- [ ] Phone pairs via the https address; iOS clipboard (Paste from clipboard → shelf) now works
- [ ] Turn it off again from the same panel
- [ ] Phone in airplane mode: companion still opens (app shell cached); a PDF opened before is readable offline
- [ ] Plain Wi-Fi (http) pairing still works as before

### 10 · App icon (T.0, `feat/app-icon`)
- [ ] Window/taskbar shows the new X + 1000 icon (Dev build too)
- [ ] Top-bar logo shows the new mark (X-only at small sizes)
- [ ] Companion favicon / iOS home-screen icon (re-add to home screen to refresh)
- [ ] `npm run promote` → Start-menu and desktop shortcuts use the new icon

### 11 · Try-branches tool (`tools/try-branches`)
- [ ] `npm run try -- feat/code-vscode` (or any branch) opens "mille-X · trying <branch>" with sandbox data,
      alongside your normal mille-X, without clashing (port 4341)
- [ ] `--real` uses your folders with separate settings

### 12 · Where the merges touched each other (most likely to break)
- [ ] **Notes preview with images and maths together:** a note with `![photo](inbox/x.jpg)`, `$x$`, `$$y$$`
      and `$5 and $10` all render correctly in Preview (this was the one real conflict)
- [ ] **Startup:** GoodNotes watcher, project merge, search index and companion server all start
      (no errors in the developer panel, Ctrl+Shift+D)
- [ ] **Search after a project merge:** merged notes are found under the big project's scope
- [ ] **Search finds YouTube transcript text?** (probably not indexed yet; say if you want it)
- [ ] **Code pane** with the new editor still clips to the shelf and opens VS Code (the unmerged
      `feat/code-vscode` branch changes this pane too)
- [ ] **Screens at 1280×800:** the Browser with the transcript panel, and the Notes toolbar (it has many buttons now),
      fit without overflow
