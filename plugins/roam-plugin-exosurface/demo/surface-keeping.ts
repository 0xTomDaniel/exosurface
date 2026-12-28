// The step `keep` of demo/surface: Ann keeps blocks of one surface of a real Pi Roam server by the handle's menu, Exo and Bob change
// what they may, all but the kept is cleared and put back, and four blocks are kept as one, filled by Exo and copied blank. Every check is what a page shows, both people's where both see it.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "../test/every-kind.ts";
import { COPY, inNextRound, KEEP, KEEP_ALL, keepingOn, LOCK, STOP } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const line = (ref: string, words: string, body: BlockBody = plain) => insert(ref, body, { "": words });
const BLOCKS = [
  line("day", "Monday", heading), line("bags", "Pack bags"),
  line("dinner", "Dinner by the river", { type: "input", text: true, value: { holds: "time", value: "19:00" } }),
  line("taxi", "Taxi", { type: "input", text: true, value: { holds: "number", value: 80, unit: "$" } }),
  insert("hotel", { type: "group", text: true, value: { as: "card" } }, { "": "Hotel" }), insert("nights", plain, { "": "Two nights" }, "hotel"),
  line("train", "Book the train"),
];

export async function keeping(pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, WIDE);
  let checks = 0;
  /** `id`: the criterion it shows; "" where Exo is not asked, as `asked` shows that one. */
  const check = (id: string, what: string) => { console.log(`ok ${String(++checks)}${id && ` shared-page#${id}`}: ${what}`); };
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    const [hers, his, hand] = [keepingOn(surface.browser), keepingOn(bob.browser), handleOn(surface.browser)];
    const both = async (ref: string, said: string) => { for (const one of [hers, his]) await one.says(ref, said); };
    const choose = async (ref: string, item: string) => {
      await hand.press(ref);
      await hand.choose(item);
    };
    /** Ann's page is 1100 pixels wide, Bob's 390. */
    const picture = async (name: string, ...of: readonly ("1100" | "390")[]) => {
      for (const width of of) {
        const { browser } = width === "1100" ? surface : bob;
        for (const colors of ["dark", "light"] as const) {
          await browser.colorScheme(colors);
          await browser.screenshot(join(pictures, `keep-${name}-${width}-${colors}.png`));
        }
      }
    };
    await choose("bags", KEEP);
    await both("bags", "kept");
    check("acceptance-keep", "Ann keeps a line in its menu; both see it as kept");
    for (const ref of ["day", "dinner", "taxi", "hotel"]) {
      await choose(ref, KEEP);
      await both(ref, "kept");
    }
    await choose("taxi", LOCK);
    await both("taxi", "locked");
    assert.ok((await surface.exo.act({ do: "keep", ref: "train", keep: "words" })).ok);
    await both("train", "kept by Exo");
    for (const one of [surface, bob]) {
      await handleOn(one.browser).press("dinner");
      await picture("menu", one === surface ? "1100" : "390");
      await one.press("Escape");
    }

    assert.ok((await surface.exo.act({ do: "value", ref: "dinner", field: "value", value: "20:00" })).ok);
    await surface.values({ dinner: "20:00" });
    await surface.says("dinner", "Dinner by the river");
    await both("dinner", "kept");
    check("", "Exo moves the kept time by an hour: 20:00 beside the same words, still kept");
    await choose("bags", STOP);
    await both("bags", "");
    assert.ok((await surface.exo.act({ do: "text", ref: "bags", old: "bags", new: "lunch" })).ok);
    for (const one of [surface, bob]) await one.says("bags", "Pack lunch");
    await both("day", "kept");
    check("", "under the kept heading Exo changes a line; the heading is still kept");
    await bob.putCaret("dinner");
    await bob.typeEach(" with Ann");
    for (const one of [surface, bob]) await one.says("dinner", "Dinner by the river with Ann");
    await both("dinner", "kept");
    check("acceptance-keep-person", "Bob edits the kept line: new words, still kept");
    await surface.putCaret("train", 0);
    await surface.press("Backspace");
    await surface.shows("Kept blocks can't be removed. Choose “Stop keeping” first.");
    await surface.says("train", "Book the train");
    check("acceptance-keep-no-delete", "Backspace at the start of a kept line: it stays, and the surface says why");
    await picture("refused", "1100");
    await choose("train", STOP);
    await both("train", "");
    check("acceptance-keep-exo", "Ann stops keeping the line that Exo kept; both see it as not kept");

    const left = ["Monday", "Dinner by the river with Ann", "Taxi", "Two nights"];
    const all = ["Monday", "Pack lunch", "Dinner by the river with Ann", "Taxi", "Two nights", "Book the train"];
    await surface.putCaret("bags");
    await hers.hold("day", "shift");
    await hers.hold("taxi", "shift");
    await hers.chosen(["day", "bags", "dinner", "taxi"]);
    await picture("chosen", "1100");
    await surface.press("Escape");
    await handleOn(bob.browser).press("day");
    await handleOn(bob.browser).choose("Select more");
    await his.hold("taxi", "tap");
    await his.chosen(["day", "bags", "dinner", "taxi"]);
    await picture("chosen", "390");
    await bob.press("Escape");
    await his.chosen([]);
    check("acceptance-keep-several", "a heading and three lines are chosen: with Shift by Ann, with a finger by Bob");

    for (const [one, name, width] of [[surface, "Ann", "1100"], [bob, "Bob", "390"]] as const) {
      await keepingOn(one.browser).bar("Clear all but kept");
      for (const page of [hers, his]) await page.shows(left);
      await one.shows("Cleared everything that isn't kept.");
      check("acceptance-clear", `${name} clears all but kept: both see only the kept blocks`);
      await picture("cleared", width);
      await keepingOn(one.browser).bar("Put the others back");
      for (const page of [hers, his]) await page.shows(all);
      check("acceptance-clear", `one press of ${name}'s puts the others back where they were`);
    }

    for (const ref of ["day", "dinner", "taxi", "hotel"]) {
      await choose(ref, STOP);
      await both(ref, "");
    }
    // What is to be empty in every copy.
    assert.ok((await surface.exo.act({ do: "text", ref: "bags", old: "Pack lunch", new: "" })).ok);
    for (const one of [surface, bob]) await one.says("bags", "");
    await surface.putCaret("train");
    await hers.hold("day", "shift");
    await hers.hold("taxi", "shift");
    await hand.press("dinner");
    await picture("several", "1100");
    await hand.choose(KEEP_ALL);
    const group = ["day", "bags", "dinner", "taxi"];
    for (const page of [hers, his]) await page.together(group);
    await both("day", "kept together");
    check("acceptance-keep-several", "one press of Keep: both see the heading and its three lines as one kept group");
    await picture("group", "1100", "390");
    await inNextRound(surface, { do: "text", ref: "bags", old: "", new: "Tickets and cash" });
    for (const one of [surface, bob]) await one.says("bags", "Tickets and cash");
    for (const page of [hers, his]) await page.marked("bags");
    assert.equal((await surface.exo.act({ do: "text", ref: "dinner", old: "river", new: "lake" })).ok, false);
    for (const page of [hers, his]) await page.together(group);
    check("", "Exo writes in the line that was empty, with its mark, and may not in the others; the group is still kept");
    await choose("taxi", COPY);
    const first = ["Monday", "Tickets and cash", "Dinner by the river with Ann", "Taxi"], blank = ["Monday", "", "Dinner by the river with Ann", "Taxi"];
    for (const page of [hers, his]) await page.shows([...first, ...blank, "Two nights", "Book the train"]);
    check("acceptance-keep-copy", "a blank copy stands below: the same words, time and amount, and its open line empty; the first is as it was");
    await picture("copy", "1100", "390");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  await copied(check);
  await barGrows(check, pictures);
  console.log(`pictures: ${pictures}`);
}

/**
 * Exo removes a line, and its bar gets a button more, on a narrow page a row more; put back, the row goes. Four people have the
 * surface open: two at its top with their cursor nowhere, one further down, one in a line.
 */
async function barGrows(check: (id: string, what: string) => void, pictures: string): Promise<void> {
  const surface = await openSurface([line("trip", "Trip", heading), ...Array.from({ length: 40 }, (_, n) => line(`n${String(n)}`, `Line ${String(n)}`))], WIDE);
  try {
    const [bob, cara, dan] = [await surface.another("Bob"), await surface.another("Cara"), await surface.another("Dan")];
    // At this width the bar's buttons just fill their row, and one more takes a new one.
    for (const { browser } of [bob, cara, dan]) await browser.size({ ...NARROW, width: 414 });
    await cara.browser.evaluate(`${cara.part("n30", ".txt")}.scrollIntoView({ block: "center" })`);
    let typedIn = "n2";
    await dan.putCaret(typedIn);
    const all = [surface, bob, cara, dan];
    /** Once every page has the button or not, and two pictures later, as the browser moves a page only while it draws: how high the bar is for Bob, how far the two at the top are scrolled and how much of the title lies under the bar, and where the others' lines stand. */
    const seen = async (removed: boolean) => {
      for (const { browser } of all) {
        await keepingOn(browser).barHas("Removed 1", removed);
        await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
      }
      const top = ({ browser }: Pick<typeof bob, "browser">) => browser.evaluate<{ bar: number; stands: { scrolled: number; under: number } }>(`(() => {
        let scroller = document.querySelector(".sheet");
        while (scroller !== null && !["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
        const bar = document.querySelector(".exo-bar").getBoundingClientRect(), title = document.querySelector(".exo-editor > h1").firstElementChild.getBoundingClientRect();
        return { bar: bar.height, stands: { scrolled: (scroller ?? document.documentElement).scrollTop, under: Math.max(0, bar.bottom - title.top) } };
      })()`);
      const lineOf = (one: Pick<typeof bob, "browser" | "part">, ref: string) => one.browser.evaluate<number>(`Math.round(${one.part(ref, ".txt")}.getBoundingClientRect().top)`);
      const [ann, his] = [await top(surface), await top(bob)];
      return { bar: his.bar, stands: { ann: ann.stands, bob: his.stands, cara: await lineOf(cara, "n30"), dan: await lineOf(dan, typedIn) } };
    };
    const picture = async (name: string) => {
      for (const [one, width] of [[surface, "1100"], [bob, "414"]] as const) await one.browser.screenshot(join(pictures, `keep-bar-${name}-${width}.png`));
    };
    const before = await seen(false);
    /** To the pixel: the bar's rows are no whole number of them, and a page scrolls by whole ones. */
    const still = ({ cara: hers, dan: his, ...tops }: typeof before.stands, since = before.stands) => {
      const { cara: line, dan: typed, ...were } = since;
      assert.deepEqual(tops, were);
      assert.ok(Math.abs(hers - line) <= 1 && Math.abs(his - typed) <= 1, `the lines stood at ${String([line, typed])}, now at ${String([hers, his])}`);
    };
    assert.deepEqual([before.stands.ann, before.stands.bob], [{ scrolled: 0, under: 0 }, { scrolled: 0, under: 0 }]);
    await picture("before");
    assert.ok((await surface.exo.act({ do: "remove", ref: "n39" })).ok);
    const grown = await seen(true);
    await picture("after");
    assert.ok(grown.bar > before.bar, "the bar has a row more");
    still(grown.stands);
    check("", "Exo's bar gets a row more: who is at the top sees the whole title below it, at both widths; for one further down and one in a line their line stands still");
    await keepingOn(surface.browser).bar("Removed 1");
    const back = `document.querySelector('button[aria-label="Put back: Line 39"]')`;
    await surface.browser.wait(back);
    await surface.browser.evaluate(`${back}.click()`);
    const again = await seen(false);
    assert.equal(again.bar, before.bar);
    // Put back takes the person who pressed it to the line.
    still({ ...again.stands, ann: before.stands.ann });
    check("", "Ann puts the line back and the row goes: the three others see the page as it was, nobody's jumped");

    /** The row above what Exo did last, by its button: every page shows it, or none does. */
    const rows = async (button: "Remove all" | "Change all back", there: boolean) => {
      for (const { browser } of all) await browser.wait(`[...document.querySelectorAll(".sheet button")].some((one) => one.textContent === "${button}" && one.checkVisibility()) === ${String(there)}`);
    };
    // From here on Dan's page can go up as well as down: at its very top it could not follow a row that goes.
    typedIn = "n12";
    await dan.browser.evaluate(`${dan.part(typedIn, ".txt")}.scrollIntoView({ block: "center" })`);
    await dan.putCaret(typedIn);
    const { stands: stood } = await seen(false);
    await rows("Remove all", true);
    assert.ok((await surface.exo.actIn(8, { do: "remove", ref: "n38" })).ok);
    await rows("Remove all", false);
    still({ ...(await seen(true)).stands, ann: stood.ann }, stood);
    check("acceptance-typing-still", "Exo's next round takes the row \"Exo added 41 blocks\" away: for one further down and one in a line their line stands still, and at the top the title stays in sight");
    assert.ok((await surface.exo.actIn(9, { do: "text", ref: "n0", old: "Line 0", new: "Line zero" }, { do: "text", ref: "n1", old: "Line 1", new: "Line one" })).ok);
    await rows("Change all back", true);
    still({ ...(await seen(true)).stands, ann: stood.ann }, stood);
    check("acceptance-typing-still", "the round after it brings such a row, and one under each line it changed: the same");
    await dan.typeEach("!");
    await dan.says(typedIn, "Line 12!");
    await surface.saved((blocks) => { assert.equal(blocks.get(typedIn)?.words[""], "Line 12!"); });
    check("acceptance-typing-still", "a letter Dan types then stands in his line");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

/** A kept group with columns, its open line filled in, and a blank copy of it. */
async function copied(check: (id: string, what: string) => void): Promise<void> {
  const stack: BlockBody = { type: "group", text: true, value: { as: "stack" } };
  const inside = (ref: string, words: string, body: BlockBody, parent: string) => insert(ref, body, { "": words }, parent);
  const surface = await openSurface([
    line("day", "Tuesday", heading), insert("both", { type: "group", text: false, value: { as: "columns" } }, {}),
    inside("left", "", stack, "both"), inside("must", "Must see", plain, "left"), inside("right", "", stack, "both"), inside("open", "", plain, "right"), line("last", "Go"),
  ], WIDE);
  try {
    const [hers, hand] = [keepingOn(surface.browser), handleOn(surface.browser)];
    assert.ok((await surface.exo.act({ do: "keep", ref: "day", keep: "words", with: ["both"] })).ok);
    await surface.putCaret("open");
    await surface.typeEach("The old mill");
    await surface.saved((blocks) => { assert.equal(blocks.get("open")?.words[""], "The old mill"); });
    const was = (await surface.exo.read()).blocks;
    await hand.press("day");
    await hand.choose(COPY);
    await hers.shows(["Tuesday", "Must see", "The old mill", "Tuesday", "Must see", "", "Go"]);
    await surface.saved((blocks) => { assert.equal(blocks.size, 13); });
    const now = (await surface.exo.read()).blocks;
    assert.deepEqual(now.filter(({ ref }) => was.some((block) => block.ref === ref)), was);
    const [must = "", open = ""] = [now[9]?.ref, now[11]?.ref];
    await hand.beside("must", "open");
    await hand.beside(must, open);
    check("acceptance-keep-copy", "a kept group with columns: its copy has the two side by side too, with the filled line empty, and the first is as it was");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
