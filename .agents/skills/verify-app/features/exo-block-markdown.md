# exo-block-markdown

Criteria:

- [pages-and-activity#acceptance-exo-block-markdown](../../../../docs/specs/pages-and-activity.spec.html#acceptance-exo-block-markdown)
- Clause [pages-and-activity#exo-block-markdown](../../../../docs/specs/pages-and-activity.spec.html#exo-block-markdown) (E12); [page-messages#catalog-markdown](../../../../docs/specs/page-messages.spec.html#catalog-markdown) (C2)

Drive criterion: `pages-and-activity#acceptance-exo-block-markdown`

## Sub-features

- `exo-block-markdown` The person asks "Sum up the hall repair"; the scripted model draws "Hall repair" and ends its turn with Markdown words holding a heading, a bulleted list, a link and a table (`test/exo-block-markdown.ts`). What the Exo block shows of them, as elements (heading tag and words, list items, link words and href, table rows), against the fixture's literal expectations, and whether any Markdown mark (`#`, `|`, brackets, a leading `- `) shows as characters.

## How to get to it (user POV)

- In BB: open a surface after Exo ended a turn with words holding Markdown; the words show formatted, as page text would: under the page's title, or in the Exo block on a page without one.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces exo-block-markdown` renders the panel (`legacy/surface/app.tsx`) and the Exo block (`legacy/surface/src/exo-turn.tsx`, `ClosingWords`: the page's renderer `@a2ui/markdown-it`, sanitized) on the real `exo_send`/`exo_block` RPCs and the release owner's Pi.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive exo-block-markdown`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/exo-block-markdown/exo-block-markdown.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Formatted.** Observe exit 0, `bubble: "Sum up the hall repair"`, then `heading:  ["H2","What is left"]; as expected: yes`, the list items, the link (`["the paint chart","https://example.com/paint"]`) and the table rows each `as expected: yes`.
- **No marks.** `Exo's words: "..."; Markdown marks shown: none`, then `exo-block-markdown: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The words render asynchronously (the page renderer's promise); the scenario waits for the table before it reads the block.
- On a page with a title the words show under it (E8, a slot the block keeps there); `test/app-render.ts` `exoReply` finds them either place.
- How the formatting paints is not seen in jsdom; stderr carries jsdom's React `act(...)` notices.
