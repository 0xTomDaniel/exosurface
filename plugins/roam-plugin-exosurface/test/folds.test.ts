// A section folded at its heading by one person of two on one surface in Pi Roam, and every key and hand at the edge of what is
// hidden: nothing that cannot be seen is changed.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type Browser, within } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { SurfaceReport } from "../contract.ts";
import { insert } from "./every-kind.ts";
import { foldingOn, heading, line } from "./folding-hands.ts";
import { KEEP, keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";

const TRIP = [heading("travel", "Travel"), line("out", "Out at seven"), line("back", "Back at noon"), heading("plan", "Itinerary"), line("museum", "Museum at ten"), heading("sunday", "Sunday", 2), line("market", "Market"), heading("budget", "Budget"), line("hotel", "Hotel")];

const openSurface = await oneServer();
/** Ann and Bob on the trip. */
async function two(t: TestContext) {
  const ann = await openSurface(TRIP);
  t.after(() => ann.close());
  const bob = await ann.another("Bob");
  return { ann, bob, hers: { ...foldingOn(ann.browser), ...handleOn(ann.browser) }, his: { ...foldingOn(bob.browser), ...handleOn(bob.browser) } };
}
/** What the browser answers, whole: a field it does not name is an error. What is not read here is `unknown`. */
const Found = z.strictObject({ result: z.strictObject({ type: z.literal("object"), subtype: z.literal("node"), className: z.string(), description: z.string(), objectId: z.string() }) });
const Said = z.strictObject({ type: z.string(), value: z.unknown().optional(), relatedNodes: z.unknown().optional(), sources: z.unknown().optional() });
const Buttons = z.strictObject({ nodes: z.array(z.strictObject({
  nodeId: z.string(), ignored: z.boolean(), ignoredReasons: z.unknown().optional(), role: Said.optional(), chromeRole: Said.optional(),
  name: Said.extend({ value: z.string() }).optional(), description: Said.optional(), value: Said.optional(),
  properties: z.array(z.strictObject({ name: z.string(), value: Said })).optional(),
  parentId: z.string().optional(), childIds: z.array(z.string()).optional(), backendDOMNodeId: z.number().int().optional(), frameId: z.string().optional(),
})) });
/** The buttons of the surface as a screen reader has them, each with whether it is expanded. */
async function buttonsIn(browser: Browser) {
  const { result: { objectId } } = Found.parse(await browser.call("Runtime.evaluate", { expression: `document.querySelector(".exo-editor")` }));
  const { nodes } = Buttons.parse(await browser.call("Accessibility.queryAXTree", { objectId, role: "button" }));
  return nodes.map(({ name, properties }) => [name?.value ?? "", properties?.find((one) => one.name === "expanded")?.value.value] as const);
}
const ALL = ["Travel", "Out at seven", "Back at noon", "Itinerary", "Museum at ten", "Sunday", "Market", "Budget", "Hotel"];
const FOLDED = ["Travel", "Itinerary", "Museum at ten", "Sunday", "Market", "Budget", "Hotel"];

void it("acceptance-fold-section and -fold-local: Itinerary folds up to Budget for one person alone, and the other's edit is there when it opens", { skip }, async (t) => {
  const { ann, bob, hers, his } = await two(t);
  await ann.putCaret("hotel", 2);
  const { revision } = await ann.exo.read();
  const report = await (await ann.page.server.client(ann.page.as, context)).get(SurfaceReport, { session: ann.session }, context);
  const { causes } = await until(report.exo, () => true, within("the report", context));
  await hers.fold("plan");
  await hers.shows(["Travel", "Out at seven", "Back at noon", "Itinerary", "Budget", "Hotel"]);
  await hers.says("plan", "3 lines");
  assert.equal(await ann.caret(), "hotel: Ho|tel", "she types on where she was");
  await his.shows(ALL);
  assert.equal((await ann.exo.read()).revision, revision, "nothing is saved");
  const arrows = (await buttonsIn(ann.browser)).filter(([name]) => name.includes(" under "));
  assert.deepEqual(arrows, [["2 lines under Travel", true], ["3 lines under Itinerary", false], ["1 line under Budget", true]]);

  await bob.putCaret("museum");
  await bob.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("museum")?.words[""], "Museum at ten!"); });
  await hers.says("plan", "3 lines");
  await hers.fold("plan");
  const now = ALL.map((words) => (words === "Museum at ten" ? "Museum at ten!" : words));
  await hers.shows(now);
  await his.shows(now);
  assert.deepEqual((await until(report.exo, () => true, within("the report", context))).causes, causes, "Exo was told of nothing");
  report.release();
  assert.deepEqual(ann.errors(), []);
});

void it("the arrows pass a folded section, and Enter, Backspace and a line that would go into it open it first", { skip }, async (t) => {
  const { ann, hers } = await two(t);
  await hers.fold("travel");
  await hers.shows(FOLDED);
  await ann.putCaret("travel");
  await ann.press("ArrowDown");
  assert.equal(await ann.caret(), "plan: Itiner|ary");
  await ann.press("ArrowUp");
  assert.equal(await ann.caret(), "travel: Travel|");
  // The new line stands right under the heading, before what was hidden.
  await ann.press("Enter");
  await ann.type("By train");
  await hers.shows(["Travel", "By train", ...ALL.slice(1)]);
  assert.match(await ann.caret(), /: By train\|$/);

  await hers.fold("travel");
  await hers.says("travel", "3 lines");
  await ann.putCaret("plan", 0);
  await ann.press("Backspace");
  // A plain line is in the section above it: it would have gone out of her sight.
  await hers.shows(["Travel", "By train", ...ALL.slice(1)]);
  assert.equal(await ann.caret(), "plan: |Itinerary");
  assert.deepEqual((await ann.lines()).find(({ ref }) => ref === "plan")?.type, "text");
  await ann.saved((now) => { assert.equal(now.size, 10); });
  assert.deepEqual(ann.errors(), []);
});

void it("a folded heading is dragged with all that it hides, and a line let go in a folded section opens it", { skip }, async (t) => {
  const { ann, hers, his } = await two(t);
  await hers.fold("travel");
  await hers.fold("plan");
  await hers.shows(["Travel", "Itinerary", "Budget", "Hotel"]);
  await hers.drag("travel", { below: "hotel" });
  await hers.shows(["Itinerary", "Budget", "Hotel", "Travel"]);
  await his.shows([...ALL.slice(3), ...ALL.slice(0, 3)]);
  await hers.says("travel", "2 lines");

  await hers.lift("hotel", { below: "plan" });
  const [mark, above] = await ann.browser.evaluate<readonly [number, number]>(`[document.querySelector(".dropmark").getBoundingClientRect().top, document.querySelector('.b[data-id="plan"]').getBoundingClientRect().bottom]`);
  assert.ok(mark >= above - 2, `the mark at ${String(mark)} is below the folded heading, which ends at ${String(above)}`);
  await hers.letGo();
  await hers.shows(["Itinerary", "Museum at ten", "Sunday", "Market", "Hotel", "Budget", "Travel"]);
  assert.deepEqual(ann.errors(), []);
});

void it("what others do opens no fold, but hides no line someone is in and leaves none hidden without its heading", { skip }, async (t) => {
  const { ann, bob, hers, his } = await two(t);
  await hers.fold("travel");
  await hers.fold("plan");
  await hers.shows(["Travel", "Itinerary", "Budget", "Hotel"]);
  // Of a heading that is none any more the lines are seen, though they are in the section above now; that one was folded too.
  await his.press("plan");
  await his.choose("Turn into…");
  await his.choose("Text");
  await hers.says("travel", "6 lines");
  await hers.shows(["Travel", "Budget", "Hotel"]);
  await hers.fold("travel");
  await hers.shows(ALL);
  await his.press("plan");
  await his.choose("Delete");
  await hers.shows(ALL.filter((words) => words !== "Itinerary"));
  await hers.fold("travel");
  await hers.shows(["Travel", "Budget", "Hotel"]);
  await ann.putCaret("hotel", 3);
  await his.drag("hotel", { below: "out" });
  await hers.shows(["Travel", "Out at seven", "Hotel", "Back at noon", "Museum at ten", "Sunday", "Market", "Budget"]);
  assert.equal(await ann.caret(), "hotel: Hot|el");
  assert.deepEqual(bob.browser.errors, []);
  assert.deepEqual(ann.errors(), []);
});

void it("her own undo opens the fold around what comes back", { skip }, async (t) => {
  const { ann, hers } = await two(t);
  await hers.press("back");
  await hers.choose("Delete");
  await hers.shows(ALL.filter((words) => words !== "Back at noon"));
  await hers.fold("travel");
  await hers.says("travel", "1 line");
  await undoingOn(ann.browser).undo();
  await hers.shows(ALL);
  // Typing goes back too, and where it was is seen.
  await ann.putCaret("out");
  await ann.typeEach("!!");
  await hers.fold("travel");
  await hers.shows(FOLDED);
  await undoingOn(ann.browser).undo();
  await hers.shows(ALL);
  assert.deepEqual(ann.errors(), []);
});

void it("Clear all but kept opens the folded sections it takes lines from, and so does putting them back", { skip }, async (t) => {
  const { ann, hers } = await two(t);
  for (const ref of ["travel", "back"]) {
    await hers.press(ref);
    await hers.choose(KEEP);
    await ann.browser.wait(`document.querySelector('.b[data-id="${ref}"] .pin')?.checkVisibility()`);
  }
  await hers.fold("travel");
  await hers.shows(FOLDED);
  await keepingOn(ann.browser).bar("Clear all but kept");
  await hers.shows(["Travel", "Back at noon"]);
  await hers.fold("travel");
  await hers.shows(["Travel"]);
  await keepingOn(ann.browser).bar("Put the others back");
  await hers.shows(ALL);
  assert.deepEqual(ann.errors(), []);
});

void it("undo and redo of a line in a section that was folded since open it", { skip }, async (t) => {
  const { ann, hers } = await two(t);
  await ann.putCaret("back");
  await ann.press("Enter");
  const withLine = [...ALL.slice(0, 3), "", ...ALL.slice(3)];
  await hers.shows(withLine);
  await ann.saved((now) => { assert.equal(now.size, 10); });
  for (const [does, then] of [["undo", ALL], ["redo", withLine]] as const) {
    await hers.fold("travel");
    await hers.shows(FOLDED);
    await undoingOn(ann.browser)[does]();
    await hers.shows(then);
  }
  assert.deepEqual(ann.errors(), []);
});

void it("a section without a line of text folds too, and one whose last text goes stays folded", { skip }, async (t) => {
  const rule = (ref: string) => insert(ref, { type: "group", text: false, value: { as: "divider" } }, {});
  const ann = await openSurface([heading("trip", "Trip"), line("out", "Out at seven"), rule("rule-1"), heading("plain", "Plain"), rule("rule-2"), heading("last", "Last")]);
  t.after(() => ann.close());
  const hers = foldingOn(ann.browser);
  const isSeen = async (ref: string, is: boolean) => { await ann.browser.wait(`document.querySelector('.b[data-id="${ref}"]')?.checkVisibility() === ${String(is)}`); };
  const arrows = async () => (await buttonsIn(ann.browser)).filter(([name]) => name.includes(" under "));
  await hers.fold("plain");
  await isSeen("rule-2", false);
  await hers.says("plain", "");
  await hers.fold("trip");
  await hers.says("trip", "1 line");
  assert.deepEqual(await arrows(), [["1 line under Trip", false], ["What is under Plain", false]]);
  assert.ok((await ann.exo.act({ do: "remove", ref: "out" })).ok);
  await hers.says("trip", "");
  await isSeen("rule-1", false);
  assert.deepEqual(await arrows(), [["What is under Trip", false], ["What is under Plain", false]]);
  for (const [ref, rules] of [["trip", "rule-1"], ["plain", "rule-2"]] as const) {
    await hers.fold(ref);
    await isSeen(rules, true);
  }
  assert.deepEqual(ann.errors(), []);
});

void it("acceptance-fold-again: both of two folded sections are open when she opens the surface again", { skip }, async (t) => {
  const ann = await openSurface([heading("one", "Friday"), line("a", "Train"), heading("two", "Saturday"), line("b", "Boat")]);
  t.after(() => ann.close());
  const hers = foldingOn(ann.browser);
  for (const ref of ["one", "two"]) {
    await hers.fold(ref);
    await hers.says(ref, "1 line");
  }
  const { browser } = await ann.openedAnew();
  for (const ref of ["one", "two"]) await foldingOn(browser).says(ref, "");
  for (const ref of ["a", "b"]) assert.equal(await browser.evaluate(`document.querySelector('.b[data-id="${ref}"]').checkVisibility()`), true, ref);
  assert.deepEqual(ann.errors(), []);
});
