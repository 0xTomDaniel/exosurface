# closing-remark

Criteria:

- [pages-and-activity#acceptance-closing-remark](../../../../docs/specs/pages-and-activity.spec.html#acceptance-closing-remark)
- Clauses [pages-and-activity#exo-block-page-only](../../../../docs/specs/pages-and-activity.spec.html#exo-block-page-only) (E11, the second look at a changed page's words), [pages-and-activity#exo-block-opening](../../../../docs/specs/pages-and-activity.spec.html#exo-block-opening) (E8)

Drive criterion: `pages-and-activity#acceptance-closing-remark`

## Sub-features

- `silent correction` Scripted: Exo's closing words repeat the page, and it ends with no words when sent back.
- `words kept` Scripted: Exo keeps its closing words when sent back.

## How to get to it (user POV)

- In BB: on a page, send a message Exo answers by changing a page and ending with words; the send-back (journal `exosurface-remark-returned`) is E11's, the remark's place E8's.
- On this box (no BB): the tail of `plugins/bb-plugin-exosurface/demo/surfaces reply-through-page` (after the words-only steps of [reply-through-page](./reply-through-page.md)): the same panel, RPCs and real Pi CLI; the rule is in `legacy/surface/src/turn-rules.ts`, carried out by the page extension's `agent_before_settle` (`legacy/surface/src/workspace-extension.ts`).

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive closing-remark`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/closing-remark/closing-remark.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Silent correction.** Exit 0; for "What about Sunday?": `journal: Exo ends with "Sunday is free: nothing is booked."`, `journal: exosurface-remark-returned`, `journal: Exo ends with no words`, `Exo block words: none` and `changed page with words: sent back 1 time(s); ... shown 1 time(s); remark under the title: none` (the first ending never shows).
- **Words kept.** For "And if it rains on Sunday?": one `exosurface-remark-returned`, both endings the same words, and `remark "I can move the picnic indoors if you want." under the title: yes; shown 1 time(s)` (no second send-back).
- **No send-back without words.** The page drawn with no closing words (Week plan, Garden beds) has no `exosurface-remark-returned`; the words-only fallback (two refusals, then the miss) is unchanged.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The model is an offline stream scripted per message (`OPTCHAT_HOME/answers.json`, test/mock-bb.ts: `page: <title> | <words> | <lines> | <second ending>`); what a real model keeps when sent back is live-only.
- A drawn page tries revision 0 first, so the journal shows a stale-revision tool result and a second call before the ending.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
