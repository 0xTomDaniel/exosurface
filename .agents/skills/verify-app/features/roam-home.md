# roam-home

Criteria:

- [roam-home#acceptance-first](../../../../docs/specs/roam-home.spec.html#acceptance-first)
- [roam-home#acceptance-list](../../../../docs/specs/roam-home.spec.html#acceptance-list)
- [roam-home#acceptance-working](../../../../docs/specs/roam-home.spec.html#acceptance-working)
- [roam-home#acceptance-finished](../../../../docs/specs/roam-home.spec.html#acceptance-finished)
- [roam-home#acceptance-refused](../../../../docs/specs/roam-home.spec.html#acceptance-refused)

Drive criterion: `roam-home#acceptance-first`

## Sub-features

- `first` a signed-in person opens Pi Roam, whose Start app is Exo, and lands on their own Home session at its own address; the sidebar lists Home once, with a Home icon.
- `reopen` closed and opened again: the same Home.
- `at-once` two windows opened together the first time: one Home. Another person has another Home.
- `decoy` a session that is only named Home is never taken for it.
- `unreadable` a Home that is archived or removed is reported, and no other is made.
- `list` the sidebar: what it lists ([listed](../../../../docs/specs/roam-home.spec.html#listed)), in what order ([order](../../../../docs/specs/roam-home.spec.html#order)), and what happens when access ends.
- `switch` a row, a link, Back and a reload open the surface in the one tab; the start address opens Home.
- `working` a surface where Exo works has a mark on its own row, Home included; it stays when the person switches away or reloads, and goes when the turn ends, fails or is stopped.
- `new surface` New surface opens a session named New surface at once, selected just below Home, in the same tab. Refused by Pi Roam: Home stays as it was, with the reason and Try again. A making that stopped halfway goes on with the same session at the next press.
- `naming` a new surface is named once, in its title and its row, from the first request or comment ([naming](../../../../docs/specs/roam-home.spec.html#naming)); where the chosen model cannot be asked, the surface's own makes the name; a failed naming call leaves New surface. A name the person gives wins, also while Exo's is on its way.

## How to get to it (user POV)

- In Pi Roam: an owner picks Exo once as Start app (Preferences, This Pi). From then on, open the Pi's address.
- On this box: `plugins/roam-plugin-exosurface/demo/home` plays the first five in a real headless Chromium on Pi Roam's offline test server, with the plugin loaded as a Pi loads it. `demo/navigation list` plays `list`, `demo/navigation saved-work` plays `switch`, `demo/working` plays `working`, `demo/new-surface refused` and `demo/new-surface new` play `new surface`, `demo/naming name` and `demo/naming rename` play `naming`.
- Which model names surfaces: the Pi's setting Exo's models, on Pi Roam's own settings screen; an Admin changes it.

## Driving it with verify-app

Preconditions:

- `verify-app launch` printed `ready`. A headless Chromium shell in the folder `PLAYWRIGHT_BROWSERS_PATH` names or in `~/.cache/ms-playwright`, or `CHROMIUM_BIN` set.

Run: `.agents/skills/verify-app/scripts/verify-app drive roam-home`. It runs the demo command qc.toml declares for the criterion. Evidence: `$VERIFY_APP_EVIDENCE_DIR/roam-home/roam-home.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Every step** (`roam-home`). Observe exit 0 and, on stdout, per step the address, the session in view and the sidebar; the last line is `home: ok`.
- **Side effects.** `.files` and `.procs` are empty: the demo removes its data and stops its server and browser.

`list` is not in this drive: run `plugins/roam-plugin-exosurface/demo/navigation list`, the demo qc.toml declares for `roam-home#acceptance-list`. Observe exit 0, one `ok:` line per check with the sidebar, the title and the address below it, and `navigation list: ok` at the end.

`working` is not in this drive either: run `plugins/roam-plugin-exosurface/demo/working`, the demo qc.toml declares for `roam-home#acceptance-working` and `roam-home#acceptance-finished`. Observe exit 0, the selected surface and each row's mark before, during and after, one `ok:` line per criterion, and `working: ok` at the end.

`new surface` is not in this drive: run `plugins/roam-plugin-exosurface/demo/new-surface refused`, the demo qc.toml declares for `roam-home#acceptance-refused`. Observe exit 0, the selection, sidebar, page and reason below each `ok:` line, and `new-surface refused: ok` at the end. `demo/new-surface new` shows a new surface opened; it says the writing area is not shown yet, so it proves no criterion.

`naming` is not in this drive: run `plugins/roam-plugin-exosurface/demo/naming name` and `demo/naming rename`. Observe exit 0, the title, the sidebar and the number of naming calls above each `ok:` line, and `naming name: ok` or `naming rename: ok` at the end. A test title and a direct call stand in for the surface's screen and the request typed there, so they prove no criterion.

## Gotchas

- The surface itself is a placeholder here: the drive says nothing about its content, title or editing.
- The demo sets the Start app through the setting's own owner-only call, not by pressing it in Preferences.
- No browser found: one line on stderr and exit 1, never a skip.
