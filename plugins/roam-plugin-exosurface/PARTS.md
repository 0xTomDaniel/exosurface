# The surface editor's parts

What came from the working prototype of the shared page, as it was at `487f5512bd6d`. The prototype itself, and what compared this package with it, are on the branch `gh436-prototype`: the page, its 28 drives in a real browser, and their recorded checks and pictures at 1100 and 390 pixels. The comparison ran there.

| Of the prototype | Here | Proved by |
| --- | --- | --- |
| the order of the blocks on the page | `editor/surface-drawing.tsx`: the frames stand in the order of A2UI's surface, around the one with the focus | `test/surface-view.test.ts` |
| words, headings, bullets, callouts, dividers and columns | `editor/surface-drawing.tsx`, `editor/surface-page.ts` | `test/surface-view.test.ts`, `demo/surface open` |
| drawings | `editor/drawings.tsx`, on Exo's Table and Chart; steps in lanes are a diagram's Mermaid source | `test/surface-view.test.ts`, `demo/surface open` |
| Enter, Backspace, a pick after a slash, a paste of several lines | `editor/writing.ts` | `test/writing.test.ts`, `test/writing-lines.test.ts`, `test/writing-together.test.ts`, `test/writing-paste.test.ts`, `test/writing-kept.test.ts` |
| how a time and an amount are read | `editor/values.ts` | `test/values.test.ts` |
| comments: unread counts, which thread opens, unsent words, resolve and reopen | `editor/threads.ts` | `test/threads.test.ts` |
| the comments' rows, messages and receipt words, and their styles | `editor/comments.tsx`, `editor/comments.css` | `test/comments-screen.test.ts`, `demo/surface comments` |
| the colors, and the styles of blocks and drawings | `editor/page.css` | `test/surface-view.test.ts` |
| when a change is finished and what is waited for | `editor/finished-changes.ts` | `test/finished-changes.test.ts` |
| Exo's status line, Pause and Resume, New replies (drawn in `surface-comments.tsx`), the circle, and the page that does not jump | `editor/exo-status.tsx`, `editor/exo-status.css`, `editor/steady.ts` | `test/exo-bar.test.ts`, `test/exo-doing.test.ts`, `test/live-looks.test.ts`, `test/live-report.test.ts`, `test/own-turn.test.ts`, `test/finished-change.test.ts` |
| Exo's words that appear as if typed | `editor/playing.ts` | `test/words-play.test.ts`, `test/words-pace.test.ts`, `demo/surface words` |
| Exo's cursor and Find Exo | `editor/exo-cursor.ts`, `editor/exo-cursor-live.tsx`, `editor/exo-cursor.css`; where it is: `exo-cursor.ts` | `test/exo-cursor.test.ts`, `demo/surface presence` |
| the live line above the circle: what Exo is doing | `editor/doing-line.tsx`, `editor/doing-line.css`; what Exo is at: `exo-activity.ts`, `plain-words.ts` | `test/exo-doing.test.ts`, `demo/surface presence`, `demo/surface pause` |
| the row above the circle: Exo's helpers at work, and their list | `editor/helpers.tsx`, `editor/helpers.css`; where they come from: `exo-at-work.ts` | `test/helpers.test.ts`, `demo/surface helpers` |

New here, with no original: `threads-store.ts`, `surface-threads.ts` and `editor/live-threads.ts` save the comments beside a live surface and tell them live. Proved by `test/comments.test.ts` and `demo/comments`.

Also new here: `editor/title.tsx` and `editor/title.css` are the surface's name as its title, and a rename there. Proved by `test/title.test.ts` and `demo/surface title`.

Also new here: `editor/exo-asks.tsx` is what Exo asks a person, in the status line's place, with its styles in `editor/exo-status.css`. Proved by `test/asks.test.ts` and `demo/asks`.

Also new here: `asked-for.ts` tells which acts a turn is for that no act began, as when a helper reports or after a sign-in. Proved by `test/late-report.test.ts` and `demo/surface-turns final-late`.

`editor/asking.tsx`, `editor/asking-line.ts` and `editor/asking-live.tsx` are Exo's one field, which the circle opens up into, and "@Exo" in a line. In the field a person asks Exo about the whole surface, comments on a block and replies in a thread; a pill names the block, the words answered or the selected blocks that a request is about. `editor/asking-blocks.ts` has Ask Exo in the menus and what is left of those blocks, which `asks` keeps with the unsent request. `editor/asking-drafts.ts` keeps unsent requests about different things apart: one is in the field, the others wait, and the field says so. Each of these has its own unsent words, in the two stores there were: `asks` for the request, `unsent-comments` for the others. What a browser still has in `asks` about a block becomes the unsent new comment on it. An unsent reply keeps the line of its thread beside it, so it is a draft there also when the thread is taken back. A request from a line that is refused comes back as the unsent new comment on that line, not into the line: the reason may be that the person may no longer write there, or that the line is gone. Proved by `test/asking.test.ts` and `test/asking-blocks.test.ts`.

`editor/undoing.ts` is the order of a person's own acts for undo and redo. Changed there: only this person's letters go back, wherever they stand, and what the document refuses is left out with its reason. Proved by `test/undoing.test.ts` and `demo/surface undo`.

`way-back/lines.tsx` is what the foot says of the surface's model: that another took over, and that it is silent, with the one button for that, and what Exo set for the whole Pi from there (`settings/`, no part of its own on the screen). Proved by `test/model-line.test.ts`, `test/exo-settings.test.ts` and `test/settings-left.test.ts`; what happens behind it by `test/model-goes-on.test.ts`, `test/act-as-model-fails.test.ts`, `test/told-stays-told.test.ts` and `test/model-fails.test.ts`.

Not kept yet: the original's other buttons in that bar.

The marks of what Exo did last, on the live surface, with the original still on the page above: `editor/exo-marks.ts` says which block carries which mark, from the document's `round()` and what stands now, `editor/exo-marks-drawing.ts` and `editor/exo-marks.css` draw them, and `editor/exo-marks-live.tsx` joins them to the surface. `editor/removed-list.ts`, `editor/removed-list-view.tsx` and `editor/removed-list.css` are the Removed list. Proved by `test/exo-marks.test.ts`, `test/removed-list.test.ts`, `test/exo-marks-live.test.ts`, `test/exo-marks-together.test.ts` and `demo/surface rounds`.

Not here either: whatever of the prototype the table does not name. Mermaid other than steps in lanes shows its source: the package has no renderer for it.

## What differs from the original

Changed in the prototype after `487f5512bd6d`, on that branch. What is not on the live surface yet differs there only.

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
- Another author's words in the line being typed in leave the caret at its letter. Before, it kept its number and the next letters landed elsewhere.
- The order under Removed no longer depends on chance: lines removed together keep their order. Before, those removed after a tick of the clock jumped to the top.
