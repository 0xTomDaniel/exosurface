// The step `outline` of demo/surface: Ann folds sections and jumps by the outline while Bob and Exo change the same surface on a
// real Pi Roam server. Then the outline, folded headings and a jump are pictured at both widths, in light and dark, and what Exo's bar
// holds, by what is needed, at three widths.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Browser, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { commenter } from "../test/comments/screen.ts";
import { foldingOn, heading, line } from "../test/folding-hands.ts";
import { DOTS, keepingOn } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { exoOf, personAt } from "../test/support.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const lines = (day: string, ...all: readonly string[]) => all.map((words, n) => line(`${day}-${String(n)}`, words));
const TRIP = [
  heading("plan", "Itinerary"),
  heading("friday", "Friday", 2), ...lines("friday", "Train at nine", "Lunch by the river", "Museum until five", "Dinner at Rosa's"),
  heading("saturday", "Saturday", 2), ...lines("saturday", "Market in the morning", "Boat at noon", "Walk up to the castle", "Concert at eight"), heading("saturday-notes", "Notes", 2), line("umbrella", "Take the umbrella"),
  heading("sunday", "Sunday", 2), ...lines("sunday", "Late breakfast", "Pack bags", "Leave at three"),
  heading("travel", "Travel"), ...lines("travel", "Out at seven", "Back at noon", "Seats by the window"),
  heading("budget", "Budget", 2), ...lines("budget", "Hotel 300", "Trains 120", "Food 200"),
  heading("home", "At home"), ...lines("home", "Water the plants", "Leave the key next door"), heading("home-notes", "Notes", 2), line("door", "Lock the back door"),
];
const FRIDAY = ["Friday", "Train at nine", "Lunch by the river", "Museum until five", "Dinner at Rosa's"];
const inFold = (browser: Browser, ref: string) => browser.evaluate<boolean>(`!document.querySelector('.b[data-id="${ref}"]').checkVisibility()`);

export async function outline(pictures: string): Promise<void> {
  const surface = await openSurface(TRIP, WIDE);
  try {
    const { browser } = surface;
    const bob = await surface.another("Bob");
    const hers = { ...foldingOn(browser), ...handleOn(browser) };
    const his = { ...foldingOn(bob.browser), ...handleOn(bob.browser) };

    await hers.fold("friday");
    await hers.says("friday", "4 lines");
    assert.deepEqual([await inFold(browser, "friday-0"), await inFold(browser, "saturday"), await inFold(bob.browser, "friday-0")], [true, false, false]);
    console.log(`ok   shared-page#acceptance-fold-section: Ann folds ${FRIDAY[0] ?? ""}: its 4 lines are hidden, Saturday after it is seen`);
    await bob.putCaret("friday-0");
    await bob.typeEach(" sharp");
    await surface.saved((now) => { assert.equal(now.get("friday-0")?.words[""], "Train at nine sharp"); });
    await hers.says("friday", "4 lines");
    await hers.fold("friday");
    await surface.says("friday-0", "Train at nine sharp");
    assert.equal(await inFold(browser, "friday-0"), false);
    assert.equal(await inFold(bob.browser, "friday-0"), false);
    console.log("ok   shared-page#acceptance-fold-local: Bob's section stayed open, and Ann reads his words when she opens hers: Train at nine sharp");

    const address = await browser.evaluate("location.href");
    await hers.fold("travel");
    await hers.outline();
    await hers.jump("Budget");
    await hers.inView("budget");
    await hers.says("travel", "");
    assert.equal(await browser.evaluate("location.href"), address);
    console.log("ok   shared-page#acceptance-outline-jump: Budget chosen in the outline, inside the folded Travel: Travel is open, Budget in view, the same surface");

    await his.drag("saturday-notes", { below: "travel-2" });
    await bob.putCaret("home-notes", 0);
    await bob.typeEach("House ");
    await hers.outline();
    await hers.lists("Itinerary", "  Friday", "  Saturday", "  Sunday", "Travel", "  Notes", "  Budget <", "At home", "  House Notes");
    console.log("ok   shared-page#acceptance-outline-order: one Notes moved under Travel and the other renamed: the outline has both in their order, under their headings");
    await surface.press("Escape");

    await surface.putCaret("sunday-1");
    await browser.evaluate(`document.activeElement.scrollIntoView({ block: "center" })`);
    const place = () => browser.evaluate<readonly unknown[]>(`[getSelection().focusOffset, Math.round(document.activeElement.getBoundingClientRect().top)]`);
    await surface.typeEach(" and");
    const before = await place();
    assert.ok((await surface.exo.act({ ...heading("costs", "Trip costs"), before: "plan" }, { ...line("sum", "620 in all"), before: "plan" })).ok);
    await browser.wait(`document.querySelector('.b[data-id="sum"]') !== null`);
    await hers.outline();
    await hers.lists("Trip costs", "Itinerary", "  Friday", "  Saturday", "  Sunday <", "Travel", "  Notes", "  Budget", "At home", "  House Notes");
    assert.deepEqual(await place(), before);
    await surface.typeEach(" boots");
    await surface.says("sunday-1", "Pack bags and boots");
    console.log("ok   shared-page#acceptance-topic-heading: Exo adds Trip costs above while Ann types under Sunday: it is in the outline, and her line and cursor stand where they were");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  for (const [name, viewport] of [["1100", WIDE], ["390", NARROW]] as const) await looks(name, viewport, pictures);
  for (const width of [390, 640, 1100]) await bar(width, pictures);
  console.log(`pictures: ${pictures}`);
  console.log("ok: sections folded for one person alone, and the outline leads into them");
}

/** The outline open, two folded headings of which one holds new replies, and a heading just jumped to. */
async function looks(name: string, viewport: Viewport, pictures: string): Promise<void> {
  const surface = await openSurface(TRIP, viewport);
  try {
    const { browser } = surface;
    const hers = foldingOn(browser);
    const picture = async (what: string) => {
      for (const colors of ["dark", "light"] as const) {
        await browser.colorScheme(colors);
        await browser.screenshot(join(pictures, `outline-${what}-${name}-${colors}.png`));
      }
    };
    await hers.outline();
    await browser.wait(`document.querySelector("nav.outline") !== null`);
    await picture("open");
    await surface.press("Escape");
    await hers.fold("friday");
    await hers.fold("saturday");
    const replies = await commenter(surface.page.server, surface.session, await personAt(surface.page.server, "Bob"));
    await replies.add("boat", "saturday-1", "Is the boat booked?");
    await replies.reply("boat-2", "t-boat", "It is full by ten.");
    await hers.says("saturday", "4 lines2 new");
    await picture("folded");
    await hers.outline();
    await picture("folded-open");
    await hers.jump("Budget");
    await hers.inView("budget");
    await picture("jumped");
    assert.equal(await browser.evaluate(`((page) => page.scrollWidth <= page.clientWidth)(document.querySelector(".exo-editor"))`), true, "nothing goes past the side");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

/** The bar at rest, with each button that is needed, with several of them, and what is under its dots: one row all the time. */
async function bar(width: number, pictures: string): Promise<void> {
  const surface = await openSurface(TRIP, { ...(width === 390 ? NARROW : WIDE), width });
  try {
    const { browser, page: { server }, session } = surface;
    const hands = keepingOn(browser);
    const place = () => browser.evaluate<readonly number[]>(`[".surface-name", '.b[data-id="plan"]'].map((one) => document.querySelector(one).getBoundingClientRect().top)`);
    let before = await place();
    const picture = async (what: string) => {
      await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
      assert.deepEqual(await place(), before, `${what}: no line moved`);
      await browser.screenshot(join(pictures, `bar-${what}-${String(width)}.png`));
    };
    await picture("1-rest");
    const { change } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
    const { revision } = await surface.exo.read();
    await change({ id: "write-door", round: 1, asked: { revision, edits: [{ ref: "door", old: "Lock the back door", new: "Lock both doors" }] } }, context);
    await hands.barHas("Find Exo", true);
    // The row over what Exo added goes with its next round: that one is above the lines, and none of the bar's.
    await browser.wait(`![...document.querySelectorAll(".sheet button")].some((one) => one.textContent === "Remove all")`);
    before = await place();
    await picture("2-find");
    const replies = await commenter(server, session, await personAt(server, "Bob"));
    await replies.add("water", "home-0", "Who waters them?");
    await replies.reply("water-2", "t-water", "I can.");
    await hands.barHas("2 new replies", true);
    await picture("3-replies");
    await hands.bar("Pause Exo");
    await hands.barHas("Resume Exo", true);
    await picture("4-paused");
    if (width < 1100) {
      await foldingOn(browser).click(DOTS);
      await browser.wait(`${DOTS}.ariaExpanded === "true"`);
      await picture("5-under-the-dots");
      await surface.press("Escape");
    }
    if (width === 390) {
      await foldingOn(browser).click(`document.querySelector('.exo-bar button[aria-label="Show all of it"]')`);
      await picture("6-words-whole");
    }
    assert.deepEqual(surface.errors(), []);
    console.log(`ok   ${String(width)} wide: Exo's bar stays one row with Find Exo, new replies and Resume, and no line moves`);
  } finally {
    await surface.close();
  }
}
