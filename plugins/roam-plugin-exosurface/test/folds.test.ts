// A section folded at its heading by one person of two on one surface in Pi Roam, and every key and hand at the edge of what is
// hidden: nothing that cannot be seen is changed.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { foldingOn, heading, line } from "./folding-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { storedTurns } from "./stored.ts";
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
const ALL = ["Travel", "Out at seven", "Back at noon", "Itinerary", "Museum at ten", "Sunday", "Market", "Budget", "Hotel"];
const FOLDED = ["Travel", "Itinerary", "Museum at ten", "Sunday", "Market", "Budget", "Hotel"];

void it("acceptance-fold-section and -fold-local: Itinerary folds up to Budget for one person alone, and the other's edit is there when it opens", { skip }, async (t) => {
  const { ann, bob, hers, his } = await two(t);
  await ann.putCaret("hotel", 2);
  const { revision } = await ann.exo.read();
  await hers.fold("plan");
  await hers.shows(["Travel", "Out at seven", "Back at noon", "Itinerary", "Budget", "Hotel"]);
  await hers.says("plan", "3 lines");
  assert.equal(await ann.caret(), "hotel: Ho|tel", "she types on where she was");
  await his.shows(ALL);
  assert.equal((await ann.exo.read()).revision, revision, "nothing is saved");
  const { nodes } = (await ann.browser.call("Accessibility.getFullAXTree")) as { readonly nodes: readonly { readonly name?: { readonly value: string }; readonly role?: { readonly value: string }; readonly properties?: readonly { readonly name: string; readonly value: { readonly value: unknown } }[] }[] };
  const arrows = nodes.filter(({ name, role }) => role?.value === "button" && (name?.value ?? "").includes(" under ")).map(({ name, properties }) => [name?.value, properties?.find((one) => one.name === "expanded")?.value.value]);
  assert.deepEqual(arrows, [["2 lines under Travel", true], ["3 lines under Itinerary", false], ["1 line under Budget", true]]);

  await bob.putCaret("museum");
  await bob.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("museum")?.words[""], "Museum at ten!"); });
  await hers.says("plan", "3 lines");
  await hers.fold("plan");
  const now = ALL.map((words) => (words === "Museum at ten" ? "Museum at ten!" : words));
  await hers.shows(now);
  await his.shows(now);
  assert.deepEqual(storedTurns(ann.page.server.dataDir, ann.session).filter((words) => !words.includes("Museum at ten!")), [], "no turn for a fold");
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
