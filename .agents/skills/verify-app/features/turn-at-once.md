# turn-at-once

Criteria:

- [pages-and-activity#acceptance-press-to-top](../../../../docs/specs/pages-and-activity.spec.html#acceptance-press-to-top)
- [pages-and-activity#acceptance-exo-block-latest](../../../../docs/specs/pages-and-activity.spec.html#acceptance-exo-block-latest)
- [pages-and-activity#acceptance-live-activity-ends](../../../../docs/specs/pages-and-activity.spec.html#acceptance-live-activity-ends)

Drive criterion: `pages-and-activity#acceptance-live-activity-ends`

## Sub-features

- `press` On page "Week plan", after an earlier turn ("and the roses"), the person types "Grace" in Who and presses "Book".
- `send` The person then sends "and Saturday too" from the floating input.

Before each, the provider bridge starts again and its first attach to the owner is held 1.5 s, so Exo's turn begins late (`test/turn-at-once.ts`).

## How to get to it (user POV)

- In BB: open the Exo tab, press a button on a page Exo drew, or send a message, and watch the Exo block, the status line, the page and its strip until Exo has finished.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces turn-at-once` renders the Exo tab (`app.tsx`) on the real `server.ts`, `host.ts`, release owner and Pi CLI, and looks at the screen every 5 ms from the click.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive turn-at-once`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/turn-at-once/turn-at-once.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Each act.** `--- press "Book" (Who: Grace), first attach held 1.5 s: yes; accepted <n> ms after the click ---`, then one line per change of the screen: bubble, working line, words, status, page and strip live or inert. The same for `send "and Saturday too"`.
- **The rule.** After each, `shown as working from its acceptance until its turn ended, no earlier turn and no live page in between: yes`; `NO` is followed by the screens that broke it.
- **The end.** `turn-at-once: ok`, exit 0.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The times differ from run to run: assert on the `yes` lines, not on them.
- Before the act is accepted the block still shows the earlier turn; a pressed page is inert from the click on.
- At the end the page may be live a few ms before the block's new words are drawn; the earlier words never come back.
- Refusals, late answers and a turn that never starts are not driven here: `test/turn-reports.test.ts`.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
