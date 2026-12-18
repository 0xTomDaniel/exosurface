# version-read

Criteria:

- [page-messages#acceptance-read-earlier-version](../../../../docs/specs/page-messages.spec.html#acceptance-read-earlier-version)
- [page-messages#acceptance-read-edited-version](../../../../docs/specs/page-messages.spec.html#acceptance-read-edited-version)
- [page-messages#acceptance-version-identity](../../../../docs/specs/page-messages.spec.html#acceptance-version-identity)

Drive criterion: `page-messages#acceptance-version-identity`

## Sub-features

- `version-read` The scripted model draws page trip (revision 1). With Exosurface stopped, two later versions of trip stored in A2UI v0.9.1 join the session journal (`test/version-history.ts`: Exo's redraw with a meter, a table and a text field, revision 2; the person's edit of the field, revision 3). After a restart Exo reads trip's version 2, draws page garden and edits it twice (revisions 4 to 6), then edits trip twice (7, 8). Exo (`test/mock-bb.ts` "read <ref>@<revision>") reads trip version 3 and garden version 5 by identity with `read_exosurface` `{page, version}`; the panel shows the same page and revision before and after. Exo edits trip again (9), Exosurface restarts, and Exo reads trip version 3 again. Then (director ruling on M9): Exo makes an equal-looking change to trip (10) and reads versions 9 and 10 (both exist, the same page) and garden version 10 (refused, naming garden's versions 4, 5, 6); an oversized change (over the 40000-character snapshot limit) is refused, the surface stays at revision 10 and trip version 3 reads as before; the person's explicit clear (`/workspace-clear`, revision 11), Exo draws trip again (12), and trip version 3 no longer reads, before and after a restart.

## How to get to it (user POV)

- In BB: nothing on screen. Exo reads an earlier version of a page by its page ref and the revision a result named for it; what it receives is the complete page as it was then.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces version-read` runs the real release owner and Pi, whose pages extension (`legacy/surface/src/workspace-extension.ts`, `read_exosurface` with `version`) reads the page history replayed from the session journal (`legacy/surface/src/canvas-history.ts`, `replayHistory`) through the snapshot format (`legacy/surface/src/snapshot-format.ts`, `readVersion`). The owner page store keeps every committed revision as stored (`src/pages.ts`, `page-versions/<revision>.json`, copied before anything replaces it) and reads a version the same way (`src/page-tools.ts` `read_exosurface` `{page, version}`, `src/snapshot-format.ts` `readVersion`); this drive does not reach it (no page-store tools in the BB path), `test/version-read.test.ts` does, including the same identity rule, the 1 MiB refusal and `clearPages` (an explicit clear; no owner command calls it yet).

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive version-read`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/version-read/version-read.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **What Exo received.** Each `Exo read <page> version <n> and received:` block is the tool result as Exo got it: a `Page <page>, version <n>` line, then the page in the snapshot format. Trip version 3 holds the meter, the table and `Ada  Lovelace` (two spaces) and not `Porto`; garden version 5 holds `Plant **tomatoes**.` and no note.
- **Outcomes.** Observe exit 0 and the lines `an equal-looking committed change is its own version ...: yes`, `an oversized change refused, ...: yes`, `after the clear and a new draw of trip, and again after a restart, trip version 3 no longer reads: yes`, `earlier v0.9.1 version 3, ...: yes`, `version garden's first edit made, ...: yes`, `no screen shows the versions read ...: yes`, `trip version 3 after the edit and the restart, ...: yes`, `the v0.9.1 journal entries stay exactly as stored: yes`, then `version-read: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The v0.9.1 versions are written into the journal while Exosurface is stopped, as entries written before A2UI 1.0 would be; the first turn after that restart also carries the pages extension's note of the person's stored edit, so the scenario's first read there (version 2) takes that turn.
- The page on stage shows the last turn's closing words under its title (the scripted model echoes its call); the scenario waits for them before it records the screen.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
