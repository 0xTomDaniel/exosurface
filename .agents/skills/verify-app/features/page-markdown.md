# page-markdown

Criteria:

- [pages-and-activity#acceptance-page-markdown](../../../../docs/specs/pages-and-activity.spec.html#acceptance-page-markdown)
- Clause [pages-and-activity#page-markdown](../../../../docs/specs/pages-and-activity.spec.html#page-markdown) (P9)

Drive criterion: `pages-and-activity#acceptance-page-markdown`

## Sub-features

- `page-markdown` The person asks "Plan the hall repair"; the scripted model draws "Repair plan" with `**bold**` and `*em*` in the text of every block (table caption, headers and cells; timeline labels, times and details; bar and line chart captions, bar labels and notes; flow caption, node labels and details; meter label, value and detail; note title and text; disclosure title and summary). Per block, the `<strong>`/`<em>` the rendered page holds, and that no literal `*` or `_` marker remains; the line chart's SVG axis labels show their words alone, and no label read aloud (`aria-label`) carries a marker.

## How to get to it (user POV)

- In BB: ask Exo for something it draws as a table, timeline, chart or flow; the page in view shows bold and emphasis where Exo wrote Markdown, never the asterisks.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces page-markdown` renders the panel (`legacy/surface/app.tsx`) and the page's catalog blocks (`legacy/surface/src/exo-components.tsx`, the page's sanitized Markdown renderer) on the real `exo_send`/`workspace` RPCs and the release owner's Pi; the page is drawn by the scripted model from `test/markdown-page.ts`.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive page-markdown`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/page-markdown/page-markdown.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Formatted in every block.** Observe exit 0 and one line per block part, each naming the formatted runs found and `literal markers: none`, e.g. `table, headers:            <strong>Item</strong> <em>Cost</em>; literal markers: none` and `timeline, labels:          <strong>Prep</strong> <em>Paint</em>; literal markers: none`.
- **SVG text.** `line chart, SVG text:      ["3","Mon","5","Tue"]; literal markers: none`, then `labels read aloud:         literal markers: none` and `page text: literal markers: none`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The page's Markdown renders asynchronously (the renderer's promise); the scenario waits for every part's formatted run, up to 20 s, before it reads the page. Until then a part shows its words with the markers dropped.
- Whether a real model writes Markdown in these blocks is live-only; the snapshot format offered to Exo says it may.
- How the formatting paints (weights, italics, colours) is not seen in jsdom; the before/after captures of the ticket (#319) are painted by headless Chrome.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
