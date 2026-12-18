# protected-binding

Criteria:

- [page-messages#acceptance-read-only](../../../../docs/specs/page-messages.spec.html#acceptance-read-only)
- [page-messages#acceptance-loss-refused](../../../../docs/specs/page-messages.spec.html#acceptance-loss-refused)

Drive criterion: `page-messages#acceptance-read-only`

## Sub-features

- `protected-binding` The scripted model draws page notes (revision 1). With Exosurface stopped, page trip stored in A2UI v0.9.1 joins the session journal as revision 2 (`test/protected-binding.ts`: a Traveller input, a tab whose title follows it, a paragraph), with page card (its paragraph, checkbox, option and button labels follow its own Traveller input). After a restart Exo reads trip and card at version 2 (`test/mock-bb.ts` "read <ref>@<revision>"), edits only the paragraph (3), the person types "Grace" in the panel (4) and the tab title follows; Exo reads version 4, then submits a rewrite of the tabs with the first title as its current value ("call: <JSON>"): refused; the same for card's paragraph written as its current value. The person types "Linus" and the title follows again.

## How to get to it (user POV)

- In BB: a tab title, text or label that follows an input keeps following it after Exo edits other blocks; Exo reads it with `[follows=<input ref>] [readonly]` (`- tab "<title>" [follows=who] [readonly]:`, `- text [ref=greet] [follows=who] [readonly]: Ada`), a part it cannot show under a `# incomplete read` line, and a change that would replace it with its current value comes back to Exo as an error, nothing saved.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces protected-binding` runs the real release owner and Pi, whose pages extension reads and changes pages through the snapshot format (`legacy/surface/src/snapshot-format.ts`: the tab read, `keepReadOnly` in `changeMessages`). The owner page store does the same (`src/snapshot-format.ts`, `src/pages.ts`); this drive does not reach it (no page-store tools in the BB path), `test/protected-binding.test.ts` does.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive protected-binding`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/protected-binding/protected-binding.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **What Exo received.** Each `Exo read trip version <n> and received:` block is the tool result as Exo got it; the tab line is `- tab "Ada" [follows=who] [readonly]:` at version 2 and `"Grace"` at version 4. The refused rewrite prints Exo's error: `Page trip: tab "Grace" (tab 1 of block tabs) has a title that follows input who, a read-only relationship Exo cannot write. ... nothing was changed.`
- **Outcomes.** Observe exit 0 and the lines `Exo reads the title, the input it follows and the read-only limit: yes`, `after the paragraph edit, changing the input still changes the tab title ...: yes`, `Exo reads card's paragraph, checkbox, option and button labels ...: yes`, `the error names the block and the relationship: yes`, `card's paragraph rewrite is refused the same way, revision unchanged: yes`, `the page and its version stay ...: yes`, `after the refusal the tab title still follows the input: yes`, then `protected-binding: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The v0.9.1 page is written into the journal while Exosurface is stopped; the first turn after the restart takes the read.
- A refused call journals its own failed-call note after the tool result; the scenario waits for Exo's closing message after the result, not for the last journal line.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
