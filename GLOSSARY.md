# Exosurface

In Pi Roam each surface is one continuous shared page. In BB the person and Exo share surfaces of pages and one input, where each surface's activity is its thread. Words, visuals and presses are senses of one exchange, and every one of them is kept as faithfully as the others. The behaviour is specified in [pages and activity](docs/specs/pages-and-activity.spec.html) and [conversation memory](docs/specs/conversation-memory.spec.html).

## The Exo tab

**Exo tab**:
The one tab in BB where the person works with Exo: the sidebar, the surface in view, and settings. Exo is its surfaces and the memory behind them.
_Avoid_: Exosurface tab, proof tab

**Settings**:
The screen, opened from the sidebar, where the person sets Exo up and sees how it runs: whether it is set up, its model, whether it is running, and its owner profile. Not a surface; it has no input.
_Avoid_: diagnostics, proof page, debug panel

## Main model routing

**Main model**:
The model that answers the person across Exo surfaces, distinct from the models used for naming, compaction and delegated work.

**Provider route**:
The ordered names of the providers the owner authorizes to serve a particular model.

**Provider fallback**:
Moving to the next provider on a route for the same model and thinking level, without repeating work.
_Avoid_: model fallback

## The surface

**Surface** (Exosurface in full):
The place the person and Exo work together, with its own conversation and no separate chat. In Pi Roam one surface is one session and one continuous shared page. BB can hold several topic pages on one surface. Parallel work belongs on another surface.
_Avoid_: canvas, workspace, board, panel area, thread (the internal word for a surface's activity), chat, new chat, new agent

**Home**:
The general surface Exo opens on, always first in the sidebar. In Roam, Home has a Home icon and keeps new topics on the same continuous page.
_Avoid_: main chat, inbox

**Child surface**:
A surface nested under another, its parent, in the tree. Its conversation stays distinct from its parent's, even when they refer to each other's work.
_Avoid_: subthread, errand, child page, new chat

**Page**:
A general, first-class object made of blocks, on one surface. In Roam the page comes with its surface and new topics use headings. In BB Exo makes pages as the topic moves. A page can become anything; none is specific to plans or weeks. Each page keeps its own versions, so it can be rewound; its conversation belongs to its surface's activity.
_Avoid_: surface for the content alone (also A2UI’s protocol word), panel, card, document, module, view, chat, thread (a thread is a surface's activity)

**Block**:
One general element of a page, from the visual catalog: text, a note, a table, a chart and the like.
_Avoid_: widget, component (the renderer's word)

**Exo block**:
In BB, the one block on every page that shows Exo's words from its latest turn there. Each turn replaces it; earlier words stay in the surface's activity.
_Avoid_: chat reply, message bubble

**Input**:
The place where the person types to Exo. Roam opens it from the Exo circle; BB always shows it. What they send is a turn in the activity of the surface in view.
_Avoid_: composer, chat box

**Message page**:
The default kind of page: a snapshot Exo changes only while it is the topic. When the topic moves, it slides into the surface's page history, one click back.
_Avoid_: draft page, temporary page

**Kept page**:
A page the person kept, by pressing Keep, unprompted or when Exo suggests it. It stays in the page strip and Exo refreshes it in place; its earlier versions are its history, never extra pages. The person can unkeep it, reorder it, or move it into its own surface.
_Avoid_: pinned page, saved page

**Page strip**:
The row of a surface's pages: its kept pages in the person's order and its current message page, with the page history one click away. The only place pages are listed.
_Avoid_: tabs, shelf

**Follow mode**:
While the person is following, from a send until they next scroll, click or type, Exo moving to a new page puts it in view. Otherwise the view stays put and the new page gets a dot in the page strip; the next send resumes following.
_Avoid_: auto-scroll, focus stealing

**Stage**:
The place on a surface for its page in view. Exo never switches which surface the person is in; within it, follow mode decides when a new page comes into view.
_Avoid_: focus, main view

**Beside**:
Up to two small pages of supporting context shown next to the stage.
_Avoid_: context panel

**Sidebar**:
The list of Exo surfaces, never pages, with Home first. In [Exo on Pi Roam](docs/specs/roam-home.spec.html) it is a flat list; in the BB design it includes Needs you and the tree.
_Avoid_: chat list, history

**Needs you**:
The sidebar part for surfaces, other than the one the person is in, that finished a turn or wait on the person. A surface rises into it on its own and leaves when the person settles it; it can be empty. Surfaces Exo is working on fold into a Working group beside it.
_Avoid_: inbox, unread

**Tree**:
Every surface, nested like Notion pages, most recently active first at each level. The person nests, moves, renames and settles surfaces; Exo may add a child surface but never moves, nests, renames or settles one; its turns change a surface's place only through its last activity.
_Avoid_: folders, projects

**Settle**:
The person marking a surface done for now: it leaves Needs you and keeps its place in the tree.
_Avoid_: archive, close, delete

## Shared pages, in Pi Roam

**Working revision**:
An accepted state of the live page, including words still being typed. A saved revision is not necessarily a finished version.
_Avoid_: version (the complete page at a finished change), snapshot (the format for Exo)

**Shared page**:
The one continuous page of blocks on a Roam surface. People and Exo edit it and talk on it. Headings separate topics. Specified in [shared page](docs/specs/shared-page.spec.html).
_Avoid_: canvas, whiteboard, document, board

**Exo circle**:
The round button on a shared page that opens an input to Exo. What is sent there lands on the page.
_Avoid_: orb, chat button, composer

**Round**:
One go of Exo at a shared page, from picking up a finished change to its last change in response.
_Avoid_: turn (a surface's activity records those), run

**Response**:
Everything Exo does on a shared page for one cause, such as a comment, a line or an edit, wherever on the page it does it.
_Avoid_: answer (there is no block that only holds an answer), reply (a comment in a thread), batch

**Mark**:
What shows on a block that Exo added, changed or moved in its latest round.
_Avoid_: highlight, badge

**Keep** (a block):
Protecting a block from Exo: its words and place on the first press, its value too on the second. The kept blocks of a page are its template.
_Avoid_: lock, pin, template block

**Kept group**:
Several blocks kept with one press, as one shape: their words, order and columns.
_Avoid_: cluster, template

**Thread** (on a block):
One comment on a block and its replies, open until someone resolves it.
_Avoid_: chat

## Pages over time

**Activity**:
A surface's thread, in time order, across all of its pages: what the person sent and pressed, what Exo said, and each page version. It never records typing or unsent drafts. The pages show the work now; the activity shows how it got here: one record, two views.
_Avoid_: chat history, transcript, page history (pages moved off the surface)

**Version**:
A page as it was after one change. Every version is kept, under one identity that never changes; the conversation's history of pages is append-only.
_Avoid_: snapshot (that is the format), revision (that is the whole surface's counter)

**Page history**:
A surface's earlier message pages, which slid out of the page strip when the topic moved. Nothing is deleted; any page can come back, one click from the page strip. The system manages it, never the agent.
_Avoid_: archive, retired surfaces

**Page card**:
The entry in a surface's activity marking where Exo drew or edited a page. Opening it shows that version.
_Avoid_: tool row, surface card

**Bring back**:
Making an earlier version, or a page not on stage, the current page on stage again, carried with the person's next message or press.
_Avoid_: restore, rewind (the view of an earlier version before it is brought back)

**Withdraw**:
Removing a page because it was wrong. Never used for tidying.
_Avoid_: delete, retire

## Talking through pages

**Snapshot format**:
The one-line-per-element language the agent uses to draw, read and edit pages, modelled on Playwright's aria snapshots.
_Avoid_: DSL, markup, A2UI (the renderer's wire format)

**Page messages**:
The A2UI messages a page is stored, drawn and pressed in, made from what Exo writes in the snapshot format. Every page is drawn in one A2UI version, whichever version it was stored in.
_Avoid_: canvas messages, surface messages (A2UI's surface is a page here)

**Ref**:
A stable name for a page or an element on it, used to edit or point at it.
_Avoid_: id, key

**Outline**:
The page in view as Exo receives it with each request, in the snapshot format. Current state, never history.
_Avoid_: canvas state, frame

**Page edits**:
Values the person changes on a page; they reach the agent with the person's next message as state, not as speech.
_Avoid_: canvas edits, form input

**Press**:
The person pressing a button on a page, which starts the agent's turn with a readable line.
_Avoid_: action, event, click

## One Exo across surfaces

**Working context**:
What Exo has in mind on one surface as the person and Exo reason together, including the alternatives, corrections and reasons behind the work in progress.
_Avoid_: the whole history

**Conversation memory**:
The record of what the person and Exo discussed and did on a surface, including earlier page versions. It preserves what happened, not a claim that everything once said is still true.
_Avoid_: working context, vault

**Vault**:
The person's maintained knowledge, distinct from the record of conversations in which that knowledge developed.
_Avoid_: conversation archive

**Memory index**:
A time-ordered map of conversation memory. Each summary opens into more detail down to the original contributions.
_Avoid_: trunk, feed
