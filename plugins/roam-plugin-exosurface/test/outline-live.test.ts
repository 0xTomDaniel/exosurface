// The outline of a surface open in Pi Roam: what it lists while others work, and what choosing a heading does; and the new
// replies a folded heading holds.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { commenter } from "./comments/screen.ts";
import { foldingOn, heading, line } from "./folding-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { personAt } from "./support.ts";

const openSurface = await oneServer();
async function open(t: TestContext, blocks: Parameters<typeof openSurface>[0]) {
  const ann = await openSurface(blocks);
  t.after(() => ann.close());
  return { ann, hers: { ...foldingOn(ann.browser), ...handleOn(ann.browser) } };
}
/** Longer than the window. */
const LONG = [
  heading("plan", "Itinerary"), ...Array.from({ length: 40 }, (_, n) => line(`day-${String(n)}`, `Day ${String(n)}`)),
  heading("travel", "Travel"), line("out", "Out at seven"), heading("budget", "Budget", 2), line("hotel", "Hotel"), heading("notes", "Notes"), line("note", "Umbrella"),
];

void it("acceptance-outline-jump: Budget chosen in the outline opens Travel around it and comes into view, and the other fold stays", { skip }, async (t) => {
  const { ann, hers } = await open(t, LONG);
  const address = await ann.browser.evaluate("location.href");
  await hers.outline();
  await hers.lists("Itinerary <", "Travel", "  Budget", "Notes");
  await hers.jump("Notes");
  await hers.inView("notes");
  const bar = await ann.browser.evaluate<{ readonly bar: number; readonly top: number; readonly scrolled: number }>(`(() => {
    let scroller = document.querySelector(".exo-editor");
    while (!["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    return { bar: document.querySelector(".exo-bar").getBoundingClientRect().top, top: scroller.getBoundingClientRect().top, scrolled: scroller.scrollTop };
  })()`);
  assert.ok(bar.scrolled > 400 && bar.bar >= bar.top && bar.bar < bar.top + 40, `far down the bar with the outline stays at the top: ${JSON.stringify(bar)}`);
  await hers.fold("notes");
  await hers.fold("travel");
  await hers.says("travel", "3 lines");
  await ann.browser.evaluate(`document.querySelector('.b[data-id="plan"]').scrollIntoView({ block: "center" })`);
  await hers.outline();
  await hers.lists("Itinerary", "Travel, folded", "  Budget", "Notes, folded <");
  await hers.jump("Budget");
  await hers.inView("budget");
  await hers.says("travel", "");
  await hers.says("notes", "1 line");
  assert.equal(await ann.browser.evaluate("document.activeElement.dataset.id"), "budget", "a key goes on from there");
  assert.equal(await ann.browser.evaluate("document.querySelector('nav.outline')"), null);
  assert.equal(await ann.browser.evaluate("location.href"), address, "the same surface");
  // By keys alone: with no cursor in a line it is the section at the top of what is in view.
  await ann.browser.evaluate(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === "Outline").focus()`);
  await ann.press("Enter");
  await ann.browser.wait(`document.activeElement.closest("nav.outline") !== null`);
  assert.equal(await ann.browser.evaluate("document.activeElement.textContent"), "Itinerary");
  await ann.press("Escape");
  assert.equal(await ann.browser.evaluate("document.activeElement.textContent + document.activeElement.ariaExpanded"), "Outlinefalse");
  assert.deepEqual(ann.errors(), []);
});

void it("acceptance-outline-order: of two sections called Notes one is moved and one renamed, and the open outline follows", { skip }, async (t) => {
  const { ann, hers } = await open(t, [heading("trip", "Trip"), heading("one", "Notes", 2), line("a", "Bags"), heading("home", "Home"), heading("two", "Notes", 2), line("b", "Keys"), heading("last", "Last", 2)]);
  const bob = await ann.another("Bob");
  await hers.outline();
  await hers.lists("Trip <", "  Notes", "Home", "  Notes", "  Last");
  await handleOn(bob.browser).drag("one", { below: "b" });
  await hers.lists("Trip <", "Home", "  Notes", "  Notes", "  Last");
  await bob.putCaret("two", 0);
  await bob.typeEach("House ");
  await hers.lists("Trip <", "Home", "  House Notes", "  Notes", "  Last");
  assert.deepEqual(ann.errors(), []);
});

void it("acceptance-topic-heading: Exo adds Budget while she types in Itinerary; the outline has both and her place has not moved", { skip }, async (t) => {
  const { ann, hers } = await open(t, LONG.slice(0, 41));
  await ann.putCaret("day-20");
  await ann.browser.evaluate(`document.activeElement.scrollIntoView({ block: "center" })`);
  await ann.typeEach(" at");
  const place = () => ann.browser.evaluate<readonly unknown[]>(`[document.activeElement.closest(".b").dataset.id, getSelection().focusOffset, Math.round(document.activeElement.getBoundingClientRect().top)]`);
  const before = await place();
  assert.ok((await ann.exo.act({ ...heading("budget", "Budget"), before: "plan" }, { ...line("cost", "Hotel 500"), before: "plan" })).ok);
  await ann.browser.wait(`document.querySelector('.b[data-id="cost"]') !== null`);
  await hers.outline();
  await hers.lists("Budget", "Itinerary <");
  assert.deepEqual(await place(), before);
  await ann.typeEach(" ten");
  await ann.says("day-20", "Day 20 at ten");
  assert.deepEqual(ann.errors(), []);
});

void it("a folded heading says how many replies in it are new, and choosing them opens the thread", { skip }, async (t) => {
  const { ann, hers } = await open(t, LONG);
  const { server } = ann.page;
  const bob = await personAt(server, "Bob");
  const replies = await commenter(server, ann.session, bob);
  await ann.browser.evaluate(`document.querySelector('.b[data-id="hotel"]').scrollIntoView({ block: "center" })`);
  await hers.fold("travel");
  await replies.add("price", "hotel", "Is that the price?");
  await replies.reply("again", "t-price", "Or per night?");
  await hers.says("travel", "3 lines2 new");
  await hers.outline();
  await hers.lists("Itinerary <", "Travel, folded", "  Budget, 2 new", "Notes");
  await ann.press("Escape");
  await hers.click(`document.querySelector('.b[data-id="travel"] .fresh')`);
  await ann.browser.wait(`document.querySelector(".thread")?.checkVisibility() && [...document.querySelectorAll(".thread .msg")].length === 2`);
  await hers.says("travel", "");
  assert.deepEqual(await ann.browser.evaluate(`[...document.querySelectorAll(".b.about")].map((one) => one.dataset.id)`), ["hotel"]);
  // Read now, so it holds nothing new when it is folded again, and the open comments go with their line.
  await ann.browser.wait(`document.querySelector('.b[data-id="hotel"] .bub:not(.new)') !== null`);
  await hers.fold("travel");
  await hers.says("travel", "3 lines");
  assert.equal(await ann.browser.evaluate(`document.querySelector(".thread")?.checkVisibility() ?? false`), false);
  assert.deepEqual(ann.errors(), []);
});
