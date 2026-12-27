// What a person writes in the lines inside a card or a toggle on a surface in Pi Roam, in real browsers: as in any line of the page.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { onOneServer } from "./keeping-hands.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const openSurface = await onOneServer(skip);
const group = (ref: string, value: Extract<BlockBody, { type: "group" }>["value"], words: string) => insert(ref, { type: "group", text: true, value } as BlockBody, { "": words });
const text = (ref: string, words: string, parent: string, body: BlockBody = plain) => insert(ref, body, { "": words }, parent);
const bullet: BlockBody = { type: "text", text: true, value: { as: "bullet" } };
type Surface = Awaited<ReturnType<typeof openSurface>>;
/** The words saved under a block, in order. */
const under = (surface: Surface, parent: string | null, words: readonly string[]) =>
  surface.saved((blocks) => { assert.deepEqual([...blocks.values()].filter((block) => block.parent === parent).map((block) => block.words[""]), words); });

void it("two people write in one line in a card and in an open toggle: each keeps the cursor, both see all letters, and they are saved", { skip }, async () => {
  const surface = await openSurface([
    group("trip", { as: "card" }, "Trip"),
    text("train", "the train", "trip"),
    text("bags", "Pack", "trip", bullet),
    insert("paid", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Paid" }, "trip"),
    insert("note", { type: "input", text: true, value: { holds: "words", long: true } }, { "": "Note", value: "window" }, "trip"),
    group("later", { as: "toggle", open: false }, "Later"),
    text("keys", "Return keys", "later"),
    group("sample", { as: "card", example: true }, "How it could look"),
    text("drawn", "Only drawn", "sample"),
  ]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("train");
    await bob.putCaret("train", 0);
    await Promise.all([surface.typeEach(" at nine"), bob.typeEach("Book ")]);
    for (const one of [surface, bob]) await one.says("train", "Book the train at nine");
    assert.deepEqual([await surface.caret(), await bob.caret()], ["train: Book the train at nine|", "train: Book |the train at nine"]);
    // While one types, the other sets a value and writes elsewhere in the card.
    await bob.tick("paid");
    await bob.putCaret("bags");
    await bob.typeEach(" light");
    await surface.says("bags", "Pack light");
    await surface.typeEach("!");
    assert.equal(await surface.caret(), "train: Book the train at nine!|");
    const field = `document.querySelector('[data-words="note"] textarea')`;
    await surface.browser.wait(`${field}?.disabled === false`);
    await surface.browser.evaluate(`${field}.focus(); ${field}.setSelectionRange(6, 6)`);
    await surface.typeEach(" seat");
    await bob.browser.wait(`${field}?.value === "window seat"`);
    const press = (one: typeof bob | Surface) => one.browser.evaluate(`document.querySelector('[data-id="later"] summary').click()`);
    // Folded and opened again, it is still a line to write in.
    for (let times = 0; times < 3; times++) await press(surface);
    await press(bob);
    await surface.putCaret("keys");
    await surface.typeEach(" on Monday");
    await bob.says("keys", "Return keys on Monday");
    await under(surface, "trip", ["Book the train at nine!", "Pack light", "Paid", "Note"]);
    await under(surface, "later", ["Return keys on Monday"]);
    assert.equal(await surface.browser.evaluate(`document.querySelectorAll('[data-id="sample"] :is([contenteditable="plaintext-only"], textarea):not([data-id="sample"] > .ln *)').length`), 0, "an example is only looked at");
    await surface.browser.reload();
    for (const [ref, words] of [["train", "Book the train at nine!"], ["bags", "Pack light"]] as const) await surface.says(ref, words);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Enter and Backspace in a card do what they do outside, and stay in the card; a press below it leads out", { skip }, async () => {
  const surface = await openSurface([group("trip", { as: "card" }, "Trip"), text("one", "Book the train", "trip"), text("two", "Pack", "trip", bullet)]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("one");
    await surface.press("Enter");
    await surface.typeEach("and seats");
    await under(surface, "trip", ["Book the train", "and seats", "Pack"]);
    await surface.putCaret("one", 5);
    await surface.press("Enter");
    await surface.typeEach("only ");
    await under(surface, "trip", ["Book ", "only the train", "and seats", "Pack"]);
    assert.match(await surface.caret(), /: only \|the train$/);
    for (let letters = "only ".length; letters > 0; letters--) await surface.press("Backspace");
    await surface.press("Backspace");
    assert.equal(await surface.caret(), "one: Book |the train");
    await under(surface, "trip", ["Book the train", "and seats", "Pack"]);
    // Nothing is joined over the card's edge.
    await surface.putCaret("one", 0);
    await surface.press("Backspace");
    await surface.typeEach("Do ");
    await bob.says("one", "Do Book the train");
    // An empty first line stays, with the cursor in it.
    await surface.putCaret("one", 0);
    await surface.press("Enter");
    const first = await surface.browser.evaluate<string>(`document.querySelector('[data-id="trip"] .viz .b').dataset.id`);
    await surface.putCaret(first);
    await surface.press("Backspace");
    assert.equal(await surface.caret(), `${first}: |`);
    await surface.typeEach("First");
    await under(surface, "trip", ["First", "Do Book the train", "and seats", "Pack"]);
    // A list goes on, a line above it too, and the cursor stays though the list has a new first.
    await surface.putCaret("two", 0);
    await surface.press("Enter");
    assert.equal(await surface.caret(), "two: |Pack");
    await surface.typeEach("Re");
    await surface.putCaret("two");
    await surface.press("Enter");
    await surface.typeEach("Lock");
    await under(surface, "trip", ["First", "Do Book the train", "and seats", "", "RePack", "Lock"]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].filter(({ parent }) => parent === "trip").map(({ value }) => (value as { readonly as: string }).as), ["plain", "plain", "plain", "bullet", "bullet", "bullet"]); });
    // The card is the last block of the surface.
    const below = await surface.browser.evaluate<{ readonly x: number; readonly y: number }>(`(({ left, bottom }) => ({ x: left + 40, y: bottom + 40 }))(document.querySelector('.b[data-id="trip"]').getBoundingClientRect())`);
    for (const type of ["mousePressed", "mouseReleased"]) await surface.browser.call("Input.dispatchMouseEvent", { type, ...below, button: "left", clickCount: 1 });
    await surface.typeEach("Below");
    await under(surface, null, ["Trip", "Below"]);
    await bob.browser.wait(`[...document.querySelectorAll(".sheet > .b > .ln > .txt")].some((one) => one.textContent === "Below")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("the only line of a card stays when Backspace is pressed in it empty, with the cursor in it", { skip }, async () => {
  const surface = await openSurface([group("trip", { as: "card" }, "Trip"), text("only", "", "trip")]);
  try {
    await surface.putCaret("only");
    await surface.press("Backspace");
    assert.equal(await surface.caret(), "only: |");
    await surface.typeEach("Pack");
    await under(surface, "trip", ["Pack"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
