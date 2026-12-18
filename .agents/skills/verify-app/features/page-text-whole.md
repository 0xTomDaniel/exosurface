# page-text-whole

Criteria:

- [pages-and-activity#acceptance-page-text-whole](../../../../docs/specs/pages-and-activity.spec.html#acceptance-page-text-whole)
- Clause [pages-and-activity#page-text-whole](../../../../docs/specs/pages-and-activity.spec.html#page-text-whole) (P10)

Drive criterion: `pages-and-activity#acceptance-page-text-whole`

## Sub-features

- `page-text-whole` The person asks "Plan the hall booking"; the scripted model draws "Hall booking plan" with two flows (`test/flow-page.ts`): "Booking, in order" left to right and "Notice, top down" top-down, whose node labels and details run past one line at the node's width (near the catalog's 48 and 90 character caps; one detail an unbroken web address; one node's ref `__proto__`, which the snapshot format accepts), each with a step that loops back. The rendered page is painted in headless Chrome with BB's own stylesheet; per node, its text box against its node box, what is cut short (hidden overflow, a line clamp, an ellipsis), and what it overlaps (its label over its detail, another node); per back edge, the nodes its path runs through.

## How to get to it (user POV)

- In BB: ask Exo for a plan or process it draws as a flow; every node shows its whole label and detail, its box as tall as its text, and the drawing spaced to the grown boxes.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces page-text-whole` renders the panel (`legacy/surface/app.tsx`) and the flows (`legacy/surface/src/exo-components.tsx` Flow, `legacy/surface/lib/exo-theme.ts`) on the real `exo_send`/`workspace` RPCs and the release owner's Pi, serializes the rendered page and paints it in headless Chrome. `PAGE_TEXT_CAPTURE=<dir>` keeps the painted page and its screenshot there.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0; a headless Chromium shell under `$PLAYWRIGHT_BROWSERS_PATH` (the qc.toml `[browser]` pin) or `~/.cache/ms-playwright` (agent-browser's). Without one the scenario exits 77.

Run: `.agents/skills/verify-app/scripts/verify-app drive page-text-whole`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/page-text-whole/page-text-whole.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Whole text, both directions.** Observe exit 0, `flow right "Booking, in order": 4 nodes, 2 back edge(s)` and `flow down "Notice, top down": 3 nodes, 1 back edge(s)`, then one line per node, e.g. `  node 1 "Confirm the venue booking with the hall manager": text 117.3x130.2 in node 137.9x145.4; whole; past the box: none; cut short: none; overlaps: none; words as written: yes` (sizes in screen px, the font's).
- **Chart labels.** The same page includes a budget bar and sixteen monthly attendance points. Expect one `chart label` line per label, each `whole; cut: none; overlaps: none`. Chrome checks the wrapped bar text against its box and the line labels against the SVG and their neighbours. Wide plots scroll horizontally.
- **Back edges clear.** `  back edge 1: clear of every node` per back edge, then `page-text-whole: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The painted page is the DOM jsdom rendered, so the node heights are the ones Flow reckons from the words before any browser measures them (its first paint); in BB, Flow then measures each node's text and lays out again. The gate's test (`test/page-text-whole.test.ts`) checks that measured path with a stand-in layout.
- Node and text sizes depend on the fonts on the box (the theme's `system-ui` stack); the checks compare boxes, never fixed sizes.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
