# memory-navigation

Criteria:

- [conversation-memory#acceptance-parent-knows-child](../../../../docs/specs/conversation-memory.spec.html#acceptance-parent-knows-child)
- [conversation-memory#acceptance-memory-navigation](../../../../docs/specs/conversation-memory.spec.html#acceptance-memory-navigation)
- [conversation-memory#acceptance-missing-original](../../../../docs/specs/conversation-memory.spec.html#acceptance-missing-original)

Drive criterion: `conversation-memory#acceptance-memory-navigation`

## Sub-features

- `memory-navigation` One surface on the pinned stock OptChat (the plugin package.json `pi-optchat`), loaded through `dist/native-optchat.mts` (`test/memory-navigation.ts`). The person says hello, so the surface has a session and an archive. While Exo is stopped its session gains what the archive never saw: a page-only answer of two page draws recorded at the same instant (pages `trip@1`, `trip@2`) and, before it, a Pi summary whose originals are gone. Exo starts and adds those originals to OptChat's archive (`legacy/primary/src/archive-reconcile.ts`). The person asks for the first draft's exact words, the second's, an exact quote of the summarized discussion, then Exo restarts and the person asks for the first draft again. Each answer page shows what the model's `search`, `zoom` and `date` calls on OptChat's archive returned.

## How to get to it (user POV)

- In BB: ask Exo on a surface for the exact words of an earlier answer; the answer page is what you see. The archive itself is on no screen.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces memory-navigation` sends through the mock BB to `host.ts`, the release owner and the real Pi CLI with the real pinned OptChat, then reads the owner's pages and what the archive tools returned in the fake model's request log.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive memory-navigation`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/memory-navigation/memory-navigation.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Exact results and original time.** For each question the drive prints what `search`, `zoom` and `date` returned, then the answer page. Before and after restart: `search: 1 message contains "Ochre lantern itinerary"`, `zoom:` the `[Original · surface primary · conversation … · entry so-draws#0 · page trip@1 · 2026-11-03T09:15:00.000Z]` header and the original draw in full, `date:` its original time. The answer page reports where and when (`matches: 1`, the header, `date:`) without quoting the phrase.
- **Same instant, distinct sources.** The second draft resolves to `entry so-draws#1 · page trip@2` at the same time.
- **Honest gaps.** The quote answer opens `[Original missing · … · before entry k-orphan]`, says the originals cannot be quoted, and never gives the summary as the quotation.
- **Isolation and restart.** `every original zoom opened names its surface, primary: yes`, `one match, exact original text, page version and original time (2026-11-03T09:15:00.000Z) before and after restart: yes`, then `memory-navigation: ok`.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is). Also faked here: the session-only contributions are written into the stopped surface's Pi session by the fixture, as Pi records them; the model's "archive" answer calls search, zoom on the oldest hit and date, then draws where and when the match is, so the answer shows what the archive tools returned, not model reasoning; OptChat's compactor is the fake.

## Gotchas

- Page versions in the answer are the ones the page tool reported for those draws; the fixture's page store does not hold them.
- The original time prints in the machine's zone on the pages; the summary line prints it in UTC.
