// The step `menu` of demo/surface: Ann, 1100 pixels wide with a mouse and keys, and Bob, 390 wide with a finger, comment on blocks, turn
// lines into other kinds and duplicate blocks by the handle's menu, on one surface of a real Pi Roam server. Every check is what both pages show.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "../test/every-kind.ts";
import { KEEP, keepingOn } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const line = (ref: string, words: string, body: BlockBody = plain) => insert(ref, body, { "": words });
const BLOCKS = [line("day", "Monday", heading), line("bags", "Pack bags"), line("taxi", "Taxi", { type: "input", text: true, value: { holds: "number", value: 80, unit: "$" } }), line("train", "Book the train")];
const NEW_BOX = `((box) => box?.placeholder === "New comment" && box.value === "" && document.activeElement === box)(document.querySelector(".thread textarea"))`;
const comments = (ref: string, count: string) => `(document.querySelector('.b[data-id="${ref}"] .marks .bub')?.firstChild.textContent ?? "") === "${count}"`;

export async function menu(pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, WIDE);
  let checks = 0;
  const check = (id: string, what: string) => { console.log(`ok ${String(++checks)}${id && ` shared-page#${id}`}: ${what}`); };
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    const people = [surface, bob];
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    const picture = async (name: string, { browser }: typeof bob | typeof surface) => {
      for (const colors of ["dark", "light"] as const) {
        await browser.colorScheme(colors);
        await browser.screenshot(join(pictures, `menu-${name}-${browser === surface.browser ? "1100" : "390"}-${colors}.png`));
      }
    };
    await hers.press("bags");
    await hers.choose(KEEP);
    for (const one of people) await keepingOn(one.browser).says("bags", "kept");

    await hers.press("bags");
    await picture("handle", surface);
    await hers.choose("Comment");
    await surface.browser.wait(NEW_BOX);
    await surface.type("The small ones?");
    await surface.press("Enter");
    for (const one of people) await one.browser.wait(comments("bags", "1"));
    check("", "Ann presses Comment in the menu and types at once; Bob sees one comment on the line");
    await his.tap("bags");
    await picture("handle", bob);
    await bob.press("Escape");
    await his.tap("bags", "Comment");
    await bob.browser.wait(NEW_BOX);
    await bob.type("And who packs?");
    await bob.press("Enter");
    for (const one of people) await one.browser.wait(comments("bags", "2"));
    check("", "Bob does it with a finger on the same line: a new comment beside the first; Ann sees two");
    await bob.press("Escape");

    await bob.putCaret("train", 4);
    await hers.key("bags", "Enter");
    await hers.byKeys(surface.press, "Turn into…");
    await picture("turn", surface);
    await hers.byKeys(surface.press, "To-do");
    for (const one of people) {
      await one.values({ bags: false });
      await one.says("bags", "Pack bags");
      await keepingOn(one.browser).says("bags", "kept");
      await one.browser.wait(comments("bags", "2"));
    }
    check("acceptance-keep-person", "Ann turns the kept line into a to-do with the keys: both see the same words, still kept, with its two comments");
    assert.deepEqual([await surface.caret(), await bob.caret()], ["bags: Pack bags|", "train: Book| the train"]);
    check("", "her cursor is at the end of its words, and Bob's stays in the line he is in");
    await his.tap("train", "Turn into…");
    await picture("turn", bob);
    await bob.press("Escape");
    await his.tap("train", "Turn into…", "Time and plan");
    for (const one of people) await one.values({ train: "" });
    check("", "Bob turns a line into a time with a finger; both see it");

    await his.tap("taxi", "Duplicate");
    for (const one of [hers, his]) await one.shows(["Monday", "Pack bags", "Taxi", "Taxi", "Book the train"]);
    await hers.key("bags", "Enter");
    await hers.byKeys(surface.press, "Duplicate");
    for (const one of [hers, his]) await one.shows(["Monday", "Pack bags", "Pack bags", "Taxi", "Taxi", "Book the train"]);
    await hers.press("day");
    await hers.choose("Duplicate");
    for (const one of [hers, his]) await one.shows(["Monday", "Monday", "Pack bags", "Pack bags", "Taxi", "Taxi", "Book the train"]);
    const blocks = (await surface.exo.read()).blocks;
    const [, day, , bags, , taxi] = blocks;
    if (!day || !bags || !taxi) throw new Error("the duplicates are not saved");
    assert.deepEqual([new Set(blocks.map(({ ref }) => ref)).size, bags.keep, taxi.value], [7, null, { holds: "number", value: 80, unit: "$" }]);
    for (const one of people) {
      await one.values({ [bags.ref]: false, [taxi.ref]: "$80" });
      await keepingOn(one.browser).says(bags.ref, "");
      await one.browser.wait(comments(bags.ref, ""));
    }
    check("", "duplicates by finger, keys and mouse stand right below: the same words and values, not kept, no comments; the heading's is its line alone");
    for (const one of people) await picture("after", one);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  console.log(`pictures: ${pictures}`);
}
