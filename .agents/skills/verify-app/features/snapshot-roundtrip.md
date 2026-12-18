# snapshot-roundtrip

Criteria:

- [page-messages#acceptance-read-round-trip](../../../../docs/specs/page-messages.spec.html#acceptance-read-round-trip)

Drive criterion: `page-messages#acceptance-read-round-trip`

## Sub-features

- `snapshot-roundtrip` The scripted model draws page every (A2UI 1.0), a page with every block Exo can write (`test/all-blocks.ts`: headings, paragraphs, caption, nested groups, row, card, collapsible group, note, meter, separator, list with a nested item, timeline, linked flow, a flow and a note left without refs, timeline times and option labels and values holding "]" and outer spaces (written quoted), tabs, table, chart, text fields, checkbox, slider, radio and option groups, two buttons, Send sending Name and Notes to action submit_plan). With Exosurface stopped, page older, the same blocks as stored in A2UI v0.9.1 (`test/all-blocks/stored-v091.json`, recorded from the pre-1.0 writer), joins the session journal. After a restart, for each page: the person presses Send; Exo (`test/mock-bb.ts` "rewrite <ref>") reads the page with `read_exosurface` and writes back exactly what it read; the panel opened afresh shows the same page; the person presses Send again; Exo edits the page by its original refs (`deep` four groups deep, flow step `b`, the note: `n3` on every, whose assigned ref skips the flow steps', `n1` on older, stored sharing a flow step's ref; `t2x` in tab Two) and reads it again.

## How to get to it (user POV)

- In BB: ask Exo to rewrite a page as it reads it; the page looks and behaves as before, its buttons send the same values to the same action, and Exo's later edits by the refs it read land on the same blocks.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces snapshot-roundtrip` runs the real release owner and Pi; reads and writes go through `legacy/surface/src/workspace-extension.ts` and `legacy/surface/src/snapshot-format.ts` (`surfaceSnapshot`, `changeMessages`); a press reaches `legacy/surface/server.ts` `action` (the demo records what the renderer sends there). The owner page store (`src/snapshot-format.ts` via `src/pages.ts`) is not reached here; `test/snapshot-roundtrip.test.ts` covers it.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive snapshot-roundtrip`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/snapshot-roundtrip/snapshot-roundtrip.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Outcomes, per page.** `Send sends {"action":"submit_plan","page":<ref>,"values":{"name":"Ada","notes":"line one\nline two"}}` before; `Exo read 55 lines and wrote back the snapshot it read, unchanged: yes`; `after: same content, order, nesting, labels, connections and values on screen: yes`; `the same two values to the same action before and after: yes`; `edits on screen: yes`; `Exo then reads exactly those blocks changed, the flow steps untouched: yes`. Each is a whole stdout line the drive matches (SCENARIO_LINES). Then `the v0.9.1 journal entry stays exactly as stored: yes` and `snapshot-roundtrip: ok`, exit 0.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- Each message is sent once, when the bridge has closed every turn it opened (the thread idle, as BB lets the person send); BB's answer and Exo's journal must both show it taken, else the scenario fails naming it (no resend).
- The screen is compared on a freshly opened panel once it has stopped changing, Exo's words on the page left out and the renderer's per-draw element ids (`a2ui-n<k>`) ignored; a press on a panel still settling after a turn is refused as stale.
- Tab Two's insertion is behind its tab; the edits are checked on screen for the visible blocks and in full by Exo's read.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
