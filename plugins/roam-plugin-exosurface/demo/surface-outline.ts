// The step `outline` of demo/surface: Ann folds sections and jumps by the outline while Bob and Exo change the same surface on a
// real Pi Roam server. Then the outline, folded headings and a jump are pictured at both widths, in light and dark.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Browser, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { commenter } from "../test/comments/screen.ts";
import { foldingOn, heading, line } from "../test/folding-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { personAt } from "../test/support.ts";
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
