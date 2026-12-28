// The priority of a line and a list sorted by it, on a surface in Pi Roam, in real browsers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { changesIn } from "../demo/itinerary.ts";
import { NARROW } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { pageClock } from "./page-clock.ts";
import { PRIORITIES, priorityOn, SORT } from "./priority-hands.ts";
import { storedTurns } from "./stored.ts";
import { hold, offeredBy, until } from "./writing-live.ts";

const openSurface = await oneServer();
const todo: BlockBody = { type: "input", text: true, value: { holds: "check", value: false } };
const line = (ref: string, words: string, body = plain) => insert(ref, body, { "": words });
const LINES = [line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")];
const TODOS = [line("a", "Alpha", todo), line("b", "Beta", todo), line("c", "Gamma", todo), line("d", "Delta", todo), line("after", "After the list")];
const tagged = (ref: string, priority: "high" | "medium" | "low") => ({ do: "priority", ref, priority }) as const;
type Surface = Awaited<ReturnType<typeof openSurface>>;
const asked = ({ page, session }: Surface) => storedTurns(page.server.dataDir, session).map((words) => changesIn(words).map(({ ref }) => ref));

void it("shared-page#acceptance-priority: a list is sorted High, Medium, untagged, Low in one act; a tag changed later moves nothing, for both", { skip }, async () => {
  const surface = await openSurface(TODOS);
  try {
    assert.ok((await surface.exo.act(tagged("a", "low"), tagged("b", "high"), tagged("d", "medium"))).ok);
    const bob = await surface.another("Bob");
    const people = [surface, bob];
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    const both = async (...words: readonly string[]) => { for (const one of [hers, his]) await one.shows([...words, "After the list"]); };
    for (const { browser } of people) for (const [ref, said] of [["a", "Low"], ["b", "High"], ["c", ""], ["d", "Medium"]] as const) await priorityOn(browser).says(ref, said);
    await bob.putCaret("c", 2);
    const { revision } = await surface.exo.read();
    await hers.press("c");
    await hers.choose(SORT);
    await both("Beta", "Delta", "Gamma", "Alpha");
    assert.equal(await bob.caret(), "c: Ga|mma", "whoever types keeps the cursor");
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["b", "d", "c", "a", "after"]); });
    assert.equal((await surface.exo.read()).revision, revision + 1, "the sort is one act");

    await priorityOn(surface.browser).press("a");
    await hers.choose("High");
    for (const { browser } of people) await priorityOn(browser).says("a", "High");
    await surface.saved((blocks) => { assert.equal(blocks.get("a")?.priority, "high"); });
    await both("Beta", "Delta", "Gamma", "Alpha");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("the tag is set by the menu and changed or taken away by its own press, with mouse, finger and keys; a sort is offered for a run with a tag alone", { skip }, async () => {
  const surface = await openSurface([...TODOS, line("last", "Last")]);
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    const [her, him] = [priorityOn(surface.browser), priorityOn(bob.browser)];
    const both = async (ref: string, said: string) => { for (const one of [her, him]) await one.says(ref, said); };
    await hers.press("a");
    assert.ok(!(await hers.items()).includes(SORT));
    await hers.choose("Priority…");
    assert.deepEqual(await hers.items(), PRIORITIES);
    await hers.choose("Low");
    await both("a", "Low");
    await hers.press("b");
    assert.ok((await hers.items()).includes(SORT), "its run has a tag");
    await surface.press("Escape");
    await hers.press("after");
    assert.ok(!(await hers.items()).includes(SORT), "another kind is another run");
    await surface.press("Escape");

    await his.tap("b", "Priority…", "Medium");
    await both("b", "Medium");
    await him.tap("b");
    assert.deepEqual(await his.items(), PRIORITIES);
    await bob.press("Escape");
    await him.tap("b");
    await his.byKeys(bob.press, "No priority");
    await both("b", "");

    await hers.key("c", "Enter");
    await hers.byKeys(surface.press, "Priority…", "High");
    await both("c", "High");
    await her.key("c");
    await hers.byKeys(surface.press, "No priority");
    await both("c", "");
    await surface.saved((blocks) => { assert.deepEqual(["a", "b", "c"].map((ref) => blocks.get(ref)?.priority), ["low", null, null]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("!high, !medium and !low typed in a line tag it and leave its words, once a space follows or the line is left; the cursor stays, and so do another's words", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const both = async (ref: string, words: string, said: string) => {
      for (const one of [surface, bob]) {
        await one.says(ref, words);
        await priorityOn(one.browser).says(ref, said);
      }
    };
    await surface.putCaret("one");
    await surface.typeEach(" !high ");
    await both("one", "Pack bags ", "High");
    await surface.typeEach("now");
    assert.equal(await surface.caret(), "one: Pack bags now|");
    await surface.typeEach(" hello! low");
    await both("one", "Pack bags now hello! low", "High");

    await surface.putCaret("two", 0);
    await surface.typeEach("!Medium ");
    await both("two", "Book the train", "Medium");
    assert.equal(await surface.caret(), "two: |Book the train");

    await surface.putCaret("three");
    await surface.typeEach(" !low");
    await bob.putCaret("three", 0);
    await bob.typeEach("Now ");
    await surface.press("Enter");
    await both("three", "Now Lock the door", "Low");
    // A line whose text is not open yet.
    await surface.typeEach("Call home !high soon");
    await handleOn(bob.browser).shows(["Pack bags now hello! low", "Book the train", "Now Lock the door", "Call home soon"]);
    await surface.saved((blocks) => {
      assert.deepEqual([...blocks.values()].map(({ words, priority }) => [words[""], priority]), [["Pack bags now hello! low", "high"], ["Book the train", "medium"], ["Now Lock the door", "low"], ["Call home soon", "high"]]);
    });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a heading is sorted with its section, and lines of a kind that the slash list has not are sorted too", { skip }, async () => {
  const heading = (level: 1 | 2 | 3): BlockBody => ({ type: "text", text: true, value: { as: "heading", level } });
  const surface = await openSurface([
    line("a", "Monday", heading(2)), line("b", "Tuesday", heading(2)), line("p", "Pack on Tuesday"),
    line("next", "Next week", heading(1)), line("c", "Wednesday", heading(2)), line("d", "Thursday", heading(2)), line("e", "Friday", heading(2)), line("q", "Leave on Friday"),
    line("small", "Small", heading(1)), line("x", "Shoes", heading(3)), line("y", "Socks", heading(3)),
  ]);
  try {
    assert.ok((await surface.exo.act(tagged("a", "low"), tagged("b", "high"), tagged("c", "medium"), tagged("d", "low"), tagged("e", "high"), tagged("x", "low"), tagged("y", "high"))).ok);
    const hers = handleOn(surface.browser);
    await priorityOn(surface.browser).says("y", "High");
    for (const ref of ["a", "c", "x"]) {
      await hers.press(ref);
      await hers.choose(SORT);
    }
    await hers.shows(["Tuesday", "Pack on Tuesday", "Monday", "Next week", "Friday", "Leave on Friday", "Wednesday", "Thursday", "Small", "Socks", "Shoes"]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["b", "p", "a", "next", "e", "q", "c", "d", "small", "y", "x"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a marker typed in a new line that is then refused is given back with the words", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    await bob.putCaret("three");
    const { release } = await hold(bob);
    await bob.press("Enter");
    await bob.typeEach("Call home !high ");
    await surface.role(bob, "viewer");
    await release();
    await until("his words are kept with the marker", async () => (await offeredBy(bob)).includes("Call home !high "), async () => JSON.stringify(await offeredBy(bob)));
  } finally {
    await surface.close();
  }
});

/** Moves the page's clock past the pause after a change (2.5 s), and waits for the look it asks for. */
async function untilAsked(surface: Surface, pass: (ms: number) => Promise<unknown>): Promise<void> {
  await pass(3500);
  for (const end = Date.now() + 5000; asked(surface).length === 0 && Date.now() < end;) await new Promise((done) => setTimeout(done, 20));
}

void it("a sort of two lines asks no look of Exo's, and a single Move down asks one", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags"), line("two", "Book the train"), line("list", "Lock the door", todo)]);
  try {
    assert.ok((await surface.exo.act(tagged("one", "low"), tagged("two", "high"))).ok);
    const { pass } = await pageClock(surface.browser);
    const hers = handleOn(surface.browser);
    await priorityOn(surface.browser).says("two", "High");
    await hers.press("one");
    await hers.choose(SORT);
    await hers.shows(["Book the train", "Pack bags", "Lock the door"]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["two", "one", "list"]); });
    await pass(3500);
    await hers.press("two");
    await hers.choose("Move down");
    await hers.shows(["Pack bags", "Book the train", "Lock the door"]);
    await untilAsked(surface, pass);
    assert.deepEqual(asked(surface), [["two"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Exo is asked to look at a line that a person tagged and at one whose tag they took away", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    assert.ok((await surface.exo.act(tagged("one", "low"))).ok);
    const { pass } = await pageClock(surface.browser);
    const [hers, her] = [handleOn(surface.browser), priorityOn(surface.browser)];
    await her.says("one", "Low");
    await her.press("one");
    await hers.choose("No priority");
    await her.says("one", "");
    await hers.press("three");
    await hers.choose("Priority…");
    await hers.choose("High");
    await her.says("three", "High");
    await untilAsked(surface, pass);
    assert.deepEqual(asked(surface), [["one", "three"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a duplicate keeps its priority and not its Keep, and Exo is asked to look at it", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    assert.ok((await surface.exo.act(tagged("two", "high"), { do: "keep", ref: "two", keep: "words" })).ok);
    const { pass } = await pageClock(surface.browser);
    const [hers, her] = [handleOn(surface.browser), priorityOn(surface.browser)];
    await her.says("two", "High");
    await hers.press("two");
    await hers.choose("Duplicate");
    await hers.shows(["Pack bags", "Book the train", "Book the train", "Lock the door"]);
    let copy = "";
    await surface.saved((blocks) => {
      const [, , made] = [...blocks.values()];
      assert.deepEqual([blocks.size, made?.priority, made?.keep], [4, "high", null]);
      copy = made?.ref ?? "";
    });
    await her.says(copy, "High");
    await keepingOn(surface.browser).says(copy, "");
    await untilAsked(surface, pass);
    assert.deepEqual(asked(surface), [[copy]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
