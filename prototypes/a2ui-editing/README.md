# Trial: editing a page in place while it stays A2UI

Can a person type in and drag blocks of a page that is stored as A2UI 1.0 and drawn by the official packages, unmodified?
Yes, for text, headings and to-dos. It is a trial of one question, not a base to build on.

![The page after typing, dragging and ticking](images/after.png)

The page is written in the snapshot format and kept as its A2UI messages. `A2uiSurface` draws it. `Text`, `CheckBox`,
`Column` and `Row` are our own implementations of A2UI's component APIs, given through the catalog, which A2UI supports
and Exosurface already does for `Text`. Everything else is drawn by Exosurface's existing blocks, here without their styles.

**Checked in a real browser:** typing keeps the cursor and the block's ref; the agent can add and change blocks while the
person types, and nothing is lost; Enter makes a block; dragging within and between columns keeps the ref; ticking works;
the result is valid A2UI 1.0 for Exo's catalog, and reads back and rewrites to the same page.

**Learned:**

- Exosurface redraws a page for every edit by deleting and creating its surface. For live editing, send only the changed
  components (`updateComponents`), as here. That is what keeps the cursor in place.
- **List items have no ref of their own.** They are numbered by position, so adding one renames those after it. Bullets
  need refs before they can be moved, kept or commented on.
- The snapshot format needs a move edit. `move` in `trial.tsx` is a sketch of one.

**Not checked:** two people at once, formatting such as bold while typing, notes, tables and charts edited in place,
phones, screen readers, and running inside Pi Roam.

Run it after `just setup`: `node prototypes/a2ui-editing/build.mjs`, then
`CHROMIUM_BIN=<a Chromium-based browser> node prototypes/a2ui-editing/test.mjs`.
