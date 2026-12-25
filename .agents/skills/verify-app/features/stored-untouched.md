# stored-untouched

Criteria:

- [page-messages#acceptance-stored-untouched](../../../../docs/specs/page-messages.spec.html#acceptance-stored-untouched)

Drive criterion: `page-messages#acceptance-stored-untouched`

## How to get to it (user POV)

- In BB: on a surface whose pages Exo made before A2UI 1.0, open an earlier page from the page strip's page history ("Earlier"), or open a page's card in the conversation (`ExoSurfaceCard`; the dedicated activity view is not built yet, see [README.md](./README.md#features), so the card is the activity this drive uses). The stored versions are not on any screen.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces earlier-pages` (`demo/earlier-pages.ts`) makes a disposable fixture, continues its Pi session with page versions recorded from the code before A2UI 1.0 (`test/earlier-pages.ts`, `test/earlier-pages/`; gh234 0f42db4, every page message v0.9.1), starts the release owner's Pi on it and renders the panel (`legacy/surface/app.tsx`) on the real `workspace`/`surfaceAt` RPCs. Source: the page strip (`PageStrip`) shows the canvas the Pi pages extension rebuilds from the journal (`replayHistory`, `legacy/surface/src/canvas-history.ts`), each message turned into A2UI 1.0 as it is read (`currentMessage`, `src/page-messages.ts`, via `legacy/surface/src/workspace.ts`); a card opens `RewindView`, which asks `surfaceAt` (`legacy/surface/server.ts`) for the version at its revision.

## Sub-features

- `earlier-pages` One scenario for three criteria (feature files `earlier-pages`, `earlier-version`, `stored-untouched`, one evidence record each): opens "Lisbon trip" from the page history, reads its heading elements, bold runs, paragraph, note, table cells and text field value; renders the "Packing plan" card at revision 3 (changed at 3 and 4), opens it, reads the status marker and the page text; then checks every stored `update_exosurface` result line of the recording is still in the journal byte for byte, opens each of the five stored v0.9.1 versions through the server's `surfaceAt` (A2UI 1.0, the page text written out by hand in `test/earlier-pages.ts` `VERSIONS`), and checks the journal lines again.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive stored-untouched`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/stored-untouched/earlier-pages.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Stored as stored.** `stored page versions in the journal: 5, each in A2UI v0.9.1: yes` before opening, `every stored version still in the journal exactly as stored: yes` after both openings, `stored version <n> (page <ref>): opens as ["1.0"]; the page as it was: yes` for n = 1..5, then `every stored version exactly as stored after opening each: yes`.
- **Side effects.** `.files` and `.procs` are empty; observe exit 0 and `earlier-pages: ok`.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The recording, what made it and how the fixture continues with it: `test/earlier-pages.ts`.
- stderr carries jsdom's React `act(...)` notices.
