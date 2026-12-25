# earlier-pages

Criteria:

- [page-messages#acceptance-earlier-page-opens](../../../../docs/specs/page-messages.spec.html#acceptance-earlier-page-opens)

Drive criterion: `page-messages#acceptance-earlier-page-opens`

## How to get to it (user POV)

- In BB: on a surface whose pages Exo made before A2UI 1.0, open an earlier page from the page strip's page history ("Earlier"), or open a page's card in the conversation (`ExoSurfaceCard`; the dedicated activity view is not built yet, see [README.md](./README.md#features), so the card is the activity this drive uses). The stored versions are not on any screen.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces earlier-pages` (`demo/earlier-pages.ts`) makes a disposable fixture, continues its Pi session with page versions recorded from the code before A2UI 1.0 (`test/earlier-pages.ts`, `test/earlier-pages/`; gh234 0f42db4, every page message v0.9.1), starts the release owner's Pi on it and renders the panel (`legacy/surface/app.tsx`) on the real `workspace`/`surfaceAt` RPCs. Source: the page strip (`PageStrip`) shows the canvas the Pi pages extension rebuilds from the journal (`replayHistory`, `legacy/surface/src/canvas-history.ts`), each message turned into A2UI 1.0 as it is read (`currentMessage`, `src/page-messages.ts`, via `legacy/surface/src/workspace.ts`); a card opens `RewindView`, which asks `surfaceAt` (`legacy/surface/server.ts`) for the version at its revision.

## Sub-features

- `earlier-pages` One scenario for three criteria (feature files `earlier-pages`, `earlier-version`, `stored-untouched`, one evidence record each): opens "Lisbon trip" from the page history, reads its heading elements, bold runs, paragraph, note, table cells and text field value; renders the "Packing plan" card at revision 3 (changed at 3 and 4), opens it, reads the status marker and the page text; then checks every stored `update_exosurface` result line of the recording is still in the journal byte for byte, opens each of the five stored v0.9.1 versions through the server's `surfaceAt` (A2UI 1.0, the page text written out by hand in `test/earlier-pages.ts` `VERSIONS`), and checks the journal lines again.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive earlier-pages`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/earlier-pages/earlier-pages.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **The bound heading.** The page on stage ("guest", stored by the raw page tool `apply_workspace`) holds a v0.9.1 heading whose text follows its "Guest name" field: `bound heading page "guest": headings ["<h2>Grace Hopper"]; field "Guest name": "Grace Hopper"`, then after typing `field typed "Ada Lovelace": heading now "Ada Lovelace"; bound heading shows as a heading and follows its field: yes` (source: `src/page-messages.ts` `HEADING_EXTENSION`, `legacy/surface/src/exo-components.tsx` heading Text).
- **The earlier page.** `page history lists "Lisbon trip"; opening it`, `earlier page "Lisbon trip": headings ["<h2>Lisbon trip"]; bold ["Friday"]`, `paragraph shown: yes; note shown: yes`, `table: ["Item","Cost","Hotel","420 EUR","Food","180 EUR"]; text field "Traveller": "Ada Lovelace"`, then `earlier page shows heading, paragraph, note, table and filled field as stored: yes`.
- **Side effects.** `.files` and `.procs` are empty; observe exit 0 and `earlier-pages: ok`.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The recording, what made it and how the fixture continues with it: `test/earlier-pages.ts`.
- stderr carries jsdom's React `act(...)` notices.
