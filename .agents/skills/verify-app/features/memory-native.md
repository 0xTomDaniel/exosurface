# memory-native

Criteria:

- [conversation-memory#acceptance-native-history](../../../../docs/specs/conversation-memory.spec.html#acceptance-native-history)
- [conversation-memory#acceptance-index-scope](../../../../docs/specs/conversation-memory.spec.html#acceptance-index-scope)
- [conversation-memory#acceptance-trunk-shared](../../../../docs/specs/conversation-memory.spec.html#acceptance-trunk-shared)
- [conversation-memory#acceptance-local-reasoning](../../../../docs/specs/conversation-memory.spec.html#acceptance-local-reasoning)

Drive criterion: `conversation-memory#acceptance-native-history`

## Sub-features

- `memory-native` Two surfaces on the pinned stock OptChat (the plugin package.json `pi-optchat`), loaded through `dist/native-optchat.mts` (`test/memory-native.ts`). On Home the person sends a request over 6,000 characters Exo answers only on a page, asks for an edit, proposes, corrects, agrees an exception and rejects an alternative with its reason, then asks for a recommendation. On a second surface the person states another plan, then asks to continue it. Each follow-up request is printed as the native history it carried, then the answer page each surface rendered.

## How to get to it (user POV)

- In BB: the history is not on any screen; the answer page is. Send the conversation on Home, then ask for the recommendation.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces memory-native` sends through the mock BB to `host.ts`, the release owner and the real Pi CLI with the real pinned OptChat, then reads the fake model's request log (`model-requests.jsonl`) and the owner's pages.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive memory-native`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/memory-native/memory-native.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Native history.** `Home follow-up request: native history, in order` lists the long request (shortened in print only, with its length), the `update_exosurface` draw, `Add the shed`, the edit, the four discussion lines, then the follow-up.
- **Answers grounded in it.** `rendered answer on Home:` shows `superseded:` the proposal, `decision:` the correction, `exception applied:` the agreed exception and `still rejected:` the alternative with its reason, then the `Home's answer, decided by rule ...: yes` line; the second surface's answer shows only its own plan.
- **Scope.** `long request whole: yes; injected archive view or summary: no; other surface transcript: no; OptChat archived the long request: yes`, then `memory-native: ok`.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is). Also faked here: Home's "decide" answer is a fixed rule over the person's messages its request carried (last proposal or correction decides, exception applies, rejection keeps its reason), so it proves the correction and exception reached the model in order, not that a live model applies them (live-only); the second surface's "recall" answer lists the earlier messages naming its topic; OptChat's compactor model is the fake and is not triggered by this short run.

## Gotchas

- The second surface's words-only answers are sent back by the pages extension (spec E11), so its history holds those send-backs too, as Pi recorded them.
- Nested (child) surfaces do not exist in the product; child-reads-parent is follow-up #363.
