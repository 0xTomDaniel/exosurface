// The outline of a surface open in Pi Roam: what it lists while others work, and what choosing a heading does; and the new
// replies a folded heading holds.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { commenter } from "./comments/screen.ts";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { insert } from "./every-kind.ts";
import { cursorIs, isInView } from "./exo-presence.ts";
import { foldingOn, heading, line } from "./folding-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { exoOf, personAt } from "./support.ts";

const openSurface = await oneServer();
async function open(t: TestContext, blocks: Parameters<typeof openSurface>[0]) {
  const ann = await openSurface(blocks);
  t.after(() => ann.close());
  return { ann, hers: { ...foldingOn(ann.browser), ...handleOn(ann.browser) } };
}
const SIZES = [["1100", { width: 1100, height: 900, phone: false }], ["390", { width: 390, height: 844, phone: true }]] as const;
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
  await hers.fold("notes");
  await hers.fold("travel");
  await hers.says("travel", "3 lines");
  await hers.scrollTo("plan");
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
  await hers.scrollTo("hotel");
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
  assert.ok(await ann.browser.evaluate<boolean>(`document.querySelector(".thread").textContent.includes("About: Hotel")`));
  // Read now, so it holds nothing new when it is folded again, and the open comments go with their line.
  await ann.browser.wait(`document.querySelector('.b[data-id="hotel"] button[aria-label="Comments on Hotel"]') !== null`);
  await hers.fold("travel");
  await hers.says("travel", "3 lines");
  assert.equal(await ann.browser.evaluate(`document.querySelector(".thread")?.checkVisibility() ?? false`), false);
  assert.deepEqual(ann.errors(), []);
});

for (const [name, viewport] of [...SIZES, ["390, a low window", { width: 390, height: 420, phone: true }]] as const)
  void it(`an outline of 40 headings at ${name} ends inside the window, scrolls by itself and opens where the person is`, { skip }, async (t) => {
    const { ann, hers } = await open(t, Array.from({ length: 40 }, (_, n) => [heading(`h-${String(n)}`, `Part ${String(n)}`), line(`l-${String(n)}`, "Words")]).flat());
    await ann.browser.size(viewport);
    await hers.scrollTo("l-34");
    await ann.putCaret("l-34");
    await hers.outline();
    const seen = () => ann.browser.evaluate<{ readonly panel: readonly number[]; readonly here: readonly number[]; readonly page: number }>(`(() => {
      const panel = document.querySelector("nav.outline"), ends = (one) => (({ top, bottom }) => [top, bottom])(one.getBoundingClientRect());
      return { panel: ends(panel), here: ends(panel.querySelector("[aria-current]")), page: document.querySelector('.b[data-id="l-34"]').getBoundingClientRect().top };
    })()`);
    await ann.browser.wait(`document.querySelector("nav.outline [aria-current]")?.textContent === "Part 34"`);
    const { panel: [top = 0, bottom = 0], here: [from = 0, to = 0], ...was } = await seen();
    assert.ok(top >= 0 && bottom <= viewport.height, `the panel from ${String(top)} to ${String(bottom)}`);
    assert.ok(from >= top && to <= bottom, `Part 34 from ${String(from)} to ${String(to)}`);
    // On past both of its ends, and what is behind stays.
    for (const [by, first] of [[-9000, true], [9000, false]] as const) {
      for (let times = 0; times < 3; times++) await ann.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: viewport.width - 100, y: (top + bottom) / 2, deltaX: 0, deltaY: by });
      await ann.browser.wait(`((panel) => ${first ? "panel.scrollTop === 0" : "panel.scrollTop > 0 && panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1"})(document.querySelector("nav.outline"))`);
    }
    await ann.browser.evaluate("new Promise((done) => setTimeout(done, 300))");
    const now = await seen();
    assert.equal(now.page, was.page, "the page behind did not scroll");
    assert.deepEqual(ann.errors(), []);
  });

void it("a heading chosen in the outline is open itself too, and one in an option of a tall choice comes into view", { skip }, async (t) => {
  const { ann, hers } = await open(t, [
    ...LONG, heading("food", "Food"), insert("meal", { type: "input", text: true, value: { holds: "choice", many: false, picked: [] } }, { "": "Meal" }),
    insert("fish", { type: "option", text: true, value: { sends: "fish" } }, { "": "Fish" }, "meal"),
    ...Array.from({ length: 90 }, (_, n) => line(`step-${String(n)}`, `Step ${String(n)}`, "fish")), heading("sauce", "Sauce", 2, "fish"), line("lemon", "Lemon", "fish"),
  ]);
  await hers.scrollTo("notes");
  for (const ref of ["notes", "budget", "travel"]) await hers.fold(ref);
  await hers.outline();
  await hers.jump("Budget");
  await hers.inView("hotel");
  await hers.says("travel", "");
  await hers.says("budget", "");
  await hers.says("notes", "1 line");
  await hers.fold("travel");
  await hers.outline();
  await hers.jump("Travel");
  await hers.inView("out");
  await hers.scrollTo("plan");
  await hers.outline();
  await hers.jump("Sauce");
  const words = `[...document.querySelectorAll('.b[data-id="meal"] div')].findLast((one) => one.textContent === "Sauce")`;
  await ann.browser.wait(`((at, bar) => at.top >= bar.bottom && at.bottom <= innerHeight - 60)(${words}.getBoundingClientRect(), document.querySelector(".exo-bar").getBoundingClientRect())`);
  const { isIn, edge, width, color } = await ann.browser.evaluate<{ readonly isIn: boolean; readonly edge: string; readonly width: number; readonly color: string }>(`((one) => { const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(one); return { isIn: document.activeElement === one, edge: outlineStyle, width: parseFloat(outlineWidth), color: outlineColor }; })(${words})`);
  assert.ok(isIn, "a key goes on from there");
  assert.ok(edge === "solid" && width >= 2 && !/, 0\)|transparent/.test(color), `a line around it shows which it is: ${edge} ${String(width)} ${color}`);
  assert.ok(await ann.browser.evaluate<boolean>(`document.querySelector('.b[data-id="meal"]').getBoundingClientRect().height > 2 * innerHeight`), "the choice is taller than two windows");
  assert.deepEqual(await ann.browser.evaluate(`[...document.querySelectorAll('.b[data-id="meal"] [aria-expanded]')].map((one) => one.ariaLabel)`), ["Move or change:"], "in the choice only its handle opens anything: no button there folds");
  assert.deepEqual(ann.errors(), []);
});

void it("a heading in a closed toggle inside another, chosen in the outline, is seen: both open for her alone, and nothing is saved", { skip }, async (t) => {
  const toggle = (ref: string, words: string, parent: string | null) => insert(ref, { type: "group", text: true, value: { as: "toggle", open: false } }, { "": words }, parent);
  const { ann, hers } = await open(t, [...LONG.slice(0, 41), heading("travel", "Travel"), toggle("more", "More", null), line("ferry", "Ferry", "more"), toggle("money", "Money", "more"), heading("budget", "Budget", 2, "money"), line("hotel", "Hotel", "money")]);
  const bob = await ann.another("Bob");
  const { revision } = await ann.exo.read();
  await hers.scrollTo("travel");
  await hers.fold("travel");
  await hers.scrollTo("plan");
  await hers.outline();
  await hers.jump("Budget");
  await hers.inView("budget");
  await hers.inView("hotel");
  assert.equal(await ann.browser.evaluate("document.activeElement.dataset.id"), "budget", "a key goes on from there");
  assert.equal(await bob.browser.evaluate(`document.querySelectorAll("details[open]").length + document.querySelectorAll("details").length`), 1, "Bob's one toggle in sight is closed");
  assert.equal((await ann.exo.read()).revision, revision);
  assert.deepEqual(ann.errors(), []);
});

/** Whether the last message of the open thread is seen whole, below the bar. */
const LAST_SEEN = `((at, bar) => at !== undefined && at.top >= bar.bottom && at.bottom <= innerHeight)([...document.querySelectorAll(".thread .msg")].at(-1)?.getBoundingClientRect(), document.querySelector(".exo-bar").getBoundingClientRect())`;

void it("new replies at the end of a folded section of 100 lines come into view, from its heading by hand and by key, and from the bar", { skip }, async (t) => {
  const { ann, hers } = await open(t, [heading("plan", "Itinerary"), ...Array.from({ length: 100 }, (_, n) => line(`day-${String(n)}`, `Day ${String(n)}`)), heading("notes", "Notes"), line("note", "Umbrella")]);
  const replies = await commenter(ann.page.server, ann.session, await personAt(ann.page.server, "Bob"));
  const more = async (n: number) => {
    await hers.fold("plan");
    await replies.add(`q-${String(n)}`, "day-99", `Question ${String(n)}`);
    await replies.reply(`r-${String(n)}`, `t-q-${String(n)}`, "And?");
    await hers.says("plan", "100 lines2 new");
  };
  const isRead = async (n: number) => {
    await ann.browser.wait(LAST_SEEN);
    await ann.browser.wait(`[...document.querySelectorAll(".thread .msg")].at(-1).textContent.includes("And?")`);
    await ann.browser.wait(`document.querySelector('.b[data-id="day-99"] button[aria-label="Comments on Day 99"]')?.textContent === ${JSON.stringify(String(n * 2))}`);
    await hers.says("plan", "");
    await ann.press("Escape");
    await hers.scrollTo("plan");
  };
  await hers.scrollTo("note");
  await ann.putCaret("note", 3);
  await hers.scrollTo("plan");
  await more(1);
  await hers.click(`document.querySelector('.b[data-id="plan"] .fresh')`);
  await isRead(1);
  await more(2);
  await ann.browser.evaluate(`document.querySelector('.b[data-id="plan"] .fresh').focus()`);
  await ann.press("Enter");
  await ann.browser.wait(LAST_SEEN);
  assert.equal(await ann.browser.evaluate(`document.activeElement.ariaLabel.startsWith("Comments on Day 99")`), true, "a key goes on from the count of that line");
  await isRead(2);
  await more(3);
  await hers.click(`[...document.querySelectorAll(".exo-bar .news button")].at(-1)`);
  await isRead(3);
  assert.deepEqual(ann.errors(), []);
});

void it("Exo's cursor is not shown while Exo is in a folded section, and Find Exo opens it and leads there", { skip }, async (t) => {
  const { ann, hers } = await open(t, LONG);
  const one = { browser: ann.browser, wait: (what: string) => ann.browser.wait(what) };
  await hers.scrollTo("travel");
  await hers.fold("travel");
  const { change } = await (await ann.page.server.client(exoOf(ann.session), context)).get(SurfaceActs, { session: ann.session }, context);
  const { revision } = await ann.exo.read();
  await change({ id: "write-hotel", round: 1, asked: { revision, edits: [{ ref: "hotel", old: "Hotel", new: "Hotel 300" }] } }, context);
  await cursorIs(one, null, true);
  await hers.says("travel", "3 lines");
  await hers.click(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === "Find Exo")`);
  await cursorIs(one, "hotel: Exo", false);
  await hers.says("travel", "");
  assert.ok(await isInView(ann.browser));
  assert.deepEqual(ann.errors(), []);
});

for (const [name, viewport] of SIZES)
  void it(`far down a long surface the bar stays, and no line is seen above it, at ${name}`, { skip }, async (t) => {
    const { ann } = await open(t, LONG);
    await ann.browser.size(viewport);
    await foldingOn(ann.browser).scrollTo("day-20");
    // From where the page's own part begins, below Pi Roam's header, to the foot of the bar.
    const seen = await ann.browser.evaluate<{ readonly points: number; readonly others: readonly string[] }>(`(() => {
      let scroller = document.querySelector(".exo-editor");
      while (!["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
      const { top } = scroller.getBoundingClientRect(), { left, right, bottom } = document.querySelector(".exo-bar").getBoundingClientRect();
      if (scroller.scrollTop < 200) throw new Error("not scrolled");
      const all = [];
      for (let y = Math.ceil(top) + 1; y < Math.max(bottom, top + 40) - 1; y += 2) for (let x = left + 2; x < right; x += 20) all.push(document.elementFromPoint(x, y));
      return { points: all.length, others: [...new Set(all.filter((one) => !one?.closest(".exo-bar")).map((one) => one?.className ?? "none"))] };
    })()`);
    assert.ok(seen.points > 100);
    assert.deepEqual(seen.others, [], "only the bar");
    assert.deepEqual(ann.errors(), []);
  });
