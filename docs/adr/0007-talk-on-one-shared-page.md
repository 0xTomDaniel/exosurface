# Talk on one shared page, in Pi Roam

Pages that come and go with the topic cannot be built on for days, and a page that lasts fills up with talk that does not. We chose one page that people and Exo both edit, where anything passing hangs on the block it is about: comments, requests and Exo's marks. We build it in Pi Roam, and BB stays supported through the same host-free modules. The behavior is [shared page](../specs/shared-page.spec.html).

Exo changes the page without asking first. That is only comfortable because each change is marked and reversible in one press, and because a person can keep what must not change.

## Why Pi Roam?

A shared page needs storage, permissions, live updates and merging text for people and an agent alike, and a screen with no conversation beside it. Pi Roam offers all of these to plugins, with one permission system for people and agents. In BB a plugin gets a database and would have to build the rest, and we found no way to replace the conversation. BB has the larger community and already runs Exo in the background; Pi Roam is young, and what we build on may change.

## Considered options

- **A chat beside the page.** Familiar, but a second place to talk, and the reasons behind the page end up where the page is not.
- **Ask the person to accept each change.** More presses and no more safety once every change can be reversed.
- **Everything a person writes is protected.** Quick notes and finished requests could never be cleared away.
- **Keeping a block freezes all of it.** A page used every day would quietly stop being updated. So the first press holds words and place, and the second holds the value too.
- **A block type for answers.** It pulls Exo back to writing text where a table or a changed line would say it better.
- **A page format of its own.** A2UI and the snapshot format already hold the pages people kept, with stable refs. A trial showed that a page can be edited in place while it stays A2UI, drawn by the official packages.
- **Move to Pi Roam and leave BB.** Simpler, but two real hosts are what keep the modules free of either one.

## Consequences

- One document now has two ways to edit it, by hand and in snapshots, as [ADR 0003](0003-pages-as-semantic-conversational-documents.md) expected. Moves, edits made at the same time and what a version holds have to be settled before anything else is built on them.
- Every row and bullet needs a ref of its own, and drawing a change must not redraw the page a person is typing in.
- Without a step to accept, a removal nobody notices is the main risk. Marks, responses and the list of removed blocks have to make removals easy to see.
- Exo looks at the page far more often than it says something. When it stays quiet is part of the product.
