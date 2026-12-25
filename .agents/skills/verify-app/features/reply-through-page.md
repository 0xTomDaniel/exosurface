# reply-through-page

Criteria:

- [pages-and-activity#acceptance-reply-through-page](../../../../docs/specs/pages-and-activity.spec.html#acceptance-reply-through-page)
- Clause [pages-and-activity#exo-block-page-only](../../../../docs/specs/pages-and-activity.spec.html#exo-block-page-only) (E11)
- Clauses [pages-and-activity#exo-block-one](../../../../docs/specs/pages-and-activity.spec.html#exo-block-one) (E1), [pages-and-activity#exo-block-opening](../../../../docs/specs/pages-and-activity.spec.html#exo-block-opening) (E8)

Drive criterion: `pages-and-activity#acceptance-reply-through-page`

## Sub-features

- `reply-through-page` On a page (Week plan, drawn with no closing words), the person asks where the tomatoes go. The scripted model first ends with words only; the pages extension sends that ending back (`exosurface-reply-refused`), the model draws Garden beds and ends with no words. The Exo block shows the bubble and none of those words; the page carries the answer. Then a model that only answers in words: sent back twice, its third ending shows as a last resort in the block of the page in view, and the journal records `exosurface-reply-miss`.

## How to get to it (user POV)

- In BB: on a page, send a message; when Exo first answers only in words, it is sent back to answer on the page before the turn ends; the person sees the page answer, not the words.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces reply-through-page` renders the panel (`legacy/surface/app.tsx`, `legacy/surface/src/exo-turn.tsx`) on the real `exo_send`/`exo_block` RPCs (`legacy/primary/server.ts`, `legacy/primary/src/exo-turn.ts`) and the refusal rule (`legacy/surface/src/turn-rules.ts`), carried out by the page extension's `agent_before_settle` (`legacy/surface/src/workspace-extension.ts`), run by the real Pi CLI.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive reply-through-page`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/reply-through-page/reply-through-page.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Sent back, then a page answer.** Observe exit 0, `journal: Exo ends with "In words: Garden beds."`, `journal: exosurface-reply-refused`, then the page drawn, `page in view: "Garden beds"`, `Exo block words: none` and `words-only ending sent back: 1 time(s); shown on screen: no; page carries the answer: yes`.
- **Bounded, never silent.** `last resort: sent back 2 time(s), miss recorded: yes`, with the words in the block.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The model is an offline stream scripted per message (`OPTCHAT_HOME/answers.json`, test/mock-bb.ts); what a real model does when sent back is live-only (the 3-arm evaluation).
- A drawn page tries revision 0 first, so a page drawn over an existing one shows a stale-revision tool result and a second call in the journal.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
