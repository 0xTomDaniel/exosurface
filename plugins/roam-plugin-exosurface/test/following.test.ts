// A page that follows while others add, move and remove blocks: shared-page#live-order on our own page, in real browsers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const line = (ref: string, words: string, before: string | null = null) => insert(ref, plain, { "": words }, null, before);
const many = Array.from({ length: 120 }, (_, n) => line(`l${String(n)}`, `line ${String(n)}`));

void it("a person far down stays where they are, reading or typing, while blocks above are added, moved and removed", { skip }, async () => {
  const surface = await openSurface(many);
  try {
    const top = (ref: string) => surface.browser.evaluate<number>(`Math.round(document.querySelector('.b[data-id="${ref}"]').getBoundingClientRect().top)`);
    await surface.browser.evaluate(`document.querySelector('.b[data-id="l80"]').scrollIntoView({ block: "center" })`);
    const above = async (n: string) => {
      const added = ["x", "y", "z"].map((one) => line(`${one}${n}`, `added ${n}`, "l0"));
      assert.ok((await surface.exo.act(...added, { do: "remove", ref: `l${n}` }, { do: "move", ref: "l100", parent: null, before: "l0" }, { do: "move", ref: "l100", parent: null, before: null })).ok);
      await surface.upToDate();
      await surface.says(`x${n}`, `added ${n}`);
    };
    const reading = await top("l80");
    await above("3");
    assert.equal(await top("l80"), reading, "reading");
    await surface.putCaret("l80");
    const typing = await top("l80");
    await surface.typeEach(" and");
    await above("5");
    await surface.typeEach(" more");
    assert.equal(await top("l80"), typing, "typing");
    assert.equal(await surface.caret(), "l80: line 80 and more|");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a block far off the screen shows what was typed in it, and what was typed in one left behind stays right", { skip }, async () => {
  const surface = await openSurface(many);
  try {
    const bob = await surface.another("Bob");
    const see = (ref: string) => surface.browser.evaluate(`document.querySelector('.b[data-id="${ref}"]').scrollIntoView({ block: "center" })`);
    await bob.putCaret("l2");
    await bob.typeEach(" by Bob");
    await surface.says("l2", "line 2 by Bob");
    // Ann goes far down: line 2 is no longer open on her page, and Bob types on in it.
    await see("l110");
    await surface.putCaret("l110");
    await bob.typeEach(" again");
    await surface.says("l2", "line 2 by Bob again");
    await surface.typeEach(" by Ann");
    await bob.says("l110", "line 110 by Ann");
    await see("l2");
    await surface.putCaret("l2");
    await surface.typeEach("!");
    await bob.says("l2", "line 2 by Bob again!");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a line removed by another while someone types in it goes, and the page goes on", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("b1", "pack"), line("two", "last")]);
  try {
    await surface.putCaret("b1");
    await surface.typeEach(" bags");
    // Exo may not take away letters it has not seen.
    await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], "pack bags"); });
    const { revision } = await surface.exo.read();
    await until(surface.exo.live, (now) => now.revision >= revision, within("Exo to have seen them", context));
    assert.ok((await surface.exo.act({ do: "remove", ref: "b1" })).ok);
    await surface.browser.wait(`document.querySelector('.b[data-id="b1"]') === null`);
    await surface.putCaret("two");
    await surface.typeEach(" line");
    while ((await surface.exo.read()).blocks.find(({ ref }) => ref === "two")?.words[""] !== "last line") await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual((await surface.lines()).map(({ ref }) => ref), ["one", "two"]);
  } finally {
    await surface.close();
  }
});
