// People typing in the lines of a surface in Pi Roam, in real browsers: shared-page#acceptance-two-type on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const line = (ref: string, words: string, before: string | null = null) => insert(ref, plain, { "": words }, null, before);

void it("two people type at the start and the end of one line at once; both see both, each keeps the caret", { skip }, async () => {
  const surface = await openSurface([line("one", "first line"), line("b1", "pack bags"), line("two", "last line")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("b1", 0);
    await bob.putCaret("b1");
    await Promise.all([surface.typeEach("First "), bob.typeEach(" tonight")]);
    await Promise.all([surface, bob].map((one) => one.says("b1", "First pack bags tonight")));
    assert.deepEqual([await surface.caret(), await bob.caret()], ["b1: First |pack bags tonight", "b1: First pack bags tonight|"]);
    while ((await surface.exo.read()).blocks.find(({ ref }) => ref === "b1")?.words[""] !== "First pack bags tonight") await new Promise((done) => setTimeout(done, 20));

    // Exo changes the page around the line while Bob is in it.
    assert.ok((await surface.exo.act(line("new", "from Exo", "b1"), { do: "move", ref: "b1", parent: null, before: "one" }, { do: "remove", ref: "two" })).ok);
    await bob.says("new", "from Exo");
    await bob.typeEach("!");
    await surface.says("b1", "First pack bags tonight!");
    assert.equal(await bob.caret(), "b1: First pack bags tonight!|");
    assert.deepEqual((await bob.lines()).map(({ ref }) => ref), ["b1", "one", "new"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("keeps what was typed right before a reload", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack")]);
  try {
    await surface.putCaret("b1");
    await surface.type(" bags");
    await surface.browser.reload();
    await surface.says("b1", "pack bags");
    // One line pasted with its break stays in the line.
    await surface.putCaret("b1", 4);
    await surface.browser.evaluate(`(() => { const clipboardData = new DataTransfer(); clipboardData.setData("text/plain", " the big \\n"); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })); })()`);
    await surface.type(" ");
    await surface.says("b1", "packthe big  bags");
    assert.equal(await surface.caret(), "b1: packthe big | bags");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a word being composed stays whole while others write in the line and move it", { skip }, async () => {
  const surface = await openSurface([line("one", "first line"), line("b1", "pack")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("b1");
    const compose = (text: string) => surface.browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await compose("k");
    await compose("ka");
    await bob.putCaret("b1", 0);
    await bob.typeEach("Now ");
    assert.ok((await surface.exo.act({ do: "move", ref: "b1", parent: null, before: "one" }, line("new", "from Exo"))).ok);
    await surface.says("new", "from Exo");
    await bob.says("b1", "Now packka");
    assert.equal(await surface.caret(), "b1: packka|", "the letters under the composition are left alone");
    await compose("kan");
    await surface.type("缶");
    await Promise.all([surface, bob].map((one) => one.says("b1", "Now pack缶")));
    assert.equal(await surface.caret(), "b1: Now pack缶|");
    assert.deepEqual((await surface.lines()).map(({ ref }) => ref), ["b1", "one", "new"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("the caret stands where its letter was when another person deletes the words around it", { skip }, async () => {
  const surface = await openSurface([insert("b1", plain, { "": "pack all bags" })]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("b1", 7);
    assert.equal(await surface.caret(), "b1: pack al|l bags");
    await bob.putCaret("b1", 9);
    for (let n = 0; n < 4; n++) await bob.press("Backspace");
    await surface.says("b1", "pack bags");
    assert.equal(await surface.caret(), "b1: pack |bags");
    await surface.type("two ");
    await Promise.all([surface.says("b1", "pack two bags"), bob.says("b1", "pack two bags")]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
