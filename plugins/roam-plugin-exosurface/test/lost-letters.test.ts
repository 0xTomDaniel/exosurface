// Letters typed right behind a word that another takes away meanwhile: Pi Roam answers that it has them, and leaves them out
// ("no half words"). They are not lost: the page offers them, once, on a real Pi Roam server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { holdBack, letGo } from "../demo/surface-page.ts";
import { drawing, insert, plain, rowOf } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { done, named, versionsPage } from "./versions-page.ts";

const openSurface = await oneServer();
const OFFERED = `[...document.querySelectorAll('.refused[role="group"] .said')].map((one) => one.textContent)`;
const LINE = "The castle opens at nine";
const TYPED = "abc and lunch at two";

for (const who of ["Exo", "another person"] as const)
  void it(`a sentence typed right behind a word that ${who} replaces meanwhile is offered whole, once, and all see the same line`, { skip }, async () => {
    const surface = await openSurface([insert("castle", plain, { "": LINE })]);
    try {
      const bob = await surface.another("Bob");
      await surface.putCaret("castle");
      await holdBack(surface.browser);
      // First, so that the word still stands before her; her letters come to Pi Roam after the change all the same.
      await surface.typeEach(TYPED);
      if (who === "Exo") assert.ok((await surface.exo.act({ do: "text", ref: "castle", old: "nine", new: "ten" })).ok);
      else {
        await bob.putCaret("castle");
        while ((await bob.caret()) !== "castle: The castle opens at |") await bob.press("Backspace");
        await bob.typeEach("ten");
      }
      const now = "The castle opens at ten";
      await surface.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], now); });
      await letGo(surface.browser);
      await surface.browser.wait(`${OFFERED}.length > 0`);
      for (const one of [surface, bob]) await one.says("castle", now);
      // What is typed next goes in, and nothing is offered for it.
      await surface.putCaret("castle");
      await surface.typeEach(" sharp");
      for (const one of [surface, bob]) await one.says("castle", `${now} sharp`);
      await surface.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], `${now} sharp`); });
      assert.deepEqual(await surface.browser.evaluate(OFFERED), [TYPED]);
      assert.deepEqual(await bob.browser.evaluate(OFFERED), []);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("words typed in a line while another person brings back a version without it: what was saved is in the version just before, the rest is offered, each letter once", { skip }, async () => {
  const surface = await openSurface([insert("top", plain, { "": "Top" })]);
  try {
    const bob = await surface.another("Bob");
    const his = await versionsPage(surface.page.server, { ...surface.page.as, person: bob.person }, surface.session, "his calls");
    const old = named(await his.finish("without it"));
    done(await his.act(insert("castle", plain, { "": LINE })));
    await surface.putCaret("castle");
    await surface.typeEach(" sharp");
    await surface.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], `${LINE} sharp`); });
    await holdBack(surface.browser);
    await surface.typeEach(TYPED);
    done(await his.bringBack("back", old));
    await letGo(surface.browser);
    await surface.browser.wait(`${OFFERED}.join("").length >= ${String(TYPED.length)}`);
    for (const { browser } of [surface, bob]) await browser.wait(`!document.querySelector('.b[data-id="castle"]')`);
    // In one piece or more, as they were sent.
    assert.equal(await surface.browser.evaluate(`${OFFERED}.join("")`), TYPED);
    const [, justBefore] = (await his.list()).versions;
    assert.deepEqual((await his.readVersion(justBefore?.id ?? "")).blocks.map(({ words }) => words[""]), ["Top", `${LINE} sharp`]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a sentence typed right behind a word and taken back by Ctrl+Z, while another replaces the word, is not offered; done again it stands behind his", { skip }, async () => {
  const surface = await openSurface([insert("castle", plain, { "": LINE })]);
  try {
    const bob = await surface.another("Bob");
    const { undo, redo } = undoingOn(surface.browser);
    const now = "The castle opens at ten";
    const both = async (words: string) => {
      for (const one of [surface, bob]) await one.says("castle", words);
      await surface.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], words); });
    };
    await surface.putCaret("castle");
    await holdBack(surface.browser);
    await surface.typeEach(TYPED);
    await undo();
    await surface.says("castle", LINE);
    // His change comes to Pi Roam before all of hers.
    await bob.putCaret("castle");
    while ((await bob.caret()) !== "castle: The castle opens at |") await bob.press("Backspace");
    await bob.typeEach("ten");
    await surface.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], now); });
    await letGo(surface.browser);
    await both(now);
    await redo();
    await both(now + TYPED);
    // What the device still kept of it would be offered by the next page.
    await surface.browser.reload();
    await surface.putCaret("castle");
    await surface.typeEach("!");
    await both(`${now}${TYPED}!`);
    for (const { browser } of [surface, bob]) assert.deepEqual(await browser.evaluate(OFFERED), []);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("words typed in a field right behind a word that Exo replaces meanwhile are offered", { skip }, async () => {
  const surface = await openSurface([insert("note", { type: "input", text: true, value: { holds: "words", long: true } }, { "": "Note", value: "window" })]);
  try {
    const field = `document.querySelector('[data-words="note"] textarea')`;
    await surface.browser.wait(`${field}?.disabled === false`);
    await surface.browser.evaluate(`${field}.focus(); ${field}.setSelectionRange(6, 6)`);
    await holdBack(surface.browser);
    await surface.typeEach(TYPED);
    assert.ok((await surface.exo.act({ do: "text", ref: "note", slot: "value", old: "window", new: "aisle" })).ok);
    await letGo(surface.browser);
    await surface.browser.wait(`${OFFERED}.length > 0`);
    assert.deepEqual(await surface.browser.evaluate(OFFERED), [TYPED]);
    await surface.browser.wait(`${field}.value === "aisle"`);
    await surface.saved((blocks) => { assert.equal(blocks.get("note")?.words["value"], "aisle"); });
  } finally {
    await surface.close();
  }
});

for (const [what, slot, words, old, now] of [
  ["a step's name", "", "Book the train", "train", "Book the bus"],
  ["the detail of a step", "cell:how", "by phone", "phone", "by bus"],
] as const)
  void it(`a sentence typed in ${what} right behind a word that Exo replaces meanwhile is offered whole, once`, { skip }, async () => {
    const surface = await openSurface([
      drawing("day", "timeline", [{ id: "when", holds: "time" }, { id: "how", holds: "words" }], "The day"),
      rowOf("day", "train", "Book the train", { when: { time: "09:00" } }, { "cell:how": "by phone" }),
    ]);
    try {
      const { browser } = surface;
      const bob = await surface.another("Bob");
      const place = surface.part("train", slot === "" ? ".txt" : `[data-slot="${slot}"]`);
      await surface.putCaret("train");
      await browser.wait(`${place}?.contentEditable === "plaintext-only"`);
      await browser.evaluate(`${place}.focus(); getSelection().selectAllChildren(${place}); getSelection().collapseToEnd()`);
      await holdBack(browser);
      await surface.typeEach(TYPED);
      assert.equal(await browser.evaluate(`${place}.textContent`), words + TYPED);
      assert.ok((await surface.exo.act({ do: "text", ref: "train", ...(slot !== "" && { slot }), old, new: "bus" })).ok);
      await letGo(browser);
      await browser.wait(`${OFFERED}.length > 0`);
      for (const one of [browser, bob.browser]) await one.wait(`${place}.textContent === ${JSON.stringify(now)}`);
      await surface.saved((blocks) => { assert.equal(blocks.get("train")?.words[slot], now); });
      assert.deepEqual(await browser.evaluate(OFFERED), [TYPED]);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
