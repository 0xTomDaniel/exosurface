# literal-input

Criteria:

- [page-messages#acceptance-value-fidelity](../../../../docs/specs/page-messages.spec.html#acceptance-value-fidelity)
- Boundary [page-messages#boundary-snapshot](../../../../docs/specs/page-messages.spec.html#boundary-snapshot)

Drive criterion: `page-messages#acceptance-value-fidelity`

## Sub-features

- `literal-input` The scripted model draws "Trip notes" with one multiline input. The person types into it two spaces, `Line one ends with `, a backslash followed by n, ` literally`, a line break, `Line two` and two spaces. The person then asks "Tidy my notes page"; the scripted model (`test/mock-bb.ts` "rewrite <ref>") reads the page with `read_exosurface` and writes back exactly the snapshot text it read with `update_exosurface`. What Exo read and wrote of the input's line, and what the input holds once the panel is opened afresh on the rewritten page.

## How to get to it (user POV)

- In BB: type into a multiline field on a page with spaces at both ends, a backslash then n and a line break, then ask Exo for a change that leaves the page as it is; the field holds exactly what was typed.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces literal-input` renders the panel (`legacy/surface/app.tsx`) on the real `exo_send`/`workspace`/`edit` RPCs and the release owner's Pi, whose page tools (`legacy/surface/src/turn-rules.ts`, registered by `legacy/surface/src/workspace-extension.ts`: `read_exosurface` reads with `surfaceSnapshot`, `update_exosurface` changes with `changeMessages`) go through the snapshot format (`legacy/surface/src/snapshot-format.ts`). `test/snapshot-reading.test.ts` proves the text rule on that format.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive literal-input`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/literal-input/literal-input.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **What Exo read and wrote.** `Exo read:` and `Exo wrote:` show the input's snapshot line, its value written as the snapshot format writes text (`legacy/surface/src/snapshot-format.ts`, `SNAPSHOT_FORMAT`), then `the snapshot it read, unchanged: yes`.
- **The input after the rewrite.** Observe exit 0, `input after the rewrite: "  Line one ends with \\n literally\nLine two  "`, `leading spaces: kept; trailing spaces: kept; backslash then n: kept; line break: kept`, `exactly the characters typed: yes`, then `literal-input: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- Exo ends with words after changing the page, so the pages extension sends them back once (`REMARK`, `legacy/surface/src/turn-rules.ts`); the scripted model ends with the same words, `Rewritten as read.`, which the scenario waits for on the page.
- The input is read from the panel opened afresh after the rewrite: a field the person last typed into keeps its typed text on screen while the page changes under it, so only a fresh view shows the committed value.
- The person's edit reaches Exo first as the pages extension's note of page edits (`describeEdits`); that note is not the snapshot format and is not what this drive checks.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
