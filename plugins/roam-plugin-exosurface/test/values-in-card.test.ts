// What a person sets inside a card or a toggle on a surface in Pi Roam, in real browsers: as outside one, on the same path.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody, InputBlock } from "../editor/blocks.ts";
import { insert } from "./every-kind.ts";
import { onOneServer } from "./keeping-hands.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const openSurface = await onOneServer(skip);
const input = (ref: string, value: InputBlock["value"], words: Record<string, string>, parent: string) => insert(ref, { type: "input", text: true, value }, words, parent);
const todo = (ref: string, words: string, parent: string) => input(ref, { holds: "check", value: false }, { "": words }, parent);
const group = (ref: string, value: Extract<BlockBody, { type: "group" }>["value"], words: string) => insert(ref, { type: "group", text: true, value } as BlockBody, { "": words });
const option = (ref: string, words: string) => insert(ref, { type: "option", text: true, value: { sends: ref } }, { "": words }, "meal");
const BLOCKS = [
  group("trip", { as: "card" }, "Trip"),
  todo("paid", "Paid", "trip"),
  input("leave", { holds: "time", value: "09:00" }, { "": "Leave" }, "trip"),
  input("rice", { holds: "number", value: 20, unit: "kilograms" }, { "": "Rice" }, "trip"),
  input("meal", { holds: "choice", many: false, picked: ["fish"] }, { "": "Meal" }, "trip"),
  option("fish", "Fish"),
  option("soup", "Soup"),
  input("nights", { holds: "number", value: 3, unit: "", slider: { min: 0, max: 10 } }, { "": "Nights" }, "trip"),
  input("note", { holds: "words", long: true }, { "": "Note", value: "window seat" }, "trip"),
  group("now", { as: "toggle", open: true }, "Now"),
  todo("packed", "Packed", "now"),
  group("later", { as: "toggle", open: false }, "Later"),
  todo("keys", "Keys returned", "later"),
  group("sample", { as: "card", example: true }, "How it could look"),
  todo("drawn", "Only drawn", "sample"),
];
const picked = (option: string) => `document.querySelector('[data-id="trip"] .pick[aria-pressed="true"]')?.getAttribute("aria-label") === "Picked: ${option}"`;

void it("a to-do in a card, in an open and in a closed toggle is ticked; the other sees it, and it is saved", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    const openLater = (one: typeof bob | typeof surface) => one.browser.evaluate(`document.querySelector('[data-id="later"] summary').click()`);
    assert.doesNotMatch(await surface.words(), /[☐☑]/, "no letters that look like a box");
    await surface.tick("paid");
    await surface.tick("packed");
    await openLater(surface);
    await surface.tick("keys");
    await surface.values({ paid: true, packed: true, keys: true });
    await bob.values({ paid: true, packed: true });
    await openLater(bob);
    await bob.values({ keys: true });
    await surface.saved((blocks) => {
      for (const ref of ["paid", "packed", "keys"]) assert.deepEqual(blocks.get(ref)?.value, { holds: "check", value: true }, ref);
    });
    // By the keyboard, under the name it has outside.
    assert.equal(await bob.browser.evaluate(`(() => { const box = ${bob.part("paid", ".ck")}; box.focus(); return box.getAttribute("aria-label"); })()`), "Done: Paid");
    for (const type of ["keyDown", "keyUp"]) await bob.browser.call("Input.dispatchKeyEvent", { type, key: " ", code: "Space", windowsVirtualKeyCode: 32, ...(type === "keyDown" && { text: " " }) });
    await surface.values({ paid: false, packed: true });
    assert.equal(await bob.browser.evaluate(`document.activeElement === ${bob.part("paid", ".ck")}`), true, "the focus stays on the box");
    await surface.browser.reload();
    await surface.values({ paid: false, packed: true });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a time, a number and a choice in a card are set as outside; what cannot be set there does not look as if it could", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    await surface.fill("leave", "2pm", "Enter");
    await surface.fill("rice", "30", "Enter");
    await surface.pick("Soup");
    await bob.values({ leave: "14:00", rice: "30 kilograms" });
    await bob.browser.wait(picked("Soup"));
    await surface.fill("rice", "lots", "Enter");
    await surface.shows("Use a number, like 50 or 30 pages.");
    await surface.values({ rice: "30 kilograms" });
    await surface.saved((blocks) => {
      assert.deepEqual(["leave", "rice", "meal"].map((ref) => blocks.get(ref)?.value), [
        { holds: "time", value: "14:00" }, { holds: "number", value: 30, unit: "kilograms" }, { holds: "choice", many: false, picked: ["soup"] },
      ]);
    });
    const words = await surface.words();
    for (const said of ["Nights", "Note", "window seat", "Only drawn"]) assert.equal(words.split(said).length, 2, `${said}, once, in: ${words}`);
    const controls = await surface.browser.evaluate<readonly string[]>(
      `[...document.querySelectorAll('[data-id="trip"] :is(input, textarea, select, button, [role="slider"]), [data-id="sample"] :is(input, textarea, select, button)')]
        .filter((one) => one.offsetParent !== null && !one.closest(".marks") && !one.matches(".rm") && !one.matches('[data-id="trip"] > .hd, [data-id="sample"] > .hd')).map((one) => (one.closest(".pane") ? "option" : one.closest(".b").dataset.id) + " " + one.className.split(" ")[0])`,
    );
    assert.deepEqual(controls, ["paid ck", "leave when", "rice val", "option pick", "option pick", "nights ", "note "]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a refused tick in a card shows the surface's value again, and why; without the right the box is off", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    // What Bob's page sends stays on its way until his right is gone.
    await bob.browser.evaluate(`(() => { const send = WebSocket.prototype.send; const late = []; WebSocket.prototype.send = function (...sent) { late.push([this, sent]); }; window.letGo = () => { WebSocket.prototype.send = send; for (const [one, sent] of late) send.apply(one, sent); }; })()`);
    await bob.tick("paid");
    await bob.values({ paid: true });
    await surface.role(bob, "viewer");
    await bob.browser.evaluate("window.letGo()");
    await bob.shows("You do not have the right to do this on this surface.");
    await bob.values({ paid: false });
    await bob.browser.wait(`${bob.part("paid", ".ck")}.disabled && ${bob.part("packed", ".ck")}.disabled && ${bob.part("rice", ".val")}.readOnly`);
    await surface.values({ paid: false });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a line in a card has its comment button when the page opens, and one in a toggle each time that is opened", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const { browser } = surface;
    const button = (ref: string) => surface.part(ref, ".marks button");
    /** Soon, and with nothing else changed on the page. */
    const has = async (ref: string) => {
      const label = await browser.evaluate<string | null>(`new Promise((done) => { const end = Date.now() + 3000; (function look() { const one = ${button(ref)}; if (one || Date.now() > end) done(one?.getAttribute("aria-label") ?? null); else setTimeout(look, 20); })(); })`);
      assert.equal(label?.startsWith("Comment on "), true, `${ref}: ${String(label)}`);
    };
    const press = () => browser.evaluate(`document.querySelector('[data-id="later"] summary').click()`);
    await browser.reload();
    await browser.wait(surface.part("paid", ".ck"));
    for (const ref of ["paid", "leave", "rice", "packed"]) await has(ref);
    await press();
    await has("keys");
    await press();
    await browser.wait(`!${surface.part("keys", ".ck")}?.checkVisibility()`);
    await press();
    await has("keys");
    await browser.evaluate(`${button("keys")}.click()`);
    await browser.wait(`document.activeElement === document.querySelector(".thread textarea")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
