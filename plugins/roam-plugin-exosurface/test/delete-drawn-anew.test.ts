// New page code is applied while a Delete that takes a line not saved yet is on its way, in a real browser on a surface in Pi Roam:
// every letter a person typed is on the page, saved or offered with Copy, once.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { WIDE } from "../demo/surface-page.ts";
import { editable } from "./applied-again.ts";
import { dragWordsOn } from "./drag-words-hands.ts";
import { decided, isOnce } from "./letters-once.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { hold, line, saved } from "./writing-live.ts";

const plugins = await editable();
after(() => plugins.remove());
const openSurface = await oneServer(plugins.folder);
const LINES = [line("a", "Pack the bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys")];

for (const how of ["the key", "the menu of blocks"] as const) for (const isRefused of [false, true])
  void it(`rule: the page is drawn anew while a Delete by ${how} from a line not saved yet is on its way, and it is ${isRefused ? "refused: every letter typed is there" : "taken: what was not deleted is there, and nothing is offered"}, once`, { skip }, async (t) => {
    const ann = await openSurface(LINES, WIDE);
    t.after(() => ann.close());
    await ann.putCaret("b");
    const { release } = await hold(ann);
    // Only her acts wait: the page has to ask for the new code.
    await release(`"edits"`);
    await ann.press("Enter");
    await ann.typeEach("Buy bread");
    const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
    await dragWordsOn(ann.browser).selects([[made, 4], ["d", 5]]);
    if (how === "the key") await ann.press("Delete");
    else {
      await handleOn(ann.browser).press(made);
      await handleOn(ann.browser).choose("Delete");
    }
    if (isRefused) {
      const bob = await ann.another("Bob");
      await bob.putCaret("d", 3);
      await bob.typeEach("s");
      await ann.saved((now) => { assert.equal(now.get("d")?.words[""], "Leasve the keys"); });
    }
    const anew = await plugins.edit("page");
    await ann.page.server.apply(context);
    await ann.browser.wait(`document.querySelector(".exo-editor.${anew}") !== null`);
    assert.ok(!(await saved(ann)).some((words) => words?.includes("Buy")), "nothing of it was sent");
    await release();
    const now = await decided(ann);
    if (isRefused) {
      isOnce(["Buy", "bread"], now);
      assert.deepEqual(now, { lines: ["Pack the bags", "Book the train", "Buy bread", "Lock the door", "Leasve the keys"], offered: [] });
    } else assert.deepEqual(now, { lines: ["Pack the bags", "Book the train", ...(how === "the key" ? ["Buy  the keys"] : [])], offered: [] });
  });
