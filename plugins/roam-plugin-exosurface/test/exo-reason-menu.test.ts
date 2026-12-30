// shared-page#change-why on the open surface: the menu of a block's handle says that Exo added it, and why, in a real browser on a
// real Pi Roam server. Exo's changes are its tools' own calls; no model runs.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { NARROW } from "../demo/surface-page.ts";
import type { NewBlock } from "../exo-blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

const openSurface = await oneServer();
const TITLE = `(document.querySelector("[role=menu]")?.firstElementChild?.matches("button") ?? true) ? null : document.querySelector("[role=menu]").firstElementChild.textContent`;

void it("the menu of a block Exo added says so, with the reason when it gave one, also after its next round; once a person typed in it the menu says nothing", { skip }, async () => {
  const surface = await openSurface([insert("first", plain, { "": "Friday" })], NARROW);
  try {
    const acts = await (await surface.page.server.client(exoOf(surface.session), context)).get(SurfaceActs, { session: surface.session }, context);
    const block = (ref: string, words: string): NewBlock => ({ ref, type: "text", value: { as: "plain" }, words: { "": words } });
    const bob = await clientOf(surface.page.server, await personAt(surface.page.server, "Bob"), surface.session, context, "his page");
    assert.ok((await bob.act(insert("mine", plain, { "": "Pack bags" }))).ok);
    const now = async () => (await surface.exo.read()).revision;
    const why = `Rain until noon, <i>says</i> the forecast ${"x".repeat(55)}`;
    await acts.insert({ id: "one", round: 1, asked: { revision: await now(), blocks: [block("umbrella", "Umbrella")], why } }, context);
    await acts.insert({ id: "two", round: 1, asked: { revision: await now(), blocks: [block("coat", "Coat")] } }, context);
    await acts.change({ id: "three", round: 2, asked: { revision: await now(), edits: [{ ref: "mine", old: "bags", new: "two bags" }], why: "Two nights" } }, context);
    const hers = handleOn(surface.browser);
    const says = async (ref: string) => {
      await surface.browser.evaluate(`${hers.handle(ref)}.click()`);
      const title = await surface.browser.evaluate<string | null>(TITLE);
      assert.ok((await surface.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0);
      await surface.press("Escape");
      return title;
    };
    await surface.shows("Two nights");
    assert.deepEqual([await says("umbrella"), await says("coat"), await says("mine")], [`Added by Exo: ${why}`, "Added by Exo", null]);
    await surface.putCaret("coat");
    await surface.typeEach(" and hat");
    await surface.saved((blocks) => { assert.equal(blocks.get("coat")?.words[""], "Coat and hat"); });
    await surface.upToDate();
    assert.deepEqual([await says("coat"), await says("umbrella")], [null, `Added by Exo: ${why}`]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
