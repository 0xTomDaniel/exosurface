# roam-home

Criteria:

- [roam-home#acceptance-first](../../../../docs/specs/roam-home.spec.html#acceptance-first)
- [roam-home#acceptance-list](../../../../docs/specs/roam-home.spec.html#acceptance-list)
- [roam-home#acceptance-working](../../../../docs/specs/roam-home.spec.html#acceptance-working)
- [roam-home#acceptance-finished](../../../../docs/specs/roam-home.spec.html#acceptance-finished)
- [roam-home#acceptance-refused](../../../../docs/specs/roam-home.spec.html#acceptance-refused)
- [roam-home#acceptance-home-stays](../../../../docs/specs/roam-home.spec.html#acceptance-home-stays)
- [roam-home#acceptance-new](../../../../docs/specs/roam-home.spec.html#acceptance-new)
- [roam-home#acceptance-home](../../../../docs/specs/roam-home.spec.html#acceptance-home)
- [roam-home#acceptance-switch](../../../../docs/specs/roam-home.spec.html#acceptance-switch)
- [roam-home#acceptance-link](../../../../docs/specs/roam-home.spec.html#acceptance-link)
- [roam-home#acceptance-name](../../../../docs/specs/roam-home.spec.html#acceptance-name)
- [roam-home#acceptance-rename](../../../../docs/specs/roam-home.spec.html#acceptance-rename)
- [roam-home#acceptance-rename-race](../../../../docs/specs/roam-home.spec.html#acceptance-rename-race)
- [roam-home#acceptance-trash-delete](../../../../docs/specs/roam-home.spec.html#acceptance-trash-delete)
- [roam-home#acceptance-trash-undo](../../../../docs/specs/roam-home.spec.html#acceptance-trash-undo)
- [roam-home#acceptance-trash-gone](../../../../docs/specs/roam-home.spec.html#acceptance-trash-gone)
- [roam-home#acceptance-trash-open-page](../../../../docs/specs/roam-home.spec.html#acceptance-trash-open-page)
- [roam-home#acceptance-trash-late-words](../../../../docs/specs/roam-home.spec.html#acceptance-trash-late-words)
- [roam-home#acceptance-trash-exo-working](../../../../docs/specs/roam-home.spec.html#acceptance-trash-exo-working)
- [roam-home#acceptance-trash-exo](../../../../docs/specs/roam-home.spec.html#acceptance-trash-exo)
- [roam-home#acceptance-trash-not-theirs](../../../../docs/specs/roam-home.spec.html#acceptance-trash-not-theirs)
- [roam-home#acceptance-trash-list](../../../../docs/specs/roam-home.spec.html#acceptance-trash-list)
- [roam-home#acceptance-trash-restore](../../../../docs/specs/roam-home.spec.html#acceptance-trash-restore)
- [roam-home#acceptance-trash-restore-shared](../../../../docs/specs/roam-home.spec.html#acceptance-trash-restore-shared)
- [roam-home#acceptance-trash-again](../../../../docs/specs/roam-home.spec.html#acceptance-trash-again)
- [roam-home#acceptance-trash-gone-off](../../../../docs/specs/roam-home.spec.html#acceptance-trash-gone-off)
- [roam-home#acceptance-trash-archived](../../../../docs/specs/roam-home.spec.html#acceptance-trash-archived)
- [shared-page#acceptance-new-page-session](../../../../docs/specs/shared-page.spec.html#acceptance-new-page-session)
- [shared-page#acceptance-new-page-here](../../../../docs/specs/shared-page.spec.html#acceptance-new-page-here)
- [shared-page#acceptance-page-lasts](../../../../docs/specs/shared-page.spec.html#acceptance-page-lasts)
- [shared-page#acceptance-no-chat](../../../../docs/specs/shared-page.spec.html#acceptance-no-chat)
- [shared-page#acceptance-empty-again](../../../../docs/specs/shared-page.spec.html#acceptance-empty-again)

Drive criterion: `roam-home#acceptance-first`

## Sub-features

- `first` a signed-in person opens Pi Roam, whose Start app is Exo, and lands on their own Home session at its own address; the sidebar lists Home once, with a Home icon.
- `reopen` closed and opened again: the same Home.
- `at-once` two windows opened together the first time: one Home. Another person has another Home.
- `decoy` a session that is only named Home is never taken for it.
- `unreadable` a Home that is archived or removed is reported, and no other is made.
- `stays` nobody deletes or archives a Home or the place it is in, through Pi Roam's own screens or an agent's tools; the same Home opens afterwards with its saved work; nor does Exo itself from inside a Home or a surface, where it moves nothing and changes no model, folder or view either, and never renames a Home ([home-stays](../../../../docs/specs/roam-home.spec.html#home-stays)).
- `sign-in` while Pi Roam offers a surface no model, the page says above it that Exo needs one, with this Exo's address and one button, which opens Pi Roam's own sign-in over the page; whoever may not add a provider reads that an owner needs to. It goes without a reload once there is a model. The provider of the surface's model is named when it is not signed in, also while another is, with a button to its own settings in Pi Roam; until then what a person asks waits, unless the start model can be asked.
- `choice` once there are models and nobody chose one, "Choose a model for Exo" stands in the same place: Pi Roam's own picker, and Use this model, which makes the pick the default for new sessions. Until then what a person asks waits, saved, "Exo waits for a model" stands at the circle, and no model is asked; after it, what waited is answered, each once and in order, and of Exo's own looks at finished changes at most one comes.
- `drawn anew` new page code is applied while a person reads a long surface with no cursor in it: the same lines stand at the same place.
- `list` the sidebar: what it lists ([listed](../../../../docs/specs/roam-home.spec.html#listed)), in what order ([order](../../../../docs/specs/roam-home.spec.html#order)), and what happens when access ends.
- `switch` a row, a link, Back and a reload open the surface in the one tab, each with its title and what was written on it; the start address opens Home.
- `search` a hit of Pi Roam's message search (Ctrl+K) opens a surface as a surface, and a coding session at its message; Pi Roam's Inbox uses the same link. No demo: `plugins/roam-plugin-exosurface/test/search-hits.test.ts` plays it.
- `itinerary` a surface with blocks and values is whole after New surface and back, and reopened it shows them and the Exo circle, with no chat.
- `emptied` a used surface that was emptied and opened again has its title at the top and an empty writing area, with no starter line.
- `working` a surface where Exo works has a mark on its own row, Home included; it stays when the person switches away or reloads, and goes when the turn ends, fails or is stopped.
- `new surface` New surface opens a session named New surface at once, selected just below Home, in the same tab, blank and with the cursor on it: letters typed at once are its first line. Refused by Pi Roam: Home stays as it was, its words too, with the reason and Try again. A making that stopped halfway goes on with the same session at the next press.
- `naming` a surface's name ([naming](../../../../docs/specs/roam-home.spec.html#naming)): one named from its first request, one whose naming call fails, and names a person types at the title, before that request and while Exo's name is on its way. The title and the row show the same name. Refused, the saved name is back with the reason at the foot. A Home's title, and any title for who may only view, cannot be typed in.
- `trash` Delete in the menu of a surface's row puts it in Trash: it leaves the sidebar, and a message says when it is gone for good, with Undo, which brings it back. Trash, in the sidebar, lists what the person may restore, each with that time and Restore: their own, and what others deleted where Pi Roam lets them restore it. Someone a surface was only shared with sees neither. All of it works by keyboard alone and by touch. At that time it is deleted by itself; one that could not be deleted yet stays listed, says so, and has no Restore. Home's row has no such menu.
- `trash stops` a page that has the surface open as it goes to Trash says so, and until when, also to someone it is shared with; it takes no writing, and words that had not reached the surface stand there to copy, also after a reload of that tab. What Exo was at, and what waited behind it, is stopped: after Restore it stays so, with Try again, until a person asks. Exo itself deletes and restores nothing.

## How to get to it (user POV)

- In Pi Roam: an owner picks Exo once as Start app (Preferences, This Pi). From then on, open the Pi's address.
- On this box: `plugins/roam-plugin-exosurface/demo/home` plays the first five, `sign-in`, `choice` and `drawn anew` in a real headless Chromium on Pi Roam's offline test server, with the plugin loaded as a Pi loads it. `demo/home-stays` plays `stays`, `demo/navigation list` plays `list`, `demo/navigation saved-work` plays `switch`, `demo/navigation itinerary` plays `itinerary`, `demo/navigation emptied` plays `emptied`, `demo/working` plays `working`, `demo/new-surface refused` and `demo/new-surface new` play `new surface`, `demo/naming name` and `demo/naming rename` play `naming`, `demo/trash` plays `trash`, `demo/trash-stops` plays `trash stops`, `demo/trash-whole` plays `trash` for more than one person.
- Which model names surfaces: the Pi's setting Exo's models, on Pi Roam's own settings screen; an Admin changes it.

## Driving it with verify-app

Preconditions:

- `verify-app launch` printed `ready`. A headless Chromium shell in the folder `PLAYWRIGHT_BROWSERS_PATH` names or in `~/.cache/ms-playwright`, or `CHROMIUM_BIN` set.

Run: `.agents/skills/verify-app/scripts/verify-app drive roam-home`. It runs the demo command qc.toml declares for the criterion. Evidence: `$VERIFY_APP_EVIDENCE_DIR/roam-home/roam-home.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Every step** (`roam-home`). Observe exit 0 and, on stdout, per step the address, the session in view and the sidebar; the last line is `home: ok`. For `sign-in` and `choice`: what the page says and its button at each step, that no model was asked before the choice, then the model asked and its answer on the surface. The provider and its models are made up. For `drawn anew`: the lines in sight before and after, at 1100 and 390, which are the same. With `QC_SCREENSHOTS=FOLDER`, pictures at 1100 and 390, light and dark.
- **Side effects.** `.files` and `.procs` are empty: the demo removes its data and stops its server and browser.

`list` is not in this drive: run `plugins/roam-plugin-exosurface/demo/navigation list`, the demo qc.toml declares for `roam-home#acceptance-list`. Observe exit 0, one `ok:` line per check with the sidebar, the session in view and the address below it, and `navigation list: ok` at the end.

`stays` is not in this drive: run `plugins/roam-plugin-exosurface/demo/home-stays`, the demo qc.toml declares for `roam-home#acceptance-home-stays`. Observe exit 0, what the person, an owner, an agent with Admin and Exo itself on Home and on a surface were each told, `ok:` with the same Home after them and below it every line and value on it, and `home-stays: ok` at the end.

`working` is not in this drive either: run `plugins/roam-plugin-exosurface/demo/working`, the demo qc.toml declares for `roam-home#acceptance-working` and `roam-home#acceptance-finished`. Observe exit 0, the selected surface and each row's mark before, during and after, one `ok:` line per criterion, and `working: ok` at the end.

`new surface` is not in this drive: run `plugins/roam-plugin-exosurface/demo/new-surface refused`, the demo qc.toml declares for `roam-home#acceptance-refused`. Observe exit 0, the selection, sidebar, page and reason below each `ok:` line, and `new-surface refused: ok` at the end. `demo/new-surface new`, declared for `roam-home#acceptance-new`, `shared-page#acceptance-new-page-session` and `shared-page#acceptance-new-page-here`, shows the title and every word on the new page, a note typed on the blank surface at once, Home and back, and the short name after a request. Observe exit 0, below each check what is written on the surface, and `new-surface new: ok` at the end.

`switch` is not in this drive: run `plugins/roam-plugin-exosurface/demo/navigation saved-work`, the demo qc.toml declares for `roam-home#acceptance-home`, `roam-home#acceptance-switch` and `roam-home#acceptance-link`. Observe exit 0, below each check the title, lines and values of the surface in view, `roam-home#acceptance-home, roam-home#acceptance-switch, roam-home#acceptance-link: ok` and `navigation saved-work: ok`.

`emptied` is not in this drive: run `plugins/roam-plugin-exosurface/demo/navigation emptied`, the demo qc.toml declares for `shared-page#acceptance-empty-again`. Observe exit 0, the title and every word on the page when the emptied surface is opened again and after a reload, and `navigation emptied: ok` at the end.

`itinerary` is not in this drive: run `plugins/roam-plugin-exosurface/demo/navigation itinerary`, the demo qc.toml declares for `shared-page#acceptance-page-lasts` and `shared-page#acceptance-no-chat`. Observe exit 0, the itinerary before and after, every word on the reopened page, and `navigation itinerary: ok` at the end.

`naming` is not in this drive: run `plugins/roam-plugin-exosurface/demo/naming name`, the demo qc.toml declares for `roam-home#acceptance-name`, and `demo/naming rename`, declared for `roam-home#acceptance-rename-race` and `roam-home#acceptance-rename`. Observe exit 0, above each `ok:` line the title and whether it can be typed in, the selected row, the lines on the surface and the number of naming calls, one line `roam-home#...: ok` per criterion, and `naming name: ok` or `naming rename: ok` at the end. The model is scripted.

`trash` is not in this drive: run `plugins/roam-plugin-exosurface/demo/trash`, the demo qc.toml declares for `roam-home#acceptance-trash-delete`, `roam-home#acceptance-trash-undo` and `roam-home#acceptance-trash-gone`. It sets the server's clock itself. Observe exit 0, what Exo says at Delete and what Trash lists, each with its end time, the rows stored of the surface before its end and none after it, one line `roam-home#...: ok` per criterion, and `trash: ok` at the end.

Who may restore, and what comes back, is not in this drive: run `plugins/roam-plugin-exosurface/demo/trash-whole`, the demo qc.toml declares for `roam-home#acceptance-trash-not-theirs`, `roam-home#acceptance-trash-list`, `roam-home#acceptance-trash-restore`, `roam-home#acceptance-trash-restore-shared`, `roam-home#acceptance-trash-again`, `roam-home#acceptance-trash-gone-off`, `roam-home#acceptance-trash-archived`. It drives 1100 pixels wide by keyboard and 390 by touch, and with `QC_SCREENSHOTS=FOLDER` writes ten pictures there. Observe exit 0, each person's Trash, the surface the same before Delete and after Restore, one line `roam-home#...: ok` per criterion, and `trash-whole: ok` at the end.

`trash stops` is not in this drive: run `plugins/roam-plugin-exosurface/demo/trash-stops`, the demo qc.toml declares for `roam-home#acceptance-trash-open-page`, `roam-home#acceptance-trash-late-words`, `roam-home#acceptance-trash-exo-working` and `roam-home#acceptance-trash-exo`. The model is scripted. Observe exit 0, what the open page says after Delete, one request to the model in all until Try again is pressed, also after the server's restart, what Exo is told at each try to restore, one line `roam-home#...: ok` per criterion, and `trash-stops: ok` at the end.

## Gotchas

- A title left blank says nothing: the saved name is back.
- With her Home in view, a person who deletes it in Pi Roam's coding app reads no refusal: that same Home comes up again, in Exo or in the coding app.
- The demo sets the Start app through the setting's own owner-only call, not by pressing it in Preferences.
- No browser found: one line on stderr and exit 1, never a skip.
