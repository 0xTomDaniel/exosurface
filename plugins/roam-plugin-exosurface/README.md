# Exosurface for Pi Roam

The plugin `exosurface.surfaces` for Pi Roam 1.11.0. Private, not published.

From the repository root, after `just setup`: `pnpm --dir plugins/roam-plugin-exosurface test` starts Pi Roam's offline test server with the plugin loaded.

A session's surface is its view `Surface`. People type in its lines, several in one line at once, and what they typed is kept on their device until it is saved. They tick, pick and set times and amounts in place; a time or an amount counts once they press Enter or leave it, and one half typed is lost with a reload. What does not work yet: a slider cannot be moved, and a check, a choice, a time or an amount inside a card or a toggle is drawn as plain text. Enter at a line's end or start makes a line, and a surface with nothing on it is written on right away: its first letter makes its first line (`editor/ahead.ts` shows a new line before it is saved). Exo reads it, puts blocks on it and changes their words with its three surface tools; a press of a button on it starts one turn of Exo's in that session, as the person who pressed. When Exo ends such a turn with words outside the surface, it is told once, in the same turn, to answer there; words that never reach the surface are kept with the act they answer. Subagents can read the surface, and only Exo itself changes it.

- `dispatch.ts`: an act is sent by keeping its row, in the transaction that keeps its changes. A session's acts go to Exo in that order, each once, also after a stop.
- `access.ts`: Pi Roam decides at each act. A person presses with Send on the session's agent; Exo changes the surface with the role its session's agents have there, Editor unless someone changes it, and as Viewer it still reads.
- `deliver.ts`: a person's act waits on the device until the server has decided it, and goes again under the same id. The next page that has the surface sends what a closed one left.
- `demo/surface-turns press` prints the turn Exo received and the new estimate; `once` loses the receipt of a press, `return` closes the only view while Exo works, `restart` stops and starts Pi Roam, and each prints what is left; `final-retry` prints an answer outside the surface, its one correction and what the surface shows; `denied` takes the right to change the surface from the person, then from Exo, and prints both refusals; `runtime` checks the page in light and dark. All need a headless Chromium shell in `PLAYWRIGHT_BROWSERS_PATH`; only the model is scripted.
- `threads-store.ts`: the comments on a surface's blocks. A comment is saved in the save of whoever posts it; `surface-threads.ts` gives a person's page all of them live, with what that person alone has read, and takes resolve, reopen and read. A removed block keeps its comments, and they are there again when it is.
- `demo/comments` has two people comment, read, resolve and reopen through the server's calls, restarts Pi Roam, and prints what each sees. It needs no browser; the page's boxes are not in it.
- `demo/surface open` opens a surface with one block of every kind on its live document, at 1100 and 390 pixels, and shows a change of Exo's on the open page. Same needs.
- `demo/letters` types in a field on a real Roam server, leaves in the turn of the last letter in each way (reload, close, Roam silent, its answers lost), comes back, and prints how many letters were lost, there twice or out of order, with and without `editor/kept-text.tsx`, the module a field types through (`KeptLetters` stands inside `OwnPage`, own-page.tsx). Same needs.
- `demo/editor` runs the surface editor on example content through all its drives in a real browser and holds every check and picture against `demo/baseline`; `demo/editor drive-26` only that one, `demo/editor serve` shows the page. What it runs: `demo/editor.ts`.

## How Pi Roam gets it

Pi Roam is handed `plugins/`, not this folder, and loads only the plugins that `plugins/package.json` lists. A file added to or removed from the BB plugin does not rebuild or restart anything, and open pages stay as they are. A change in this package waits until someone presses Apply. The running Roam must not be installed inside `plugins/`, so `pnpm exec pi-roam` from this package cannot install it: use a Roam of the same version installed elsewhere. This repository's own is in `tools/pi-roam/`.

`../roam-page-code/` holds what the package takes of the BB plugin's code, bundled by its `build.ts` into `built/`, which git ignores. Build it before you install the plugin, and again before an Apply after a change there or in the BB plugin's page code:

```sh
just setup-dependencies
pnpm --dir plugins/roam-plugin-exosurface run build
pi-roam plugin install /path/to/this/repository/plugins
```

The tests and the demos build it themselves. An install from a git address does not work, as it lacks `built/`: clone the repository, run the three commands above in the clone, and give `plugin install` the path of the clone's `plugins/`.

An Apply puts the new build into an open page without a reload, and the surface is drawn anew from what is saved. Words typed and not saved yet are lost. #436 is to make that loss smaller.

One A2UI and one zod serve the whole page, at the BB plugin's versions: `built/view.js` imports them, as a screen here does. Give every catalog a screen draws from to `bundleCatalogs` of `built/view.js`, or the next Apply fails on A2UI's element names.
