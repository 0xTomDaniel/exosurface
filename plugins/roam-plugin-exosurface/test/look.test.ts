// roam-page-turns#acceptance-finished-change: what a look and a press with finished changes start, through the surface's own
// calls for two people on Pi Roam's offline test server. Read from the requests the scripted model received.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PluginError, type SessionId } from "@earendil-works/pi-roam/v1";
import { type PagePerson, testServer, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { dataIn, PRESS, startSession, turnsOf } from "../demo/estimate.ts";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

interface Change {
  readonly ref?: string;
  readonly how: string;
  readonly [part: string]: unknown;
}
const CHANGES = /<surface-changes>(.*?)<\/surface-changes>/s;
const changesIn = (words = "") => (JSON.parse(CHANGES.exec(words)?.[1] ?? "null") as { changes: readonly Change[] } | null)?.changes;

const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 1 } };
const timeline: BlockBody = { type: "items", text: true, value: { show: "timeline", fields: [{ id: "when", holds: "time" }] } };
const at = (time: string): BlockBody => ({ type: "item", text: true, value: { fields: { when: { time } } } });
/** An itinerary: its last block has no final form yet, so no version of it is made. */
const ITINERARY = [
  insert("days", heading, { "": "Itinerary" }),
  insert("steps", timeline, { "": "", names: "", "field:when": "" }),
  insert("museum", at("10:00"), { "": "Museum" }, "steps"),
  insert("tram", at("12:00"), { "": "Tram to Belem" }, "steps"),
  insert("a", plain, { "": "Pack bags" }),
  insert("b", plain, { "": "Book hotel" }),
  insert("go", { type: "button", text: true, value: { action: "check", sends: [], look: "primary" } }, { "": "Check it" }),
];

let model: ScriptedModel;
/** What Exo ends its next turn with; then without words again. */
let says = "";
let server: TestServer;
let ann: PagePerson;
let bob: PagePerson;
before(async () => {
  model = await scriptedModel(() => {
    const say = says;
    says = "";
    return { say };
  });
  server = await testServer({ plugins: [PLUGIN_FOLDER] }, context);
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

/** A new session with the itinerary Exo drew, on both people's pages. */
async function trip(drawn = ITINERARY) {
  const session: SessionId = await startSession(server, ann, model);
  const exo = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  const blocks = drawn.map(({ block: { ref, type, value }, words, parent }) => ({ ref, type, value, words, parent }));
  await exo.insert({ id: "draws", round: 1, asked: { revision: 0, blocks } as never }, context);
  const first = model.requests.length;
  const pageOf = async (who: PagePerson, page = `${who.name}'s page`) => {
    const surface = await clientOf(server, who, session, context, page);
    const acts = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
    const revision = async () => (await surface.read()).revision;
    return {
      surface,
      pause: (paused: boolean) => acts.pause({ page, paused }, context),
      look: async (cause: string, ...finished: string[]) => acts.look({ cause, page, at: await revision(), finished }, context),
      press: async (cause: string, ...finished: string[]) =>
        acts.press({ cause, ref: "go", page, ...(finished.length > 0 && { at: await revision(), finished }) }, context),
      comment: async (cause: string, text: string, ...finished: string[]) =>
        acts.comment({ cause, page, message: `m-${cause}`, text, on: { block: "museum", thread: `t-${cause}` }, at: await revision(), finished }, context),
      request: async (cause: string, text: string, ...finished: string[]) =>
        acts.request({ cause, page, text, ref: null, at: await revision(), finished }, context),
    };
  };
  const [anns, bobs] = [await pageOf(ann), await pageOf(bob)];
  /** The turns this session's Exo got, once there are `count`: a press last shows that nothing more came before it. */
  const turns = async (count: number) => {
    const mine = () => turnsOf({ ...model, requests: model.requests.slice(first) });
    for (const end = Date.now() + 30_000; mine().length < count;) {
      assert.ok(Date.now() < end, `${String(count)} turns within 30 s, not ${String(mine().length)}`);
      await sleep(20);
    }
    assert.equal(mine().length, count);
    return mine();
  };
  /** How many finishes and how many versions are saved. */
  const kept = () => {
    const keys = [...storedRows(server.dataDir, session).keys()];
    return [keys.filter((key) => /^operations .*finished before/.test(key)).length, keys.filter((key) => key.startsWith("versions ")).length];
  };
  return { session, exo, anns, bobs, pageOf, turns, kept };
}
type Page = Awaited<ReturnType<typeof trip>>["anns"];
const took = async (act: Promise<{ readonly ok: boolean }>) => { assert.deepEqual(await act, { ok: true }); };
const time = (page: Page, ref: string, to: string) =>
  page.surface.act({ do: "value", ref, field: "cell:when", value: { time: to } }).then((told) => {
    assert.ok(told.ok, JSON.stringify(told));
  });

void it("one finished change is one turn with the words and the time before and after, also when the look comes twice", async () => {
  const { anns, turns, kept } = await trip();
  await time(anns, "museum", "11:30");
  await took(anns.look("one", "museum"));
  await took(anns.look("one", "museum"));
  await took(anns.look("again, nothing new", "museum"));
  await took(anns.press("then"));
  const [look = "", press = ""] = await turns(2);
  assert.match(press, PRESS);
  assert.doesNotMatch(look, /kind="person"/);
  assert.match(look, /Ann finished a change/);
  assert.deepEqual(changesIn(look), [
    { ref: "museum", type: "item", how: "changed", before: { value: { fields: { when: { time: "10:00" } } } }, now: { value: { fields: { when: { time: "11:30" } } }, words: { "": "Museum" } } },
  ]);
  assert.equal(kept()[0], 1);
});

void it("a surface that can have a version gets one with its look, and one that cannot gets the same turn without", async () => {
  for (const [drawn, versions] of [[[insert("a", plain, { "": "Pack bags" })], 1], [ITINERARY, 0]] as const) {
    const { anns, turns, kept } = await trip([...drawn]);
    assert.ok((await anns.surface.act({ do: "text", ref: "a", old: "bags", new: "light" })).ok);
    await took(anns.look("one", "a"));
    const [look] = await turns(1);
    assert.deepEqual(changesIn(look), [{ ref: "a", type: "text", how: "changed", before: { words: { "": "Pack bags" } }, now: { words: { "": "Pack light" } } }]);
    assert.deepEqual(kept(), [1, versions]);
  }
});

void it("each person's finished line is told with the words from before their own typing, whoever finished first", async () => {
  const { anns, bobs, turns } = await trip();
  await (await (await anns.surface.text("a")).typist()).type("Early: ");
  await (await (await bobs.surface.text("b")).typist()).type("Bob: ");
  await took(bobs.look("bob's", "b"));
  await (await (await anns.surface.text("a")).typist()).type("Very ");
  await took(anns.look("ann's", "a"));
  const [bobs1, anns1] = await turns(2);
  assert.deepEqual([changesIn(bobs1), changesIn(anns1)], [
    [{ ref: "b", type: "text", how: "changed", before: { words: { "": "Book hotel" } }, now: { words: { "": "Bob: Book hotel" } } }],
    [{ ref: "a", type: "text", how: "changed", before: { words: { "": "Pack bags" } }, now: { words: { "": "Very Early: Pack bags" } } }],
  ]);
});

void it("while Exo is paused a look starts nothing and records nothing, a press still starts its turn, and resuming sends nothing", async () => {
  const { anns, bobs, turns, kept } = await trip();
  await took(bobs.pause(true));
  await time(anns, "museum", "11:30");
  await took(anns.look("paused", "museum"));
  await took(anns.press("pressed in the pause"));
  await turns(1);
  assert.equal(kept()[0], 0);
  await took(anns.pause(false));
  await took(anns.press("pressed after it"));
  for (const turn of await turns(2)) assert.match(turn, PRESS);
});

void it("tells a moved heading with its section, blocks removed together as one, and drops what is as Exo knew it", async () => {
  const { exo, anns, turns } = await trip();
  const act = async (...edits: Parameters<typeof anns.surface.act>) => { const told = await anns.surface.act(...edits); assert.ok(told.ok, JSON.stringify(told)); };
  await act(insert("later", heading, { "": "Later" }), insert("fado", plain, { "": "A fado evening" }));
  await took(anns.look("new", "later", "fado"));
  await act({ do: "move", ref: "later", parent: null, before: "days" });
  // The rows in another order alone: the table is as it was.
  await act({ do: "move", ref: "tram", parent: "steps", before: "museum" });
  await took(anns.look("sorted", "steps"));
  await time(anns, "museum", "11:30");
  await time(anns, "museum", "10:00");
  await took(anns.look("changed back", "museum"));
  // What Exo changed itself it knows.
  const { revision } = await anns.surface.read();
  await exo.change({ id: "mine", round: 2, asked: { revision, edits: [{ ref: "fado", old: "A fado", new: "One fado" }] } }, context);
  await act({ do: "remove", ref: "a" }, { do: "remove", ref: "b" });
  await took(anns.look("the rest", "later", "fado", "a", "b", "steps"));
  const [added, rest] = await turns(2);
  assert.deepEqual(changesIn(added)?.map(({ ref, how }) => [ref, how]), [["later", "new"], ["fado", "new"]]);
  assert.deepEqual(changesIn(rest), [
    { ref: "later", type: "text", how: "moved, with its section", now: { words: { "": "Later" } } },
    { how: "removed", number: 2, refs: ["a", "b"] },
  ]);
});

void it("a new or moved line that never had words is not told, one that was emptied is", async () => {
  const { anns, turns } = await trip();
  assert.ok((await anns.surface.act(insert("blank", plain, { "": "" }))).ok);
  await took(anns.look("new and blank", "blank"));
  assert.ok((await anns.surface.act({ do: "move", ref: "blank", parent: null, before: "days" })).ok);
  await took(anns.look("moved and blank", "blank"));
  assert.ok((await anns.surface.act({ do: "text", ref: "a", old: "Pack bags", new: "" })).ok);
  await took(anns.look("emptied", "blank", "a"));
  const [look] = await turns(1);
  assert.deepEqual(changesIn(look), [
    { ref: "a", type: "text", how: "changed", before: { words: { "": "Pack bags" } }, now: { words: { "": "" } } },
  ]);
});

void it("an answer to a look outside the surface gets the one correction, as one to a press does", async () => {
  const { anns, turns } = await trip();
  await time(anns, "museum", "11:30");
  says = "The tram is late now.";
  await took(anns.look("one", "museum"));
  const [look, correction] = await turns(2);
  assert.equal(changesIn(look)?.length, 1);
  assert.match(correction ?? "", /Answer only on this surface/);
});

void it("past what is told with words, the other blocks are told by their refs", async () => {
  const { anns, turns } = await trip();
  const lines = Array.from({ length: 40 }, (_, n) => `line-${String(n + 1)}`);
  assert.ok((await anns.surface.act(...lines.map((ref) => insert(ref, plain, { "": `${ref} ${"and so on ".repeat(100)}` })))).ok);
  await took(anns.look("pasted", ...lines));
  const [look] = await turns(1);
  const told = changesIn(look) ?? [];
  assert.deepEqual(told.map(({ ref, how }) => [ref, how]), lines.map((ref) => [ref, "new"]));
  const whole = told.filter(({ now }) => now !== undefined).length;
  assert.ok(whole > 0 && whole < 40, `${String(whole)} told with their words`);
});

void it("a press brings along what was finished just before, in one turn", async () => {
  const { anns, turns, kept } = await trip();
  await time(anns, "museum", "11:30");
  await took(anns.press("both", "museum"));
  await took(anns.press("both", "museum"));
  await took(anns.look("afterwards", "museum"));
  await took(anns.press("nothing finished", "museum"));
  const [both = "", alone = ""] = await turns(2);
  assert.match(both, PRESS);
  assert.match(both, /kind="person"/);
  assert.deepEqual(changesIn(both)?.map(({ ref, how }) => [ref, how]), [["museum", "changed"]]);
  assert.match(alone, PRESS);
  assert.equal(changesIn(alone), undefined);
  assert.equal(kept()[0], 1);
});

for (const [kind, about] of [["comment", { ref: "museum", thread: "t-both" }], ["request", { ref: null }]] as const)
  void it(`a ${kind} brings along what was finished just before, in one turn, and a refused one finishes nothing`, async () => {
    const { anns, turns, kept } = await trip();
    await time(anns, "museum", "11:30");
    assert.equal((await anns[kind]("blank", " ", "museum")).ok, false);
    assert.equal(kept()[0], 0);
    // Paused, a look alone would start nothing.
    await took(anns.pause(true));
    await took(anns[kind]("both", "Too late?", "museum"));
    await took(anns[kind]("both", "Too late?", "museum"));
    await took(anns.pause(false));
    await took(anns.look("afterwards", "museum"));
    await took(anns.press("then"));
    const [both = "", press = ""] = await turns(2);
    assert.match(press, PRESS);
    assert.match(both, /kind="person"/);
    assert.match(both, /Too late\?/);
    assert.deepEqual(dataIn(both, "surface-act"), { act: "both", kind, ...about });
    assert.deepEqual(changesIn(both), [
      { ref: "museum", type: "item", how: "changed", before: { value: { fields: { when: { time: "10:00" } } } }, now: { value: { fields: { when: { time: "11:30" } } }, words: { "": "Museum" } } },
    ]);
    assert.equal(kept()[0], 1);
  });

void it("a press and a comment name only the blocks their person finished, not one still typed in or changed by another", async () => {
  for (const kind of ["press", "comment"] as const) {
    const { anns, bobs, turns } = await trip();
    await time(anns, "museum", "11:30");
    await (await (await anns.surface.text("a")).typist()).type("Unfinished ");
    await (await (await bobs.surface.text("b")).typist()).type("Bob's ");
    await time(bobs, "tram", "13:00");
    await took(kind === "press" ? anns.press("one", "museum") : anns.comment("one", "Too late?", "museum"));
    const [turn] = await turns(1);
    assert.deepEqual(changesIn(turn)?.map(({ ref, how }) => [ref, how]), [["museum", "changed"]], kind);
  }
});

void it("an older page's look is refused: no version and no turn; unfinished typing, a saved value and Exo's own change ask for nothing", async () => {
  const { exo, anns, pageOf, turns, kept } = await trip();
  const newer = await pageOf(ann, "newer");
  await assert.rejects(anns.look("late", "museum"), (error) => error instanceof PluginError && error.code === "elsewhere");
  await (await (await newer.surface.text("a")).typist()).type("Unfinished ");
  await time(newer, "museum", "11:30");
  const { revision } = await newer.surface.read();
  await exo.change({ id: "mine", round: 2, asked: { revision, edits: [{ ref: "b", old: "Book", new: "Find" }] } }, context);
  await took(newer.press("last"));
  assert.match((await turns(1))[0] ?? "", PRESS);
  assert.equal(kept()[0], 0);
});
