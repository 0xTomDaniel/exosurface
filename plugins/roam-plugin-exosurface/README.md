# Exosurface for Pi Roam

The plugin `exosurface.surfaces` for Pi Roam 1.11.0. Private, not published.

## Setting it up

Once the plugin is on a Pi, an owner picks Exo as its Start app, once: Preferences, This Pi, Start app, Exo. From then on everyone who opens the Pi lands on their own Home in Exo. Until then the sidebar tells owners, and only them.

## Where things are kept

Each person has one private place, a workspace of the kind `exosurface.surfaces.place`, named Exo. A surface is a session directly inside a place, whatever its name; Home is the one the plugin's own records name. Only the plugin makes places.

An owner of the whole Pi can open every place, as Pi Roam lets owners do everywhere. Someone given one surface can open that one, and nothing else in its place.

The sidebar lists less than a person can open. A surface is listed for whoever has a role on that surface itself, alone or through a group: its maker, and those it was shared with. A role on a whole place, or owning the Pi, opens every surface in it, the maker's Home included, and lists none of them. So another person's Home is listed only when that Home itself was shared. This hides, it does not lock. Below the person's own Home the latest activity comes first, by Pi Roam's own time for a session: its newest input or final answer, never an opening or a renaming.

Whoever loses access to a surface loses its row at once, and the surface if it is in view. A share given to or taken from someone who can open the surface anyway, an owner of the Pi or someone with a role on the whole place, shows in their list at that surface's next change or when they open Exo again.

A row, Home's too, has Pi Roam's own mark while Exo is working there, by Pi Roam's live status of the session. It goes when the turn ends, fails or is stopped. A session's worker killed mid-turn leaves its mark until the next press on that surface or a start of the server: the press was tried, the start is only read in Pi Roam's code.

Nobody deletes or archives a person's Home, or the place it is in: not the person, not an owner of the Pi, not an agent. A thing of the plugin's lives in each Home, and Pi Roam refuses to remove or archive what holds it while a switch of the plugin's, Exo Homes stay, is locked in the Pi's configuration. The plugin's server puts that lock into the Pi's own `pi.json`: one entry under `kinds`, everything else in the file byte for byte as it was, and again when it is taken out. A file that is broken, read-only or another user's is left alone; Homes are then not kept, and the server's log and the switch's own settings say why. Homes made before this are kept from the server's next start. A Home can still be renamed and moved. `home/stays/` has all of it.

What it does not stop: server code of an installed plugin; anyone who may delete a Home while an owner has this plugin switched off, though the Homes still there are kept again once it is on; a removal while the lock is not in the configuration, which whoever may write `pi.json` can bring about for a moment; and one made right after a Home was made or its thing was moved out, before the server has put the thing there, some milliseconds later. 1000 Homes are kept on one Pi, the first ones made; the log and the switch say when there are more.

What people read is Pi Roam's own, and not all of it helps. Where it refuses it says "Something in it is kept by pi.json: move it out first.", though what is moved out comes right back. Someone who deletes or archives the Home they have in view reads nothing at all: that same Home comes up again, in Exo or in the coding app.

If a Home is archived or removed all the same, Exo says so and makes no other. An archived one comes back once it is restored in Pi Roam.

A person's Home is made once: a new opening waits for the one before it, and a recorded Home is never replaced. Should two openings overlap all the same (Pi Roam waits at most 30 seconds for the one before), both end at one Home, but an ordinary surface named Home, or an empty place, can be left over. Exo never removes it.

New surface makes a session named New surface in the person's own place, as that person, with their session defaults; Pi Roam decides whether they may. Refused, they stay where they are and read why. A making that stopped anywhere goes on with the same session at the next press, also after a reload or a start of the server, until a window has shown it. Someone who went to another surface while it was made is not pulled back: the new one is in the sidebar. A half-made one that was renamed or archived before that press is left alone, and the press makes another. A surface deleted for good ends the press that made it, and nothing of the session is kept: Try again then makes none, and New surface pressed again makes one. Two limits: deleted after a stop between its making and the save of its id, it can't be known by its press, whose Try again makes another; and when a making stops or is refused after the server's clock was set back, an older surface still named New surface may be opened instead. Home is still a placeholder nobody can write on: shown of a refusal is that Home stays the same mounted page, not that words written there survive.

## The surface of a session

A session's surface is its view `Surface`. Exo reads it by section, searches it, puts blocks on it, changes their words and replies in the threads of comments with its five surface tools; a press of a button on it starts one turn of Exo's in that session, as the person who pressed, with the whole section of the button and an index of all sections; so does a comment, a reply in its thread, and a request in the person's own words. When Exo ends such a turn with words outside the surface, it is told once, in the same turn, to answer there; words that never reach the surface are kept with the act they answer. Subagents can read the surface, and only Exo itself changes it. Exo's app still shows a placeholder where the surface will be.

- `dispatch.ts`: an act is sent by keeping its row, in the transaction that keeps its changes. A session's acts go to Exo in that order, each once, also after a stop.
- A session deleted for good takes everything of its surface with it; an archived one keeps it all. Pi Roam tells only plugins that are there: a session deleted while this one is not installed leaves its surface's words on the server's disk, where nobody can open them through Pi Roam. `demo/cleanup` shows both ends.
- `access.ts`: Pi Roam decides at each act. A person presses with Send on the session's agent; Exo changes the surface with the role its session's agents have there, Editor unless someone changes it, and as Viewer it still reads.
- `report.ts`: what becomes of each act, live and from saved rows: saved, taken when Exo begins, then how it ended, or why it failed in a sentence for the person. `ending.ts` tells the begin and the end from the session's worker.
- `deliver.ts`: a person's act waits on the device until the server has decided it, and goes again under the same id. The next page that has the surface sends what a closed one left.
- `demo/insert` puts one of every kind of block on a surface as Exo, sends that operation twice, tries one that is refused, and prints the outcomes and the surface.
- `demo/moves` moves a line, a section, a step, a row, a bullet and a column's line, takes each back, and prints the order of the refs before, after and after the undo.
- `demo/surface-turns press` prints the turn Exo received and the new estimate; `once` loses the receipt of a press, `return` closes the only view while Exo works, `restart` stops and starts Pi Roam, and each prints what is left; `finished-change` changes a time, finishes it and prints the one turn and the note Exo adds unasked; `together` changes a quantity and leaves it, then types a note while Exo puts a breakdown above it, and prints both pages; `sections` presses a button in one section and prints the request Exo received, the other section it read and what its search found; `final-retry` prints an answer outside the surface, its one correction and what the surface shows; `denied` takes the right to change the surface from the person, then from Exo, and prints both refusals; `comment` sends two comments and a request and prints the threads and the surface; `follow` prints what the open page hears of a press that is answered and of one that fails; `runtime` checks the page in light and dark. All need a headless Chromium shell in `PLAYWRIGHT_BROWSERS_PATH`; only the model is scripted.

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

## Trying it

From the repository root, after `just setup`:

- `plugins/roam-plugin-exosurface/demo/home` shows opening Home in a real headless Chromium, step by step.
- `plugins/roam-plugin-exosurface/demo/home-stays` shows a person, an owner of the Pi and an agent with Admin each trying to delete and archive a Home and its place.
- `plugins/roam-plugin-exosurface/demo/navigation list` shows what the sidebar lists, and `demo/navigation saved-work` moving between surfaces, which does not show saved work yet.
- `plugins/roam-plugin-exosurface/demo/new-surface refused` shows Pi Roam refusing a new surface and a half-made one gone on with, and `demo/new-surface new` a new one opened, without its writing area yet.
- `plugins/roam-plugin-exosurface/demo/working` shows the mark on a surface left while Exo works there, and gone once Exo is done.
- `pnpm --dir plugins/roam-plugin-exosurface test` runs the tests on Pi Roam's offline test server.

All take the Chromium that `CHROMIUM_BIN` names, else Playwright's headless shell (`PLAYWRIGHT_BROWSERS_PATH`, or its usual folder).

A new demo's launcher starts its command through `demo/in-own-root`, which lets Pi Roam's server start in the QC sandbox too.
