# A shared page of blocks, in Pi Roam

> **This is an old trial, not Exo as it is today.** To set up Exo, go to [Set up Exo on Pi Roam](https://github.com/0xTomDaniel/exosurface/blob/main/docs/setup.md) on `main`. This branch stays only as a record: it was made against Pi Roam 1.10.0 and has a **New page** button in Pi Roam's own Coding screen, not Exo's Home.

An evolutionary prototype for moving Exosurface to Pi Roam: one page of blocks that a person and their agent both edit,
with no separate chat. The owner used it on real work and changed it as he went. The decisions behind it, the acceptance
criteria and the order of work are in the migration issue. It is not product code yet and passes none of this repo's gates.

![One round of the agent's changes, each marked and reversible](images/one-round.png)

| Path | What it is |
| --- | --- |
| `page.html` | The whole page, one file, running as a Pi Roam HTML widget. Its state is the page. |
| `plugin/` | A Pi Roam plugin: **New page** in the sidebar makes a session with a blank page. `guide.ts` tells that session's agent how to work on the page, and documents the state. |
| `test/` | 21 browser tests of the page, against a stub of the widget API. |

In the prototype the agent is called Pi. In Exosurface it is Exo.

## Run it

- Try it: install `plugin/` as a Pi Roam plugin (made against 1.10.0), then press **New page**.
- See it without Pi Roam, on example content: `node prototypes/pi-roam-page/serve.mjs`. The mockup of the shared page spec shows this.
- Test the page: `CHROMIUM_BIN=<a Chromium-based browser> node test/run.mjs`
- Test the plugin, with Pi Roam 1.10.0 installed next to it:
  `CHROMIUM_BIN=<browser> node --import @earendil-works/pi-roam/v1/testing/register --test plugin/test/pages.test.ts`
- After changing `page.html`: `node plugin/make-page.mjs`

## What it does not do yet

- **Storage:** the page is one saved object and the last save of a block wins. Typing by two people does not merge.
- **Keep is not enforced against the agent.** The page stops a person from removing a kept block; for the agent it is only a rule in `guide.ts`.
- **Groups:** a round of changes is known, but not which comment or edit each change responds to.
- **One page per session**, and dragging a heading leaves its section behind.
- **Every look is a full agent turn.**
- **`ask` blocks and their `answered` flag** are left over from an earlier idea. Answers are ordinary blocks; don't build on them.

A second control, Hide chat, is not here: it needed a copy of one of Pi Roam's own source files, and that package
declares no license. The page needs its own way to stand without the chat.
