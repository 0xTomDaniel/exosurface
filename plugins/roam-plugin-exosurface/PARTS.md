# The surface editor's parts

What has moved here from the working prototype, `prototypes/pi-roam-page` at `487f5512bd6d`, in #437. A part is listed once the original is gone and this package's copy is the only one. A replaced interaction names the accepted criterion that asks for it.

| Prototype | Here | Proved by | Replaced interaction |
| --- | --- | --- | --- |
| `serve.mjs`, and the stand-in for saving in every drive | `demo/editor-server.ts` | the mockup steps of `demo/editor` | none |
| `test/drive-01.mjs` to `test/drive-21.mjs` | `demo/drives/drive-01.ts` to `drive-21.ts`, on `demo/drives/drive.ts` and Pi Roam's testing `Browser` | the checks in `demo/baseline/checks.json`, equal by name to the originals' | none |
| `test/run.mjs` | `demo/editor`, `demo/editor.ts` | itself: it fails on a check or picture that is not the baseline's | none |
| `page.html`: `put`, and `render`'s own order of the blocks | `editor/surface-drawing.tsx`: the frames stand in the order of A2UI's surface, around the one with the focus | all drives and pictures; drive 22 for the comments' box, 26 for the typed line | none |
| `page.html`: `make` and `paint`, their part for words, headings, bullets, callouts, dividers and columns | `editor/surface-drawing.tsx`, `editor/surface-page.ts` | drives 01 to 05, 11, 14, 17, 20 | none |
| `page.html`: `DRAW`, `drawing` | `editor/drawings.tsx`, on Exo's Table and Chart; steps in lanes are a diagram's Mermaid source | drive 19 | none |
| `page.html`: `keys`, `paste`, `slash` and its list, `turn`: their part for Enter at a line's end or start, Backspace in an empty line, a pick, and a paste of several lines | `editor/writing.ts`, joined to the page by `demo/drawn-page.ts` | `test/writing.test.ts`, drives 01, 04, 12, 14 and 23 | none |
| `page.html`: `timeOf` and `readNum`, how a time and an amount are read | `editor/values.ts`, joined to the page by `demo/drawn-page.ts` | `test/values.test.ts`, drives 01 and 14 | none |
| comments in the page's script: `threadsOf`, unread counts, which thread opens, unsent words, resolve and reopen, adding and answering | `editor/threads.ts` | `test/threads.test.ts`, drives 06 to 10, 13 and 16 | none |
| the comments' box, rows, messages and receipt words | `editor/comments.tsx`, joined to the page by `demo/page-comments.tsx` | the same drives, drive 22 | none |
| the page's colors and its styles for blocks and drawings | `editor/page.css`, for this page and the plugin's own | the pictures in `demo/baseline`, `test/surface-view.test.ts` | none |
| the comments' 39 style rules | `editor/comments.css` | the pictures in `demo/baseline` | none |
| when a change is finished and what is waited for: `base`, `moved`, `swept`, `settle`, `unfinished` and their waits | `editor/finished-changes.ts`, joined to the page by `demo/page-changes.ts` | `test/finished-changes.test.ts`, drives 01, 12, 23 and 25 | none |

New here, with no original: `threads-store.ts`, `surface-threads.ts` and `editor/live-threads.ts` save the comments beside a live surface and tell them live. Proved by `test/comments.test.ts` and `demo/comments`. The page above still saves its own way.

On the live surface, with the original still on the page above: `editor/looking.ts` asks for Exo's look, `editor/exo-status.tsx` and `editor/exo-status.css` are the status line, Pause and Resume, and the circle, and `editor/steady.ts` is `steady`, which also makes room below a page too short to scroll. Proved by `test/live-looks.test.ts`, `test/live-report.test.ts` and `test/finished-change.test.ts`.

Not kept yet: while Exo is paused the status line says, as the original does, "It still answers when you write @Exo." Writing @Exo in a line of the live surface asks nothing until #476. The original's other buttons in that bar are not here either.

The marks of what Exo did last, on the live surface, with the original still on the page above: `editor/exo-marks.ts` says which block carries which mark, from the document's `round()` and what stands now, `editor/exo-marks-drawing.ts` and `editor/exo-marks.css` draw them, and `editor/exo-marks-live.tsx` joins them to the surface. `editor/removed-list.ts`, `editor/removed-list-view.tsx` and `editor/removed-list.css` are the Removed list. Proved by `test/exo-marks.test.ts`, `test/removed-list.test.ts`, `test/exo-marks-live.test.ts`, `test/exo-marks-together.test.ts` and `demo/surface rounds`.

Left on the page, `prototypes/pi-roam-page/page.html`: everything else in its script and its styles. Of the keys: Enter inside a line, Backspace at the start of a line with words, a marker typed at the start of a line, the arrows. Mermaid other than steps in lanes shows its source: the package has no renderer for it. Of the comments: which block's are open, opening by itself, closing on leaving, marking as read by what is in view.

Drives 26 and 27 were recorded on the page as it was before A2UI drew it, at `ae69a20`; drive 28, whose checks that page fails, on this one.

Known limit: sending a new comment and composing the next word before the first is saved keeps the word only where the browser has `moveBefore` (Chrome and Edge from 133, Firefox from 144; not Safari, webkit.org/b/281223). Everywhere else the box does not move.

## Changed on the page

The rule, proved by drives 23 and 25: every finished change of a line that has words reaches Exo, once. A line waits only while the person is in it and "@" or "/" may still become a request or a pick.

- "@Exo" with no request saves no empty comment. The line stays as typed and goes with the next look.
- A line that holds "@Exo" or starts with "/", a line turned into another type, and a moved line with only a time or number are told to Exo.
- A drawing is never a blank line: without a caption it is told when moved or deleted, and counted by "Clear all but kept".
- "Clear all but kept" is told to Exo, as one entry with the number of lines. So is its undo.
- Undo and redo of a move are told.
- A request that could not be sent goes back into its line.
- A pause or resume by another person leaves no backlog, as one's own does.
- A slash in a drawing's caption offers no blocks: the pick took the drawing away.
- Enter with a whole line's words from its start selected replaces them, as it does anywhere else in a line. Before, it kept them and made a line above.
- Amounts made by a paste have the unit of the amount pasted in, as after Enter. Before, they were in dollars.
- Lines pasted at a drawing without a caption, or at an empty kept line, come below it. Before, the first went into it.
- Another author's words in the line being typed in leave the caret at its letter. Before, it kept its number and the next letters landed elsewhere. Proved by drive 28.
- The order under Removed no longer depends on chance: lines removed together keep their order. Before, those removed after a tick of the clock jumped to the top. Proved by drive 24.

Left: a look that could not be sent shows its error and is not sent again; the next look carries the whole page.
Left: a change that could not be saved shows its error and is not tried again.
