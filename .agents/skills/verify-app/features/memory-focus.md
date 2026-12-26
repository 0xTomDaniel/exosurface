# memory-focus

Criteria:

- [conversation-memory#acceptance-context-focus](../../../../docs/specs/conversation-memory.spec.html#acceptance-context-focus)

Drive criterion: `conversation-memory#acceptance-context-focus`

## Sub-features

- `memory-focus` Exo draws three pages the person keeps, then a notes page on stage with one page asked beside it; Exo edits the notes page twice and the person edits its note three times, the last note over 12,000 characters; then, with an OptChat agent at work, the person sends a follow-up (`test/memory-focus.ts`). Every request the model received is read back: the automatic page state each carried (the per-request "Machine state of the surface" message: `pageState` in `legacy/surface/src/turn-rules.ts`, placed by `legacy/surface/src/workspace-frame.ts`), which pages it holds in full, and Exo's own `update_exosurface` calls in the conversation.

## How to get to it (user POV)

- In BB: no screen shows it. It is what reaches the model with each request after the person keeps pages, edits the page in view and sends a follow-up.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces memory-focus` sends through the mock BB to `host.ts`, the release owner and the real Pi CLI, then reads the fake model's request log (`model-requests.jsonl`).

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive memory-focus`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/memory-focus/memory-focus.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **One page state per request.** One `request <n>: automatic page states 1; pages in full [["<ref>"]]` line per request; follow-up requests show `[["notes"]]`.
- **Complete and current.** Each follow-up request: `page in view notes: complete and current (<n> characters) yes; stale values []; other pages by name [...]`, then the summary line `... other pages by name: yes` and `memory-focus: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The scripted model answers the follow-up in words, so the pages extension sends it back twice (spec pages-and-activity E11): the follow-up makes three requests, each checked.
- Each follow-up request ends with OptChat's status line, the page state just before it; `test/memory-focus.test.ts` checks the place, the demo does not print it. The fake OptChat sends that line; the shipped runtime (`legacy/primary/src/native-optchat.ts`) keeps OptChat's own off the request.
- Exo's page calls appear more than once when the scripted model first tries a stale revision and retries; both stay in the conversation as Pi recorded them.
