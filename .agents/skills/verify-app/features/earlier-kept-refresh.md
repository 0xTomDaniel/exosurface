# earlier-kept-refresh

Criteria:

- [page-messages#acceptance-earlier-kept-refresh](../../../../docs/specs/page-messages.spec.html#acceptance-earlier-kept-refresh)

Drive criterion: `page-messages#acceptance-earlier-kept-refresh`

## Sub-features

- `earlier-actions` Real offline turns draw "Week plan" (a Who input and a Book button) and "Plum plan", which the person keeps; the owner stops, the disposable pre-upgrade fixture stores each draw back as the A2UI v0.9.1 messages Exo stored before #339, and the surface starts again from that journal (`test/earlier-actions.ts`). The person then presses Book on "Week plan", and asks Exo to update the kept "Plum plan". The one scenario serves both [earlier-page-press](./earlier-page-press.md) and [earlier-kept-refresh](./earlier-kept-refresh.md); each feature's drive records its own criterion.

## How to get to it (user POV)

- In BB: open a surface whose pages were stored before the A2UI 1.0 upgrade; open its kept page from the page strip and ask Exo to update it.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces earlier-actions` renders the panel (`legacy/surface/app.tsx`) on the real `exo_send` and press RPCs and the release owner's Pi, restarted from the pre-upgrade journal.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive earlier-kept-refresh`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/earlier-kept-refresh/earlier-actions.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Kept refresh.** `after "Add the stones to the plum plan": kept page shows "Plum plan\nAdded the stones.Buy plum stones"; page strip lists "Plum plan" 1 time(s); kept ["plum"]; errors shown []`, then `earlier kept refresh: ok`.
- **Stored as it was.** `stored draws before` and `after` both `["v0.9.1,v0.9.1,v0.9.1","v0.9.1,v0.9.1,v0.9.1"]`, `as stored: yes`, then `earlier-actions: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The pre-upgrade step rewrites Pi's session journal while the owner is stopped, and moves the owner's view cursor (`owner/projection.json`) with its line; a cursor left at the old byte offset fails the owner's journal replay, not the page.
- The fixture fails loudly when a page's draw is no longer journaled as the 1.0 messages it expects.
- stderr carries jsdom's React `act(...)` notices.
