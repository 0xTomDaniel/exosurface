// shared-page#acceptance-drawing-caption on a surface in Pi Roam, in real browsers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openSurface } from "../demo/surface-page.ts";
import { insert } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const minutes = (number: number) => ({ number, unit: "min" });
const way = (ref: string, name: string, number: number) => insert(ref, { type: "item", text: true, value: { fields: { n: minutes(number) } } }, { "": name }, "ways");

void it("acceptance-drawing-caption: a chart's caption is edited in the middle while its values change; it shows them with the new caption", { skip }, async () => {
  const surface = await openSurface([
    insert("ways", { type: "items", text: true, value: { show: "bars", fields: [{ id: "n", holds: "number" }] } }, { "": "Ways there", names: "Way", "field:n": "Time" }),
    way("walk", "Walk", 10), way("tram", "Tram", 5),
  ]);
  try {
    const bob = await surface.another("Bob");
    const chart = (one: typeof bob | typeof surface, shown: string) => one.browser.wait(`${one.part("ways", ".viz")}.textContent === ${JSON.stringify(shown)}`);
    await chart(surface, "Walk10 minTram5 min");
    await surface.putCaret("ways", 5);
    await surface.typeEach("to get ");
    assert.ok((await surface.exo.act({ do: "value", ref: "tram", field: "cell:n", value: minutes(20) })).ok);
    for (const one of [surface, bob]) await chart(one, "Walk10 minTram20 min");
    assert.equal(await surface.caret(), "ways: Ways to get |there");
    await surface.typeEach("out ");
    for (const one of [surface, bob]) {
      await one.says("ways", "Ways to get out there");
      await chart(one, "Walk10 minTram20 min");
    }
    await surface.saved((blocks) => { assert.equal(blocks.get("ways")?.words[""], "Ways to get out there"); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
