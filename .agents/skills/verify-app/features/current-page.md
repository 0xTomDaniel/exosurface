# current-page

Criteria:

- [page-messages#acceptance-new-page-headings](../../../../docs/specs/page-messages.spec.html#acceptance-new-page-headings)
- [page-messages#acceptance-stored-current](../../../../docs/specs/page-messages.spec.html#acceptance-stored-current)

Drive criterion: `page-messages#acceptance-new-page-headings`

## Sub-features

- `current-page` The person asks "Plan the garden"; the scripted model draws "Garden plan" with a heading and a paragraph with **bold** words, then on "Make it next week" edits the paragraph (`test/current-page.ts`). What the new page shows, drawn by the official A2UI 1.0 renderer (`@a2ui/react`, `@a2ui/web_core` basic catalog v1 plus Exo's catalog): heading elements, bold runs, any Markdown mark left. Then every page message Pi's session stores for both versions (`update_exosurface` results, `details.delta.messages`), each checked against the published A2UI 1.0 JSON Schema (`@a2ui/web_core/src/v1_0/schemas`) with Exo's catalog.

## How to get to it (user POV)

- In BB: ask Exo for a page with a heading and bold words; the page shows a heading and bold text. The stored messages are not on any screen.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces current-page` renders the panel (`legacy/surface/app.tsx`) on the real `exo_send` RPC and the release owner's Pi, then reads the Pi session journal.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive current-page`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/current-page/current-page.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Heading and bold.** `new page "Garden plan": headings ["<h2>Garden plan"]; bold ["tomatoes","Saturday"]`, then `heading as a heading, bold words in bold, no Markdown marks: yes`.
- **Stored as A2UI 1.0.** `stored version 1: ["1.0 createSurface","1.0 updateComponents","1.0 updateDataModel"]; valid ...: ["ok","ok","ok"]`, version 2 the same with a leading `1.0 deleteSurface`, `page versions stored: 2`, then `current-page: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- A2UI 1.0's basic Text has no heading variants: a heading is stored as a Markdown heading (`## Garden plan`) and the page's one Markdown renderer draws it as `<h2>`.
- The page's Markdown renders asynchronously; the scenario waits for the bold runs before reading.
- stderr carries jsdom's React `act(...)` notices.
