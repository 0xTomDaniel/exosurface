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

Nobody deletes or archives a person's Home, or the place it is in: not the person, not an owner of the Pi, not an agent. A thing of the plugin's lives in each Home, and Pi Roam refuses to remove or archive what holds it while a switch of the plugin's, Exo Homes stay, is locked in the Pi's configuration. The plugin's server puts that lock into the Pi's own `pi.json`: one entry under `kinds`, everything else in the file byte for byte as it was, and again when it is taken out. The one start that writes it waits until Pi Roam has read it, for 0.6 seconds at most and the disk's own time. Limit: a server stopped between a change of `pi.json`, ours or an owner's, and Pi Roam reading it, up to about half a second on a busy machine, ends with an uncaught error of Pi Roam's (`pi.things.store: ended`); the next start is well. Of ours that is left where the wait ran out, or the entry was put in again later. A file that is broken, read-only or another user's is left alone; Homes are then not kept, and the server's log and the switch's own settings say why. Homes made before this are kept from the server's next start. A Home can still be renamed and moved. `home/stays/` has all of it.

What it does not stop: server code of an installed plugin; anyone who may delete a Home while an owner has this plugin switched off, though the Homes still there are kept again once it is on; a removal while the lock is not in the configuration, which whoever may write `pi.json` can bring about for a moment; and one made right after a Home was made or its thing was moved out, before the server has put the thing there, some milliseconds later. 1000 Homes are kept on one Pi, the first ones made; the log and the switch say when there are more.

What people read is Pi Roam's own, and not all of it helps. Where it refuses it says "Something in it is kept by pi.json: move it out first.", though what is moved out comes right back. Someone who deletes or archives the Home they have in view reads nothing at all: that same Home comes up again, in Exo or in the coding app.

If a Home is archived or removed all the same, Exo says so and makes no other. An archived one comes back once it is restored in Pi Roam.

A person's Home is made once: a new opening waits for the one before it, and a recorded Home is never replaced. Should two openings overlap all the same (Pi Roam waits at most 30 seconds for the one before), both end at one Home, but an ordinary surface named Home, or an empty place, can be left over. Exo never removes it.

New surface makes a session named New surface in the person's own place, as that person, with their session defaults; Pi Roam decides whether they may. Refused, they stay where they are and read why. A making that stopped anywhere goes on with the same session at the next press, also after a reload or a start of the server, until a window has shown it. Someone who went to another surface while it was made is not pulled back: the new one is in the sidebar. A half-made one that was renamed or archived before that press is left alone, and the press makes another. A surface deleted for good ends the press that made it, and nothing of the session is kept: Try again then makes none, and New surface pressed again makes one. Two limits: deleted after a stop between its making and the save of its id, it can't be known by its press, whose Try again makes another; and when a making stops or is refused after the server's clock was set back, an older surface still named New surface may be opened instead. What is written on Home stays through a refusal and a reload after it.

A new surface gets a short name once, from the first request or comment a person sends to Exo there; a press, a pick, an edit or an agent's words name nothing. `naming/` does it, and nothing waits for the model: `dispatch.ts` waits at most 2 seconds for one save, then the act goes on. A call that fails or is lost, also by a stop of the server, leaves New surface and is not tried again; the server's log says why, without the person's words. A person renames a surface at its title, in Exo's app or in Pi Roam's own view of the session, where the server lets them: not a Home, and not who may only view. Refused, the saved name is back and the foot of the page says why; left blank, the saved name is back. A name a person gave in Exo always wins, also over one on its way. Limit: of a name given elsewhere in Pi Roam, Exo only sees that the surface is not called New surface any more just before it writes its own. A surface named New surface there again counts as unnamed until its first request.

Which model names surfaces is the setting Exo's models of the Pi, on Pi Roam's own settings screen. An Admin of the Pi changes it; without a choice it is `models.namer` of `config/defaults.toml`, as of the last build. One model is asked, once, and `naming/ask.ts` alone decides which, before the call:

- The chosen one where Exo can ask it. A model the surface uses is asked as the surface asks it; any other with its provider's sign-in, which Pi Roam gives a plugin only while the provider has no settings of its own, such as an address.
- The surface's own model where Exo cannot ask the chosen one: its provider has settings of its own and the surface does not use it, needs signing in again, or does not offer it there.

A model that was asked and failed is a failure: no second one is asked. The setting says which model names surfaces now, and why.

An act's `said` holds the person's bare words of a request or a comment (`acts.ts`), and names come from it alone: `text` is what Exo reads, with more around it.

## The surface of a session

A session's surface is its view `Surface`. People type in its lines, several in one line at once, and what they typed is kept on their device until it is saved. They tick, pick and set times and amounts in place; a time or an amount counts once they press Enter or leave it, and one half typed is lost with a reload. What does not work yet: a slider cannot be moved. Enter makes a line or splits one, Backspace at a line's start takes an empty line away or joins it to the one above, a slash in an empty line offers kinds of blocks (`editor/slash-list.ts`), a marker at a line's start (`#`, `##`, `-`, `[]`, a time, `---`) makes that block of it, a paste of several lines makes as many, arrow up and down go on to the line before and after, and a surface with nothing on it is written on right away: its first letter makes its first line (`editor/ahead.ts` shows what they do before it is saved). They comment on a line, reply, resolve and reopen under it. Exo reads it by section, searches it, puts blocks on it, changes their words and values, moves, removes and keeps them, sets their priority, begins comments and replies in their threads with its eleven surface tools; with several acts in one turn each change says which one it answers, and each person is told what became of their own; a press of a button on it starts one turn of Exo's in that session, as the person who pressed, with the whole section of the button and an index of all sections; so does a comment, a reply in its thread, and a request in the person's own words. When Exo ends such a turn with words outside the surface, it is told once, in the same turn, to answer there; words that never reach the surface are kept with the act they answer. Subagents can read the surface, and only Exo itself changes it. Exo's app shows the same page in the same look for Home, a new surface, a row and a link (`surface-screen.tsx`).

- `dispatch.ts`: an act is sent by keeping its row, in the transaction that keeps its changes. A session's acts go to Exo in that order, each once, also after a stop.
- A session deleted for good takes everything of its surface with it; an archived one keeps it all. Pi Roam tells only plugins that are there: a session deleted while this one is not installed leaves its surface's words on the server's disk, where nobody can open them through Pi Roam. `demo/cleanup` shows both ends.
- `access.ts`: Pi Roam decides at each act. A person presses with Send on the session's agent; Exo changes the surface with the role its session's agents have there, Editor unless someone changes it, and as Viewer it still reads.
- `report.ts`: what becomes of each act, live and from saved rows: saved, taken when Exo begins, then how it ended, or why it failed in a sentence for the person. `ending.ts` tells the begin and the end from the session's worker, and has the version made of each round that changed the surface, however it ended. A turn that was stopped or broke while the server was away is told once `dispatch.ts` finds Exo at rest and its act without an end.
- `deliver.ts`: a person's act waits on the device until the server has decided it, and goes again under the same id. The next page that has the surface sends what a closed one left. One that is refused gives its words back before it leaves the device (`operate-call.ts`).
- `editor/looking.ts`: the open page asks for Exo's look once a person has finished a change, never while they are in the middle of one. Pause Exo, above the surface, stops these looks for everybody on it. A press and a comment take what was finished just before along in their one turn; if they are refused, it goes with the next look.
- `editor/exo-reason.ts`: Exo may give a change a few words of why (`why` of its tools, at most 100 letters). They are saved with the operation and stand beside its mark; those of a block it added are saved with the block (`added`), for the menu of its handle, until a person changes the block's contents. What was there before reasons has none.
- `editor/picking.ts`: a pick in a choice goes to Exo at once, also while it is paused, with what was picked before. It is saved with its act and a version of the surface in one save (`pick` in `acts.ts`), so no look tells it again; refused, the page shows the last pick again and says why.
- `compaction.ts`: Pi Roam compacts Exo's context by itself, from the point `config/defaults.toml` ships for the model, as of the last build; a model without a point, or with a window too small for it, keeps Pi Roam's own settings. `demo/compaction` prints a conversation just below and just past the point of each vendor, and has Exo find words from before a compaction again.
- `demo/insert` puts one of every kind of block on a surface as Exo, sends that operation twice, tries one that is refused, and prints the outcomes and the surface. Then Exo reads a surface and writes it back as a whole; `changes`, `round-trip`, `keep-after-read` or `item-refs` does one such case alone.
- `demo/moves` moves a line, a section, a step, a row, a bullet and a column's line, takes each back, and prints the order of the refs before, after and after the undo.
- `editor/asking-live.tsx`: asking Exo from the page. The circle's input says what the words will be about and keeps unsent ones on the device, for each block; sent about a block they are a comment on it, sent about the whole surface a line in the part in view, saved with the request or not at all. "@Exo" and a request at the end of a line does the same by Enter or by leaving the line; a line that starts with it is itself the request. A question that is refused comes back into the input, with the reason. On a new surface the input opens by itself, once, unless the person is already at work.
- `demo/surface-turns press` prints the turn Exo received and the new estimate; `once` loses the receipt of a press, `return` closes the only view while Exo works, `restart` stops and starts Pi Roam, and each prints what is left; `finished-change` changes a time, finishes it and prints the one turn and the note Exo adds unasked; `told-once` finishes one line and prints all Exo is told of it, the line before and after and the outline, and that the page shows none of it; `told-reversed` removes a note of Exo's by its mark, then finishes a line, and prints that Exo hears of the first only with the second, once, as `taken back`; `together` changes a quantity and leaves it, then types a note while Exo puts a breakdown above it, and prints both pages; `sections` presses a button in one section and prints the request Exo received, the other section it read and what its search found; `final-retry` prints an answer outside the surface, its one correction and what the surface shows; `denied` takes the right to change the surface from the person, then from Exo, and prints both refusals; `comment` sends two comments and a request and prints the threads and the surface; `blocks` has Exo remove a line, move one and set a time, then try each on a kept and on a changed block, and prints what Exo was told and the surface after each; `follow` prints what the open page hears of a press that is answered and of one that fails; `worker-killed` closes the only view, kills the session's worker process while Exo works, and prints the reopened surface and the number of turns; `versions` finishes a sentence, then has rounds of Exo's end each in their own way, and prints the versions after each; `runtime` checks the page in light and dark. All need a headless Chromium shell in `PLAYWRIGHT_BROWSERS_PATH`; only the model is scripted.
- `exo-form.ts`: the form in which Exo reads and writes, and the most letters one answer to it has (`LETTERS`). A section, the index, a search and what a turn starts with each come in parts that fit it; `next` goes on after the last block given, also when others changed the surface, and the answer then says so. `demo/section large` prints each call of a turn on a surface larger than the model's window.
- `threads-store.ts`: the comments on a surface's blocks. A comment is saved in the save of whoever posts it; `surface-threads.ts` gives a person's page all of them live, with what that person alone has read, and takes resolve, reopen and read. A removed block keeps its comments, and they are there again when it is.
- Not yet: words of a comment not sent, on a line that someone removes, stay on the device but show nowhere until the line is back (#478). On a line that is joined to another they go along.
- `demo/comments` has two people comment, read, resolve and reopen through the server's calls, restarts Pi Roam, and prints what each sees. It needs no browser; the page's boxes, `surface-comments.tsx`, are proved by `test/comments-screen.test.ts`.
- `demo/surface open` opens a surface with one block of every kind on its live document, at 1100 and 390 pixels, and shows a change of Exo's on the open page. Same needs.
- `demo/surface typing` has two people type in one line, restarts Pi Roam, has one type on while five new builds are drawn, and prints how long a letter keeps the page busy on 200 and on 800 blocks. Same needs.
- `demo/surface words` has a person ask the scripted Exo for a paragraph and prints each check: it comes as if typed within two seconds, and with reduced motion all of it is there at once. Same needs.
- `demo/surface presence` has the scripted Exo read and write on a long surface that two people have open, and prints each check: its cursor stands where it reads, writes or last was, faded an hour later, and Find Exo brings it into view. Same needs.
- `demo/surface dragging` drags lines, a section and columns by their handles in one browser, shows them in another person's, and pictures each kind of drag at both widths. Where a block may go: `editor/moving.ts`, by the live document's own rules; the menu of a handle takes its items from `editor/block-menu.ts`.
- `editor/undoing.ts`: Ctrl+Z takes back this person's own last act on the open page and Shift+Ctrl+Z does it again. Typed words go back as typing, letter by letter, so that what others typed in the line stays; an act goes back as an act of the document, and one that it refuses is passed over with the reason. The order is the open page's alone: after a reload there is none. `demo/surface undo` shows it with a second person typing. Same needs.
- `demo/surface blank` opens an empty surface and has Exo write its first lines there, and prints each check: the cursor is there without a click, the first lines stand in view, and Exo's circle is at its place. Same needs.
- `demo/surface title` shows the surface's name above its lines to two people, renames it there and from outside, refuses a rename, and prints each check. The rename comes from whoever hosts the surface (`editor/surface-editor.ts`): in Exo's app and in the session's own view that is `naming/rename.ts`, and for the refusals the demo has a stand-in. Same needs.
- `demo/surface answers` has two people comment and the scripted Exo answer, and prints each check: the receipt from Seen to Done, and that Exo's comment opens by itself unread, takes no focus, and waits while someone types or reads other comments. Same needs.
- `demo/surface begins` has Exo, after a finished change, begin a comment, keep a line and set a priority by itself, has the person answer the comment and take the rest back, and prints what the page shows of each. Same needs.
- `demo/surface keep` keeps blocks by the handle's menu, has Exo and another person change what they may, clears all but the kept and puts the others back, keeps four blocks as one group, lets Exo fill its open line and makes a blank copy. What the page offers and shows of Keep: `editor/keeping.ts`; what a Keep holds is the live document's to say. Same needs.
- `demo/surface menu` has two people, one with a mouse and keys and one with a finger, comment on a block, turn a line into another kind and duplicate a block by the handle's menu, and prints each check. What it makes of a block: `editor/turning.ts`. Same needs.
- `demo/surface ask` asks Exo at the circle, about a line and about the whole surface, and by "@Exo" in a line, and prints where the question and Exo's answer stand. Same needs.
- `demo/surface circle` types on a long surface where Exo's circle stands, and prints how far above it the line ends: after a tap on a line under it, as the line grows, after Enter, and in a window as low as over a phone's keyboard. Same needs.
- `demo/letters` types in a field on a real Roam server, leaves in the turn of the last letter in each way (reload, close, Roam silent, its answers lost), comes back, and prints how many letters were lost, there twice or out of order, with and without `editor/kept-text.tsx`, the module a field types through (`KeptLetters` stands inside `OwnPage`, own-page.tsx). Same needs.
- `demo/long-table` draws a page longer than BB allows, whole, and prints how long a table of 14 and one of 200 rows takes to draw and to change by one letter. Same needs.

## How Pi Roam gets it

Pi Roam is handed `plugins/`, not this folder, and loads only the plugins that `plugins/package.json` lists. A file added to or removed from the BB plugin does not rebuild or restart anything, and open pages stay as they are. A change in this package waits until someone presses Apply. The running Roam must not be installed inside `plugins/`, so `pnpm exec pi-roam` from this package cannot install it: use a Roam of the same version installed elsewhere. This repository's own is in `tools/pi-roam/`.

`../roam-page-code/` holds what the package takes of the BB plugin's code, bundled by its `build.ts` into `built/`, which git ignores. Build it before you install the plugin, and again before an Apply after a change there or in the BB plugin's page code:

```sh
just setup-dependencies
pnpm --dir plugins/roam-plugin-exosurface run build
pi-roam plugin install /path/to/this/repository/plugins
```

The tests and the demos build it themselves. An install from a git address does not work, as it lacks `built/`: clone the repository, run the three commands above in the clone, and give `plugin install` the path of the clone's `plugins/`.

An Apply puts the new build into an open page without a reload. When the page's own code changed, the surface is drawn anew, and the cursor goes back to its place (`editor/cursor-back.ts`). What is typed in a line meanwhile goes into that line once the new page can take it, or is offered to copy when it cannot. After a reload in between, or in another tab, it is offered to copy too. Once the surface cannot be opened, or is open in another tab, nothing takes letters any more. Letters typed right behind an Enter that was still on its way are offered, not put in. What that loses: letters pressed in that moment in a cell of a row, a time, an amount or a comment, a time or an amount that is half typed, and a word that is half composed with an input method.

One A2UI and one zod serve the whole page, at the BB plugin's versions: `built/view.js` imports them, as a screen here does. Give every catalog a screen draws from to `bundleCatalogs` of `built/view.js`, or the next Apply fails on A2UI's element names.

## Before you publish

A surface saved by a published version opens in every later one. Two things in `test/saved/` hold that:

- `forms.json`: the form of every table, document, thing value and job the plugin saves, and of what each session task of `ending.ts` keeps while it runs (`KEPT`), by version. `test/saved-forms.test.ts` compares the code with it in under a second and names what differs.
- `server.sql`: a surface as a build left it on disk, with comments, a kept line, removed lines, a press that waits, and the settings. `demo/surface-update` opens it in the build of now and prints what was saved beside what is shown.

To change what is saved, keep the old version in the code and add the next one with a step from it: `evolveTable` for a table, a higher `version` with `migrate` for a `json` column, a document or a thing value (Pi Roam's `docs/data.md`). A job that outlives a stop (`persist`, as `sending` and `watching` in `dispatch.ts`) gets a higher `version` with `accepts` for each older one: without it Pi Roam holds a run that an older version began, and never ends it. A session's task (`ending.ts`) is the same: an update can stop it half way, so another input or checkpoint gets the next `version` with a `migrate` from each older one, and `test/saved-tasks.ts` an example of what the new version keeps; without the step the turn never ends and whoever asked waits. A task's name stays while one may be under way. What an act keeps in a session's transcript has no such way: `ActData` in `contract.ts`. A tool added to `SURFACE_TOOLS` (`contract.ts`) changes a saved form too, the list of tools that are off: the value `switches` and its kind get their next versions (Pi Roam's `docs/harness.md`, "A tool added later"). Then `demo/surface-update add` puts the new version in the record; it refuses while anything recorded is changed.

Each value in `server.sql` must be as it was after the steps, or the test names it. A step that means to change one says so in a line of `MEANT` (`demo/saved-surface.ts`): the table and column, and what becomes of the old value in its old row. For a step that empties the text of acts that are over:

```ts
"surface-store: dispatches.text": (old, row) => (row["endedAt"] === null ? old : ""),
```

For a column that is renamed, `undefined` only says that the old one is gone: the test must also show that its values stand in the new one.

The build 591609ff405c is in use with a person's data, so its record is the first published one, as its device is below: nothing in it is ever taken anew. `forms.json` only grows, by `demo/surface-update add`, and `server.sql` stays as it is; a surface of a later build would stand in a file beside it.

### On people's devices

What a page keeps in the browser until Pi Roam has it outlives an update too: `letters`, `waiting-acts`, `unsent-comments`, `asks` and `browser`, each a stored page slot of Pi Roam's. `test/saved/device-BUILD.json` is what a page of that build left there, with one of each kind of act, and `device-BUILD.sql` the server's store of the same moment. It does not hold letters of a field that had closed before (`left`), nor a record without the optional `met` and `finished`: a form that no longer reads those is not seen. `test/surface-device.test.ts` opens the surface on that device with the build of now; red, it names the store, or the kind of act.

A page slot has a version but no step: a record of another version, or one its schema refuses, is read as empty, and the person's words are gone. So the version stays 1, and a form is only added to: a new field is `opt`, a new kind of act stands beside the old ones, and the server goes on taking each act as it was kept.

The build 591609ff405c is in use, so its device is never taken anew. When a form has grown, commit, then keep the device of that build beside the older ones, after `takeDevice` (`demo/saved-device.ts`) has the page leave something in the new field too:

```sh
plugins/roam-plugin-exosurface/demo/surface-device take
```

## Trying it

From the repository root, after `just setup`:

- `plugins/roam-plugin-exosurface/demo/home` shows opening Home in a real headless Chromium, step by step.
- `plugins/roam-plugin-exosurface/demo/home-stays` shows a person, an owner of the Pi and an agent with Admin each trying to delete and archive a Home and its place, and the same Home with its lines and values after it.
- `plugins/roam-plugin-exosurface/demo/navigation list` shows what the sidebar lists, and `demo/navigation saved-work` moving between surfaces, each with its own words and values; `demo/navigation itinerary` shows an itinerary whole after New surface and back, and reopened with no chat; `demo/navigation emptied` a used surface emptied and opened again.
- `plugins/roam-plugin-exosurface/demo/new-surface refused` shows Pi Roam refusing a new surface and a half-made one gone on with, and `demo/new-surface new` a new one written on at once, and its title before and after a request.
- `plugins/roam-plugin-exosurface/demo/naming name` shows a surface named from its first request, and one that keeps New surface when the call fails; `demo/naming rename` shows a person's own name winning. It also shows a rename refused, and the title that a Home and who may only view cannot type in. The first message is a request at Exo's circle, the rename is typed at the title, and the model is scripted.
- `plugins/roam-plugin-exosurface/demo/working` shows the mark on a surface left while Exo works there, and gone once Exo is done.
- `plugins/roam-plugin-exosurface/demo/surface-update` opens a surface an older build saved and shows it whole, then stops one in the middle of Exo's turn and has a newer build go on with it. No browser.
- `plugins/roam-plugin-exosurface/demo/surface-device` shows what an older build left on a person's device, and the surface opened there: the letters in their line, and how often Exo got the press.
- `pnpm --dir plugins/roam-plugin-exosurface test` runs the tests on Pi Roam's offline test server.

All take the Chromium that `CHROMIUM_BIN` names, else Playwright's headless shell (`PLAYWRIGHT_BROWSERS_PATH`, or its usual folder). `demo/watched-chromium` starts it, so that a run that is killed leaves no Chromium and no profile behind.

A new demo's launcher starts its command through `demo/in-own-root`, which lets Pi Roam's server start in the QC sandbox too.
