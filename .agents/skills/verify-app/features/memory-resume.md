# memory-resume

Criteria:

- [conversation-memory#acceptance-compact-resume](../../../../docs/specs/conversation-memory.spec.html#acceptance-compact-resume)
- [conversation-memory#acceptance-archive-original](../../../../docs/specs/conversation-memory.spec.html#acceptance-archive-original)
- [conversation-memory#acceptance-commit-linked](../../../../docs/specs/conversation-memory.spec.html#acceptance-commit-linked)

Drive criterion: `conversation-memory#acceptance-compact-resume`

## Sub-features

- `memory-resume` One surface on the pinned stock OptChat (the plugin package.json `pi-optchat`) through `dist/native-optchat.mts` (`test/memory-resume.ts`), with Pi's compaction settings (the agent folder's `settings.json`: `COMPACTION` in `plugins/bb-plugin-exosurface/test/memory-resume.ts`, against the window `registerMain` in `plugins/bb-plugin-exosurface/legacy/primary/src/main-stream.ts` reports for the route) so Pi compacts on its own. The person has Exo draw a long page (60 lines, about 31,000 characters), write a toast on a page and edit it, then read the long page back whole: the read runs past OptChat's 30,000-character archive cap and takes Pi past its threshold, so Pi compacts as that turn ends (a real Pi automatic compaction; the scripted model answers its summary request). On that compaction `native-optchat.ts` appends the originals OptChat's archive holds shortened or lacks, in full, through the archive OptChat holds (`watchArchives` in `legacy/primary/src/archive-reconcile.ts`). The person continues with a long message and, in the same session (no restart), asks for the middle of the long read; then starts a packing list and adds the tent, Exo restarts (owner and bridge), and the person follows up and asks for the toast's first wording.

## How to get to it (user POV)

- In BB: a long conversation on one surface, a restart, then a follow-up and questions about earlier reads and page answers. What reaches the model and what the archive tools return are on no screen; the answer pages are.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces memory-resume` drives the mock BB to `host.ts`, the release owner and the real Pi CLI with the real pinned OptChat.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive memory-resume`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/memory-resume/memory-resume.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Post-restart request.** Printed message by message: system, Pi's one compaction summary (`PI-SUMMARY: the person asked:` with the earlier messages, the read's turn as `Turn Context (split turn)`), then the route message, the middle's recovery, the packing list draw, the tent edit and `Where were we?` in order, then one page state with the packing list and the tent; the long read is not in it.
- **Recovered long read, no restart.** `search` finds the full original (`echo`), `zoom` returns it in two pages under `[Original · surface primary · conversation … · entry … · <time> · in full; the archive held it shortened]`, `date` its original time; the line `recovered whole from 2 zoom pages, middle included: yes`.
- **Exact sourced reply.** `zoom` of the draw's result names `Surface revision 2: drew page harbour_toast`, `read_exosurface` returns `Page harbour_toast, version 2` holding the exact passage and not the later edit; the answer page cites that version. Then `memory-resume: ok`.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is). Also faked here: the model and Pi's summarizer (the scripted model's summary lists the person's messages it was asked to summarize); the "archive" answer calls search, zoom (every page; for a call, its result first), read_exosurface and date by rule, so the answer shows what the tools returned, not model reasoning.

## Gotchas

- The thresholds are tuned to the fixture's message sizes; a much larger system prompt or tool set moves where Pi compacts (the test then fails on the summary literal).
- In-session recovery hooks OptChat's `Memory.open` (to reach the archive OptChat holds) and runs at Pi's `session_compact` for entries OptChat logged before the run, and at the run's `agent_settled` for the run's own, so nothing OptChat is still to log is appended twice.
