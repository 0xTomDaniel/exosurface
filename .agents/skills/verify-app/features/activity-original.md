# activity-original

Criteria:

- [pages-and-activity#acceptance-activity-commit](../../../../docs/specs/pages-and-activity.spec.html#acceptance-activity-commit)

Drive criterion: `pages-and-activity#acceptance-activity-commit`

## Sub-features

- `activity-original` The person asks for a soup recipe; Exo answers with page "Soup recipe" only, no words (revision 1). Exo then edits that page three times (`test/activity-original.ts`): changes "Simmer for 20 minutes." to "Simmer for 40 minutes." (2), removes "Salt to taste." (3), adds "Serve with bread." (4). The person opens the reply's card, the one the bridge put in the conversation for that reply, rendered as the app's `exo-surface` message directive beside the rendered surface panel.

## How to get to it (user POV)

- In BB: in the surface's conversation, press the page card under the reply that drew the page ("Soup recipe", "Page"). The dedicated activity view is not built yet ([README.md](./README.md#features)); the conversation's surface cards are the activity this drive uses, as `earlier-version` does.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces activity-original` sends through the mock BB to `host.ts`, the release owner and the real Pi CLI; reads each card from the bridge's `item.textClose` messages (`::exo-surface{surface revision action}`, validated whole); renders the card and the surface panel (`legacy/surface/app.tsx`) on the real `workspace`/`surfaceAt` RPCs (`legacy/surface/server.ts`, the version from `replayHistory`/`versionAt`, `legacy/surface/src/canvas-history.ts`).

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0.

Run: `.agents/skills/verify-app/scripts/verify-app drive activity-original`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/activity-original/activity-original.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Page-only reply.** `the reply: [...]` holds one card (`revision="1" action="drew"`), then `page-only (one card, Exo's words []): yes`.
- **Edited after.** `activity cards:` lists the drew card and three `edited` cards; `page in view after the edits: "Soup recipe Simmer for 40 minutes. Serve with bread."; edited yes`.
- **The original.** `opened the reply's card: "Earlier version · drawn <time>"; headings ["Soup recipe"]; page text "Soup recipe Simmer for 20 minutes. Salt to taste."`, then `the reply opens as the complete original, with the text the edits changed: yes` and `activity-original: ok`.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The bridge also closes a `[Tool request]` message and an empty one around the card: its marks of the tool call and of a turn ending with no words, not Exo's words.
- The edits end in words (the scripted model echoes the request), shown in the Exo block; the reply that drew the page has none.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
