// The priority of a line and a list sorted by it, on a surface in Pi Roam, in real browsers.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import { startSession, turnsOf } from "../demo/estimate.ts";
import { changesIn } from "../demo/itinerary.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { NARROW } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { drawing, insert, type Insert, plain, rowOf, table } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { pageClock } from "./page-clock.ts";
import { PRIORITIES, priorityOn, SORT } from "./priority-hands.ts";
import { clientOf, exoOf } from "./support.ts";
import { undoingOn } from "./undoing-hands.ts";
import { hold } from "./writing-live.ts";

const openSurface = await oneServer();
const model = await scriptedModel(() => ({ say: "" }));
after(() => model.close());
const todo: BlockBody = { type: "input", text: true, value: { holds: "check", value: false } };
const line = (ref: string, words: string, body = plain) => insert(ref, body, { "": words });
const LINES = [line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")];
const TODOS = [line("a", "Alpha", todo), line("b", "Beta", todo), line("c", "Gamma", todo), line("d", "Delta", todo), line("after", "After the list")];
const tagged = (ref: string, priority: "high" | "medium" | "low") => ({ do: "priority", ref, priority }) as const;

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

void it("letters typed without a pause through a marker all stay, on an old line and on a new one", { skip }, async () => {
  const surface = await openSurface([line("start", ""), line("middle", ""), line("last", "Lock the door")]);
  try {
    /** All at once: no letter waits for what the page does with the one before it. */
    const typeFast = async (words: string) => { await Promise.all(Array.from(words, (text) => surface.browser.call("Input.insertText", { text }))); };
    await surface.putCaret("start");
    await typeFast("!high Pack bags");
    await surface.putCaret("middle");
    await typeFast("Pack !high bags");
    await surface.putCaret("last");
    for (const words of ["!high Pack bags", "Pack !high bags"]) {
      await surface.press("Enter");
      await typeFast(words);
    }
    await surface.saved((blocks) => {
      assert.deepEqual([...blocks.values()].map(({ words, priority }) => [words[""], priority]), [["Pack bags", "high"], ["Pack bags", "high"], ["Lock the door", null], ["Pack bags", "high"], ["Pack bags", "high"]]);
    });
    await surface.upToDate();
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
    await bob.browser.wait(`[...document.querySelectorAll(".refused .said")].some((one) => one.checkVisibility() && one.textContent.includes("Call home !high"))`);
  } finally {
    await surface.close();
  }
});

/** The words and the priority of each line that was made here. */
const madeAre = (surface: Awaited<ReturnType<typeof openSurface>>, ...made: readonly (readonly [string, string | null])[]) =>
  surface.saved((blocks) => { assert.deepEqual([...blocks.values()].slice(3).map(({ words, priority }) => [words[""], priority]), made); });

void it("a marker erased before the line's text is open tags nothing, and one at the cursor goes on being typed", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    await surface.putCaret("three");
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("!high ");
    for (let left = 6; left > 0; left--) await surface.press("Backspace");
    await surface.typeEach("!low");
    await release();
    await madeAre(surface, ["!low", null]);
    await surface.typeEach("er");
    await madeAre(surface, ["!lower", null]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a priority chosen in the menu before the line's text is open stays, whatever marker was typed there", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    await surface.putCaret("three");
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("Call !low ");
    const [made = ""] = (await surface.caret()).split(":");
    const hers = handleOn(surface.browser);
    await hers.press(made);
    await hers.choose("Priority…");
    await hers.choose("High");
    await release();
    await surface.upToDate();
    await surface.putCaret(made);
    await surface.typeEach("now");
    await madeAre(surface, ["Call !low now", "high"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Ctrl+Z takes a sort back as one and Shift+Ctrl+Z does it again; after a typed marker it gives the words and the tag back", { skip }, async () => {
  const surface = await openSurface(TODOS);
  try {
    assert.ok((await surface.exo.act(tagged("a", "low"), tagged("b", "high"), tagged("d", "medium"))).ok);
    const [hers, her, keys] = [handleOn(surface.browser), priorityOn(surface.browser), undoingOn(surface.browser)];
    await her.says("d", "Medium");
    await hers.press("c");
    await hers.choose(SORT);
    await hers.shows(["Beta", "Delta", "Gamma", "Alpha", "After the list"]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["b", "d", "c", "a", "after"]); });
    await keys.undo();
    await hers.shows(["Alpha", "Beta", "Gamma", "Delta", "After the list"]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["a", "b", "c", "d", "after"]); });
    await keys.redo();
    await hers.shows(["Beta", "Delta", "Gamma", "Alpha", "After the list"]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["b", "d", "c", "a", "after"]); });

    await surface.putCaret("a");
    await surface.typeEach(" !high ");
    await surface.says("a", "Alpha ");
    await her.says("a", "High");
    await keys.undo();
    await surface.says("a", "Alpha !high ");
    await her.says("a", "Low");
    await keys.undo();
    await surface.says("a", "Alpha");
    await surface.saved((blocks) => { assert.deepEqual([blocks.get("a")?.words[""], blocks.get("a")?.priority], ["Alpha", "low"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a marker that Ctrl+Z took back is no marker any more: the same letters that another writes there stay words", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const both = async (ref: string, words: string) => { for (const one of [surface, bob]) await one.says(ref, words); };
    await surface.putCaret("one");
    await surface.typeEach(" !high");
    await both("one", "Pack bags !high");
    await undoingOn(surface.browser).undo();
    await both("one", "Pack bags");
    await bob.putCaret("one");
    await bob.typeEach(" !high");
    await both("one", "Pack bags !high");
    await surface.putCaret("two");
    await surface.typeEach(".");
    await both("two", "Book the train.");
    await surface.saved((blocks) => {
      assert.equal(blocks.get("two")?.words[""], "Book the train.");
      assert.deepEqual([blocks.get("one")?.words[""], blocks.get("one")?.priority ?? null], ["Pack bags !high", null]);
    });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a marker split off into a new line before the line's text is open tags the new line", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    await surface.putCaret("three");
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("Call !high soon");
    const [made = ""] = (await surface.caret()).split(":");
    await surface.putCaret(made, 5);
    await surface.press("Enter");
    await release();
    await madeAre(surface, ["Call ", null], ["soon", "high"]);
    await surface.upToDate();
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a duplicate of a line that has the letters of a marker keeps them and its own priority", { skip }, async () => {
  const surface = await openSurface([line("try", "Try !low here"), ...LINES.slice(1)]);
  try {
    assert.ok((await surface.exo.act(tagged("try", "high"))).ok);
    await priorityOn(surface.browser).says("try", "High");
    const hers = handleOn(surface.browser);
    await hers.press("try");
    await hers.choose("Duplicate");
    await hers.shows(["Try !low here", "Try !low here", "Book the train", "Lock the door"]);
    let copy = "";
    await surface.saved((blocks) => {
      assert.equal(blocks.size, 4);
      copy = [...blocks.keys()][1] ?? "";
    });
    await surface.putCaret(copy);
    await surface.typeEach("!");
    // Saved once its text is open; the second letter is saved after all that the page did at the opening.
    await surface.saved((blocks) => { assert.match(blocks.get(copy)?.words[""] ?? "", /!$/); });
    await surface.typeEach("?");
    await surface.saved((blocks) => { assert.match(blocks.get(copy)?.words[""] ?? "", /\?$/); });
    await surface.saved((blocks) => { assert.deepEqual([blocks.get(copy)?.words[""], blocks.get(copy)?.priority], ["Try !low here!?", "high"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a marker that stands in the saved words stays when the line is only visited, and when another is typed beside it or erased again", { skip }, async () => {
  const surface = await openSurface([line("try", "Try !low here"), line("other", "Other")]);
  try {
    assert.ok((await surface.exo.act(tagged("try", "high"))).ok);
    await priorityOn(surface.browser).says("try", "High");
    /** Leaves the line, and waits until the server has a letter typed after all that this did. */
    const left = async (words: string, priority: string) => {
      await surface.putCaret("other");
      const { words: was } = (await surface.exo.read()).blocks.find(({ ref }) => ref === "other") ?? {};
      await surface.typeEach(".");
      await surface.saved((blocks) => { assert.equal(blocks.get("other")?.words[""], `${was?.[""] ?? ""}.`); });
      await surface.saved((blocks) => { assert.deepEqual([blocks.get("try")?.words[""], blocks.get("try")?.priority], [words, priority]); });
    };
    await surface.putCaret("try", 8);
    await left("Try !low here", "high");
    await surface.putCaret("try", 4);
    await surface.typeEach("!low");
    await surface.browser.evaluate(`(() => { const words = ${surface.part("try", ".txt")}.firstChild; getSelection().setBaseAndExtent(words, 4, words, 8); })()`);
    await surface.press("Backspace");
    await left("Try !low here", "high");
    await surface.putCaret("try", 8);
    await surface.typeEach(" ");
    await left("Try !low  here", "high");
    await surface.putCaret("try");
    await surface.typeEach(" !low");
    for (let back = 5; back > 0; back--) await surface.press("Backspace");
    await left("Try !low  here", "high");
    await surface.putCaret("try");
    await surface.typeEach(" !medium");
    await left("Try !low  here", "medium");
    await surface.says("try", "Try !low  here");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a marker typed in a row's cell or a step's detail stays text, and one in the row's name is a tag all the same", { skip }, async () => {
  const step = [drawing("day", "timeline", [{ id: "how", holds: "words" }], "The day"), rowOf("day", "step", "Try !low here", {}, { "cell:how": "" })];
  const surface = await openSurface([...table("a"), rowOf("a", "try", "Try !low here", {}, { "cell:who": "" }), ...step, line("other", "Other")]);
  try {
    assert.ok((await surface.exo.act(tagged("try", "high"), tagged("step", "high"))).ok);
    const { browser, part } = surface;
    const her = priorityOn(browser);
    const into = async (ref: string, field: string) => {
      const cell = part(ref, `[data-slot="cell:${field}"]`);
      await browser.wait(`${cell}?.contentEditable === "plaintext-only"`);
      // The place for a step's detail shows once the person is in the step.
      await browser.evaluate(`${part(ref, ".txt")}.focus(); ${cell}.focus(); getSelection().selectAllChildren(${cell}); getSelection().collapseToEnd()`);
    };
    for (const [ref, field] of [["try", "who"], ["step", "how"]] as const) {
      await her.says(ref, "High");
      await into(ref, field);
      await surface.typeEach("Try !low");
      await surface.putCaret("other");
      await surface.typeEach(".");
      await surface.saved((blocks) => {
        assert.match(blocks.get("other")?.words[""] ?? "", ref === "try" ? /r\.$/ : /r\.\.$/);
        assert.deepEqual([blocks.get(ref)?.words, blocks.get(ref)?.priority], [{ "": "Try !low here", [`cell:${field}`]: "Try !low" }, "high"]);
      });
    }
    await surface.putCaret("a-1");
    await surface.typeEach(" !medium");
    await surface.putCaret("other");
    await her.says("a-1", "Medium");
    await surface.says("a-1", "Flights");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** A surface with `blocks` whose Exo is there with the scripted model. `asked`: the blocks each request to it tells as changed, once the page's clock is past the pause after a change (2.5 s). */
async function withExo(blocks: readonly Insert[], edits: Parameters<Awaited<ReturnType<typeof clientOf>>["act"]>, does: (one: {
  readonly hers: ReturnType<typeof handleOn>;
  readonly her: ReturnType<typeof priorityOn>;
  readonly exo: Awaited<ReturnType<typeof clientOf>>;
  readonly pass: (ms: number) => Promise<unknown>;
  readonly asked: () => Promise<readonly (readonly string[])[]>;
}) => Promise<void>): Promise<void> {
  const { page, browser, errors, close } = await openSurface([]);
  try {
    const session = await startSession(page.server, page.as, model);
    const exo = await clientOf(page.server, exoOf(session), session);
    assert.ok((await exo.act(...blocks)).ok);
    assert.ok((await exo.act(...edits)).ok);
    const { pi } = await thingsStore(page.server.host, context);
    await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView }));
    const { pass } = await pageClock(browser);
    const before = model.requests.length;
    const turns = () => turnsOf({ ...model, requests: model.requests.slice(before) });
    await does({
      hers: handleOn(browser), her: priorityOn(browser), exo, pass,
      asked: async () => {
        await pass(3500);
        for (const end = Date.now() + 8000; turns().length === 0 && Date.now() < end;) await new Promise((done) => setTimeout(done, 20));
        return turns().map((words) => changesIn(words).map(({ ref }) => ref));
      },
    });
    assert.deepEqual(errors(), []);
  } finally {
    await close();
  }
}

void it("a sort of two lines asks no look of Exo's, and a single Move down asks one", { skip }, () =>
  withExo([line("one", "Pack bags"), line("two", "Book the train"), line("list", "Lock the door", todo)], [tagged("one", "low"), tagged("two", "high")], async ({ hers, her, pass, asked }) => {
    await her.says("two", "High");
    await hers.press("one");
    await hers.choose(SORT);
    await hers.shows(["Book the train", "Pack bags", "Lock the door"]);
    await pass(3500);
    await hers.press("two");
    await hers.choose("Move down");
    await hers.shows(["Pack bags", "Book the train", "Lock the door"]);
    assert.deepEqual(await asked(), [["two"]]);
  }));

void it("Exo is asked to look at a line that a person tagged and at one whose tag they took away", { skip }, () =>
  withExo(LINES, [tagged("one", "low")], async ({ hers, her, asked }) => {
    await her.says("one", "Low");
    await her.press("one");
    await hers.choose("No priority");
    await her.says("one", "");
    await hers.press("three");
    await hers.choose("Priority…");
    await hers.choose("High");
    await her.says("three", "High");
    assert.deepEqual(await asked(), [["one", "three"]]);
  }));

void it("a duplicate keeps its priority and not its Keep, and Exo is asked to look at it", { skip }, () =>
  withExo(LINES, [tagged("two", "high"), { do: "keep", ref: "two", keep: "words" }], async ({ hers, her, exo, asked }) => {
    await her.says("two", "High");
    await hers.press("two");
    await hers.choose("Duplicate");
    await hers.shows(["Pack bags", "Book the train", "Book the train", "Lock the door"]);
    const told = await asked();
    const [, , made] = (await exo.read()).blocks;
    assert.deepEqual([made?.words[""], made?.priority, made?.keep], ["Book the train", "high", null]);
    await her.says(made?.ref ?? "", "High");
    assert.deepEqual(told, [[made?.ref]]);
  }));
