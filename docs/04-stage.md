# 04 · Stage: presenting, from first principles (P10.6)

The slide deck is a 1950s object: a carousel of 35 mm transparencies, digitised in 1987 and barely rethought
since. PowerPoint, Keynote, Google Slides and even Figma Slides inherit its shape: a numbered stack of fixed
rectangles, with animation, notes, data and timing bolted on afterwards. This doc starts from what a talk *is*,
lists what goes wrong, traces each problem to its root, and derives the tool from that. Spec IDs: P10.6.x.

## 1 · What a talk is

A talk is **a guided path of attention through a body of ideas, over time, carried by a voice**, for a
particular audience. That's three independent things:

| | What it is | What PowerPoint gives you |
| --- | --- | --- |
| **Space** | where the ideas live and how they relate (near = related, deeper = more detail) | a stack of unrelated rectangles |
| **Time** | the order, rhythm and pacing of what the audience sees | "slide 14", plus an animation pane |
| **Voice** | what you say: the argument | a notes box under the slide |

The slide fuses all three into one unit, so every problem below follows from that fusion.

## 2 · Problems, and where they come from

| # | What people complain about | Root cause | Stage's answer |
| --- | --- | --- | --- |
| 1 | "Death by PowerPoint": bullet walls, one template look | The slide is both the *document* and the *visual*, so text that belongs in the voice ends up on screen | **Script is separate** (the Voice track). Screens show what words can't; the script holds the words |
| 2 | Ideas are a web, the deck is a line; context is lost between slides | Each slide is its own little universe with no "where are we" | **One world (canvas)**: everything lives in one space; the camera moves through it, so the overview *is* the structure |
| 3 | Can't insert a slide without renumbering; "slide 14b" | Integer numbering | **Fractional beats**: 2 → 2.5 → 2.25. A beat is a point on a line, not a page |
| 4 | Animation pane: fiddly, never reused, decoration | Time is an afterthought added per object | **Beats are states**: each beat is a camera + a state of the world; going from one beat to the next is an *interpolation* (morph by default), not an "effect" |
| 5 | Builds are tedious (appear, appear, appear) | Appearance is set per object per slide | **Lifetimes**: an element says `data-in="2.3" data-out="4"`; the timeline shows it as a bar you can drag, like a clip in a video editor |
| 6 | Charts are dead screenshots; demos need alt-tab | Slides are documents, not programs | **Live elements**: any HTML/JS (simulations, sliders, code, plots) runs in place; figures link to files and update when regenerated; beats can drive them |
| 7 | One deck per audience; 5-min and 30-min versions drift apart | The sequence *is* the deck | **Cuts**: several paths through the same world ("Full", "5 min", "Q&A appendix"), like edits of one film |
| 8 | Q&A: hunting for slide 37 | Navigation is by index only | **Overview (O)**, **jump by text (/)**, and **detours** (go anywhere, Backspace returns to where you were) |
| 9 | Rehearsal is guesswork; running over time | No model of time | **Time is visible**: words → seconds; the timeline is drawn to scale; rehearsal records real timings per beat and shows drift |
| 10 | Notes are lost on the second screen or in the PDF | Notes are a sidecar | **Presenter view** shows script (teleprompter), next beat, clock vs plan; **Read mode** turns the same source into a scroll-told article |
| 11 | final_v3_REAL.pptx; binary blobs; no diffs | Proprietary binary format | **Plain HTML** in a folder: diffable, git-able, editable by Claude and VS Code; automatic **versions** with restore |
| 12 | Alignment busywork; inconsistent styling | Absolute boxes without tokens | **Theme tokens** (CSS variables), snapping, and Claude for polish. You arrange, Claude tidies |
| 13 | Mouse-heavy, modal dialogs | Office UI heritage | **Keyboard first**: command palette (Ctrl+K), every action a key, VS Code-style |
| 14 | Audience can't explore afterwards | Export = flattened PDF | **Export** one HTML file: present, explore (pan/zoom the world) or read |
| 15 | Making it look great takes a designer | Tools expose controls, not intent | **Director** prompts to the deck's own Claude Code: "make a 5-min cut", "write the script for 3–5", "turn this into a beat sequence", "tighten the visuals" |

## 3 · The model

```
World     one canvas (px). Frames are optional named regions (any size, anywhere); elements live in frames or loose.
Beat      { n: "2.5", view: frame id | element id | [x,y,w,h] | "all", t: transition, ms, set: {id: "+class -class"},
            say: "script…", dur?: seconds }      n is a decimal: order by value, insert by midpoint.
Element   data-in / data-out (beat numbers), data-fx (fade · rise · drop · scale · blur · draw · type · wipe)
Cut       name → list of beat numbers (or "*"); the presenter follows one cut and can detour to any beat
Live      deck JS gets mx.on('beat' | 'enter' | 'leave' | 'tick'), mx.go(n); elements receive mx-enter/mx-leave
```

State at beat *b* in a cut = the base document + every `set` of the beats up to *b* in that cut (held, like
keyframes) + lifetimes. Moving between beats animates camera (a smooth zoom-pan path, van Wijk & Nuij) and every
CSS change at once. Scrubbing the timeline moves continuously between beats.

## 4 · The tool (P10.6)

```
┌ P10.6.1 Bar: name · Edit | Read · ▶ Present · Rehearse · Cut ▾ · Director ▾ · Ask Claude … · Versions · Export ▾
├ P10.6.2 Outline (left)  frames ▸ elements; beats list; click to select / fly
├ P10.6.3 Canvas (centre) infinite world; Figma conventions: wheel pans, Ctrl+wheel zooms, Space+drag pans,
│                         drag selects/moves, handles resize, double-click edits text, snapping guides.
│                         Path overlay: each beat's camera as a numbered rectangle joined by a path line; drag to
│                         reframe; C = "camera to view" (Blender's align camera to view)
├ P10.6.4 Inspector (right) element: geometry, in/out, fx, classes, style · beat: view, transition, ms, set
├ P10.6.5 Timeline (bottom) beats drawn to time scale (script words at 150 wpm, or dur), grouped by whole number,
│                         thumbnails; element lifetime bars (drag ends); transition marks; play head you can scrub
├ P10.6.6 Script            the whole talk as one text, beat markers inline; words → time; target length
├ P10.6.7 Command palette   Ctrl+K, every command with its key
├ P10.6.8 Present           audience window (second screen, full screen) + presenter window (script, next, clocks,
│                         beat list, cut); keys: → Space next · ← back · O overview · / jump · number+Enter ·
│                         Backspace return from detour · D ink · L laser · B black · W white · T timer reset
├ P10.6.9 Read              the same source as a scroll-told article: script on the left, live world on the right,
│                         camera follows the scroll continuously
├ P10.6.10 Versions         a snapshot on every save burst (.history/, last 100); slider to look back; restore
└ P10.6.11 Director         prompt recipes to the deck's own Claude Code session (P10.5 Ask Claude, P8.6 guard)
```

On disk, a stage is a `.deck` folder like a slide deck (P10.5), told apart by
`<meta name="mx-format" content="stage/1">`: `index.html` (the talk), `stage.js` (the player, kept up to date by
mille-X), `STAGE.md` (the format, for Claude and you), `assets\`, `.history\`. Old slide decks keep the P10.5
editor.

## 5 · Status / plan

- [x] stage.js player: world, camera (van Wijk zoom-pan), beats, fx, sets/css, cuts, detours, overview, jump, ink,
      laser, presenter view, read mode, mx API, mx-chart, data-morph, data-lod, data-go, doctor (lint)
- [x] stage-edit.js: edit mode in the iframe (select, marquee, move, resize, snapping, text, path overlay, record
      mode, drops, paste, ops ↔ editor)
- [x] Editor UI: outline, inspector, timeline (time scale, scenes, lifetimes, scrub, rehearsal), script view,
      commands/keys, versions, director, compact layout
- [x] Main: stage:new/open/write/versions, present windows, thumbnails, single-HTML / handout PDF / video export,
      rehearsal timings, slides → talk, examples, guard for Claude (P8.6)
- [x] Stage library: examples and tutorials on the `stage-library` branch (scripts/stage-library.cjs publish / remove /
      list), fetched on demand by the app (sparse git clone with your sign-in), one or all, never shipped with the app
- [x] Tutorial: "Stage v1.0 · Tutorial" (tutorial-stage-v1.deck): one talk, four lessons as cuts + a 5-minute quick tour;
      every how-to says what you do by hand (✋) and what you'd ask Claude (✦)
- [~] Example talks: Forty points (research), mille-X keynote, How to be remembered (workshop) — drafted and rendering
      cleanly, not yet polished end to end
- [ ] Example: forecast poster (A0 poster + guided tour, semantic zoom) — not started
- [ ] Collect "missing tools" from authoring the examples and act on them
