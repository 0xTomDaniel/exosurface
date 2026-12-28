// The step `dragging` of demo/surface: Ann drags with the mouse in one browser and Bob sees it in another, on one surface of a real
// Pi Roam server. Then each kind of drag is pictured at both widths.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "../test/every-kind.ts";
import { handleOn } from "../test/moving-hands.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { holdBack, letGo, NARROW, openSurface, WIDE } from "./surface-page.ts";

const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const LINES = [
  ["food", "Food", heading], ["bread", "Bread"], ["milk", "Milk"], ["eggs", "Eggs"], ["way", "The way", heading], ["train", "Book the train"], ["bags", "Pack bags"],
] as const satisfies readonly (readonly [string, string, BlockBody?])[];
const BLOCKS = LINES.map(([ref, words, body = plain]) => insert(ref, body, { "": words }));
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };
const COLUMNS = [
  insert("first", plain, { "": "Before the trip" }), insert("set", { type: "group", text: false, value: { as: "columns" } }, {}),
  insert("left", COLUMN, { "": "" }, "set"), insert("bags", plain, { "": "Pack bags" }, "left"),
  insert("right", COLUMN, { "": "" }, "set"), insert("train", plain, { "": "Book the train" }, "right"), insert("door", plain, { "": "Lock the door" }),
];

export async function dragging(pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, WIDE);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    const both = async (what: string, words: readonly string[]) => {
      for (const one of [hers, his]) await one.shows(words);
      console.log(`ok   ${what}; both see: ${words.join(", ")}`);
    };
    await bob.putCaret("milk", 2);
    await hers.drag("food", { below: "bags" });
    await both("shared-page#acceptance-section: a heading dragged below another section, with its three lines", ["The way", "Book the train", "Pack bags", "Food", "Bread", "Milk", "Eggs"]);
    await hers.drag("bags", { below: "bread" });
    await both("shared-page#acceptance-drag: a line dragged between two others", ["The way", "Book the train", "Food", "Bread", "Pack bags", "Milk", "Eggs"]);
    assert.equal(await bob.caret(), "milk: Mi|lk");
    console.log("ok   Bob's cursor stayed where he types: milk: Mi|lk");
    await hers.drag("eggs", { rightOf: "train" });
    for (const one of [hers, his]) await one.beside("train", "eggs");
    console.log("ok   shared-page#acceptance-columns: a line dragged to another's right edge; both see the two side by side");
    for (const colors of ["light", "dark"] as const) {
      await surface.browser.colorScheme(colors);
      await surface.browser.screenshot(join(pictures, `dragging-columns-${colors}.png`));
    }
    await hers.drag("eggs", { below: "milk" });
    await both("shared-page#acceptance-columns-close: the only line of a column dragged out; the other has the full width", ["The way", "Book the train", "Food", "Bread", "Pack bags", "Milk", "Eggs"]);
    for (const one of [hers, his]) await one.full("train");

    await holdBack(surface.browser);
    await hers.drag("bags", { above: "way" });
    await his.drag("bags", { below: "eggs" });
    const accepted = ["The way", "Book the train", "Food", "Bread", "Milk", "Eggs", "Pack bags"];
    await his.shows(accepted);
    await letGo(surface.browser);
    await surface.shows("was moved by someone else since");
    await both("shared-page#acceptance-conflicting-move: an older move changes nothing, and Ann reads why", accepted);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  for (const [name, viewport] of [["1100", WIDE], ["390", NARROW]] as const) {
    await looks(name, viewport, pictures);
    await wholeSet(name, viewport, pictures);
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: lines, sections and columns dragged with the mouse, for both people");
}

/** The handle, what a drag shows, and the menu, each in a picture. */
async function looks(name: string, viewport: Viewport, pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, viewport);
  try {
    const { browser } = surface;
    const hers = handleOn(browser);
    const picture = async (what: string) => { writeFileSync(join(pictures, `dragging-${what}-${name}.png`), await corner(browser)); };
    await hers.mouse("mouseMoved", await hers.middle(hers.handle("bread")));
    await picture("handle");
    for (const [what, ref, to] of [["line", "bags", { above: "milk" }], ["section", "food", { below: "train" }], ...(viewport.phone ? [] : [["edge", "bags", { rightOf: "bread" }] as const])] as const) {
      await hers.lift(ref, to);
      await picture(what);
      await surface.press("Escape");
      await hers.letGo();
    }
    await hers.press("bread");
    await browser.screenshot(join(pictures, `dragging-menu-${name}.png`));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

/** The handle above a set of columns, as a hand comes to it, and the set dragged by it. On a narrow page there is none. */
async function wholeSet(name: string, viewport: Viewport, pictures: string): Promise<void> {
  const surface = await openSurface(COLUMNS, viewport);
  try {
    const { browser } = surface;
    const hers = handleOn(browser);
    if (viewport.phone) {
      await hers.there("bags", true);
      await hers.there("set", false);
      writeFileSync(join(pictures, `dragging-set-${name}.png`), await corner(browser));
      console.log(`ok   no handle above the columns at ${name}, where they stand as single lines with their own`);
      assert.deepEqual(surface.errors(), []);
      return;
    }
    await hers.there("set", true);
    const [line, handle] = [await hers.middle(`document.querySelector('[data-id="bags"]')`), await hers.middle(hers.handle("set"))];
    for (const at of [line, { x: handle.x, y: line.y }, handle]) await hers.mouse("mouseMoved", at, 0);
    for (const colors of ["dark", "light"] as const) {
      await browser.colorScheme(colors);
      writeFileSync(join(pictures, `dragging-set-handle-${name}-${colors}.png`), await corner(browser));
    }
    await hers.lift("set", { below: "door" });
    writeFileSync(join(pictures, `dragging-set-${name}.png`), await corner(browser));
    await hers.letGo();
    const now = ["Before the trip", "Lock the door", "Pack bags", "Book the train"];
    await hers.shows(now);
    console.log(`ok   a whole set of columns dragged by the handle above it at ${name}: ${now.join(", ")}`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

/** The top of the page's own part of the window. */
async function corner(browser: Browser): Promise<Buffer> {
  const clip = await browser.evaluate<object>(`(({ left, top, width }) => ({ x: left, y: top, width, height: 320, scale: 1 }))(document.querySelector(".sheet").getBoundingClientRect())`);
  await browser.evaluate("new Promise((done) => setTimeout(done, 100))");
  const { data } = (await browser.call("Page.captureScreenshot", { format: "png", clip })) as { readonly data: string };
  return Buffer.from(data, "base64");
}
