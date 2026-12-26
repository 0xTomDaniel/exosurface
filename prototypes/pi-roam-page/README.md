# A shared page of blocks, in Pi Roam

An evolutionary prototype for moving Exosurface to Pi Roam: one page of blocks that a person and their agent both edit,
with no separate chat. The owner used it on real work and changed it as he went. The decisions behind it, the acceptance
criteria and the order of work are in the migration issue. It is not product code yet and passes none of this repo's gates.

![One round of the agent's changes, each marked and reversible](images/one-round.png)

| Path | What it is |
| --- | --- |
| `page.html` | The whole page, one file, running as a Pi Roam HTML widget. Its state is the page. |

Its browser tests, its server and the parts of the page that have moved: [the surface editor's parts](../../plugins/roam-plugin-exosurface/PARTS.md).
The Pi Roam plugin it was tried in is in the history, at `487f5512bd6d`.

In the prototype the agent is called Pi. In Exosurface it is Exo.

## Run it

- See it on example content: `plugins/roam-plugin-exosurface/demo/editor serve`. The mockup of the shared page spec shows this.
- Test it: `plugins/roam-plugin-exosurface/demo/editor`

## What it does not do yet

- **Storage:** the page is one saved object and the last save of a block wins. Typing by two people does not merge.
- **Keep is not enforced against the agent.** The page stops a person from removing a kept block; for the agent it was only a rule in the plugin's guide.
- **Groups:** a round of changes is known, but not which comment or edit each change responds to.
- **One page per session**, and dragging a heading leaves its section behind.
- **Every look is a full agent turn.**
- **`ask` blocks and their `answered` flag** are left over from an earlier idea. Answers are ordinary blocks; don't build on them.

A second control, Hide chat, is not here: it needed a copy of one of Pi Roam's own source files, and that package
declares no license. The page needs its own way to stand without the chat.
