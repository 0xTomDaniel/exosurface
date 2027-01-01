// roam-page-turns#acceptance-finished-change: what a look and a press with finished changes start, through the surface's own
// calls for two people on Pi Roam's offline test server. Read from the requests the scripted model received.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PluginError, type SessionId } from "@earendil-works/pi-roam/v1";
import { type PagePerson, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { PRESS, startSession, turnsOf } from "../demo/estimate.ts";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { wholeServer } from "./lean-server.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, personAt, namedAct } from "./support.ts";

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
/** An itinerary: a heading, a timeline and lines. */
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
  server = await wholeServer({ plugins: [PLUGIN_FOLDER] });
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

void it("a surface of plain lines and one of other blocks get one version with a look, and the same turn", async () => {
  for (const drawn of [[insert("a", plain, { "": "Pack bags" })], ITINERARY]) {
    const { anns, turns, kept } = await trip([...drawn]);
    assert.ok((await anns.surface.act({ do: "text", ref: "a", old: "bags", new: "light" })).ok);
    await took(anns.look("one", "a"));
    const [look] = await turns(1);
    assert.deepEqual(changesIn(look), [{ ref: "a", type: "text", how: "changed", before: { words: { "": "Pack bags" } }, now: { words: { "": "Pack light" } } }]);
    assert.deepEqual(kept(), [1, 1]);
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

void it("a version brought back is told as one finished change of the person's, in one turn, with what each block was and is", async () => {
  const { session, exo, anns, turns } = await trip();
  const act = async (...edits: Parameters<typeof anns.surface.act>) => { const told = await anns.surface.act(...edits); assert.ok(told.ok, JSON.stringify(told)); };
  const old = await anns.surface.finish("old");
  assert.ok(old.ok && old.version !== null);
  const { revision } = await anns.surface.read();
  await exo.remove({ id: "takes b", round: 2, asked: { revision, refs: ["b"] } }, context);
  await act({ do: "text", ref: "a", old: "bags", new: "light" });
  await took(anns.look("before", "a"));
  const acts = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  const told = await acts.bringBack({ cause: "back", page: "Ann's page", version: old.version }, context);
  assert.ok(told.ok, JSON.stringify(told));
  await took(anns.look("after", ...told.refs));
  const [, look = ""] = await turns(2);
  assert.match(look, /Ann finished a change/);
  assert.doesNotMatch(look, /bringBack|brought back|version back/i);
  assert.deepEqual(changesIn(look)?.map(({ ref, how, before, now }) => ({ ref, how, before, now })), [
    { ref: "a", how: "changed", before: { words: { "": "Pack light" } }, now: { words: { "": "Pack bags" } } },
    { ref: "b", how: "new", before: undefined, now: { parent: null, value: { as: "plain" }, words: { "": "Book hotel" } } },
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

void it("an answer to a look outside the surface goes back once, and what goes back lets Exo leave it at that", async () => {
  const { anns, turns } = await trip();
  await time(anns, "museum", "11:30");
  says = "The tram is late now.";
  await took(anns.look("one", "museum"));
  const [look, correction] = await turns(2);
  assert.equal(changesIn(look)?.length, 1);
  assert.match(correction ?? "", /^Nobody asked for an answer in this turn, .* if not, end the turn without any words\./);
  assert.doesNotMatch(correction ?? "", /Answer only on this surface/);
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
    assert.deepEqual(namedAct(both), { act: "both", kind, ...about });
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

type Trip = Awaited<ReturnType<typeof trip>>;
/** Exo's second round on the itinerary: a line reworded, one moved, two new and a row removed. */
async function worked({ exo, anns }: Trip) {
  const asked = async <T extends object>(rest: T) => ({ revision: (await anns.surface.read()).revision, ...rest });
  const by = (id: string) => ({ id, round: 2 });
  await exo.change({ ...by("rewords"), asked: await asked({ edits: [{ ref: "b", old: "hotel", new: "hostel" }] }) }, context);
  await exo.move({ ...by("moves"), asked: await asked({ moves: [{ ref: "a", before: "days" }] }) }, context);
  await exo.insert({ ...by("adds"), asked: await asked({ blocks: ["fado", "taxi"].map((ref) => ({ ref, type: "text", value: { as: "plain" }, words: { "": `The ${ref}` } })) }) }, context);
  await exo.remove({ ...by("removes"), asked: await asked({ refs: ["tram"] }) }, context);
}
const does = async ({ surface }: Page, ...edits: Parameters<Page["surface"]["act"]>) => { const told = await surface.act(...edits); assert.ok(told.ok, JSON.stringify(told)); };
const undoes = (...refs: string[]) => ({ do: "undo" as const, rounds: [2], refs });
const REWORDED = { ref: "b", type: "text", how: "taken back", before: { words: { "": "Book hostel" } }, now: { words: { "": "Book hotel" } } };

void it("shared-page#acceptance-told-reversed: what a person took back of Exo's starts no turn, and comes with their next finished change, once, as taken back", async () => {
  const its = await trip();
  const { anns, pageOf, turns } = its;
  await worked(its);
  await does(anns, undoes("b"));
  await took(anns.look("nothing finished"));
  // Opened anew before anything is told, and again after it.
  const reloaded = await pageOf(ann, "reloaded");
  await time(reloaded, "museum", "11:30");
  await took(reloaded.look("one", "museum"));
  const again = await pageOf(ann, "once more");
  await time(again, "museum", "11:45");
  await took(again.look("two", "museum"));
  await took(again.press("then"));
  const [one, two, press = ""] = await turns(3);
  assert.deepEqual(changesIn(one)?.map(({ ref, how }) => [ref, how]), [["museum", "changed"], ["b", "taken back"]]);
  assert.deepEqual(changesIn(one)?.[1], REWORDED);
  assert.deepEqual(changesIn(two)?.map(({ ref, how }) => [ref, how]), [["museum", "changed"]]);
  assert.match(press, PRESS);
  assert.equal(changesIn(press), undefined);
});

void it("rule: what was taken back before Exo changed another line is told too, once, on a surface where Exo was told of none yet", async () => {
  const its = await trip();
  const { exo, anns, turns } = its;
  await worked(its);
  await does(anns, { do: "remove", ref: "fado" });
  await exo.change({ id: "goes on", round: 2, asked: { revision: (await anns.surface.read()).revision, edits: [{ ref: "taxi", old: "The", new: "A" }] } }, context);
  await took(anns.press("one"));
  await took(anns.press("two"));
  assert.deepEqual((await turns(2)).map((words) => changesIn(words)), [[{ ref: "fado", type: "text", how: "taken back", before: { words: { "": "The fado" } } }], undefined]);
});

void it("every way to take back is told as taken back, several blocks of one press as one, and what is taken back in a pause comes with what is told next", async () => {
  const its = await trip();
  const { anns, bobs, turns } = its;
  await worked(its);
  await took(anns.pause(true));
  await does(anns, undoes("a"));
  await does(anns, { do: "remove", ref: "fado" });
  await does(anns, { do: "putBack", ref: "tram" });
  await does(bobs, undoes("b", "taxi"));
  await took(anns.look("in the pause", "museum"));
  await took(anns.pause(false));
  await took(anns.press("pressed"));
  const [press] = await turns(1);
  assert.deepEqual(changesIn(press), [
    { ref: "a", type: "text", how: "taken back", now: { words: { "": "Pack bags" } } },
    { ref: "fado", type: "text", how: "taken back", before: { words: { "": "The fado" } } },
    { ref: "tram", type: "item", how: "taken back", now: { value: { fields: { when: { time: "12:00" } } }, words: { "": "Tram to Belem" }, parent: "steps" } },
    { how: "taken back", number: 2, refs: ["b", "taxi"], by: "Bob" },
  ]);
});

void it("a comment and a request bring along what was taken back; what was undone again, and a person's own change taken back, are not told", async () => {
  for (const kind of ["comment", "request"] as const) {
    const its = await trip();
    const { anns, turns } = its;
    await worked(its);
    const back = async (id: string, edit: Parameters<Page["surface"]["operate"]>[1]) => { assert.ok((await anns.surface.operate(id, edit)).ok, id); };
    await back("reversed", undoes("fado"));
    await back("and not", { do: "undo", operation: "reversed" });
    await back("hers", { do: "remove", ref: "days" });
    await back("hers back", { do: "putBack", ref: "days" });
    await back("exo's by its id", { do: "undo", operation: "rewords" });
    await took(anns[kind]("asked", "Too late?"));
    await took(anns.press("then"));
    const [asked, press] = await turns(2);
    assert.deepEqual([changesIn(asked), changesIn(press)], [[REWORDED], undefined], kind);
  }
});

/** What Exo makes on Ann's surface in its second round, for the act `cause`. */
async function makesFor({ session, anns }: Trip) {
  const exo = await (await server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);
  return async (cause: string, ...edits: Parameters<typeof exo.operate>[0]["edits"]) => {
    const told = await exo.operate({ id: `for ${cause}`, seen: (await anns.surface.read()).revision, round: 2, cause, edits }, context);
    assert.ok(told.ok, JSON.stringify(told));
  };
}

void it("what was taken back is told by the act it was for: a response of a round that made two, or a line it added; of both together no act is named", async () => {
  const its = await trip();
  const { anns, turns } = its;
  const made = await makesFor(its);
  await made("asked first", { do: "text", ref: "b", old: "hotel", new: "hostel" }, insert("fado", plain, { "": "A fado evening" }), insert("taxi", plain, { "": "A taxi" }));
  await made("asked too", { do: "text", ref: "a", old: "bags", new: "light" }, insert("walk", plain, { "": "A walk" }));
  await does(anns, { do: "undo", rounds: [2], refs: ["b", "fado"], cause: "asked first" });
  await does(anns, { do: "remove", ref: "taxi" });
  await took(anns.press("one"));
  await does(anns, { do: "undo", rounds: [2], refs: ["a", "walk"] });
  await took(anns.press("two"));
  const [one, two] = await turns(2);
  assert.deepEqual(changesIn(one)?.map(({ ref, refs, act }) => [ref ?? refs, act]), [[["b", "fado"], "asked first"], ["taxi", "asked first"]]);
  assert.deepEqual(changesIn(two)?.map(({ refs, act }) => [refs, act]), [[["a", "walk"], "asked too"]]);

  const both = await trip();
  const makes = await makesFor(both);
  await makes("asked first", { do: "text", ref: "b", old: "hotel", new: "hostel" });
  await makes("asked too", { do: "text", ref: "a", old: "bags", new: "light" });
  await does(both.anns, undoes("a", "b"));
  await took(both.anns.press("all"));
  assert.deepEqual(changesIn((await both.turns(1))[0]), [{ how: "taken back", number: 2, refs: ["a", "b"] }]);
});

void it("a line changed after it was taken back is told as both: what was taken back, and the person's own change of what that left", async () => {
  const its = await trip();
  const { anns, turns } = its;
  await (await makesFor(its))("asked", { do: "text", ref: "b", old: "hotel", new: "hostel" }, { do: "text", ref: "a", old: "bags", new: "light" });
  await does(anns, undoes("a", "b"));
  // Typed and not finished yet: only what was taken back is told, and the change is whole once it is finished.
  await does(anns, { do: "text", ref: "b", old: "Book", new: "Find" });
  await took(anns.press("before"));
  await does(anns, { do: "text", ref: "b", old: "hotel", new: "room" });
  await took(anns.look("finished", "b"));
  const own = { ref: "b", type: "text", how: "changed", before: { words: { "": "Book hotel" } }, now: { words: { "": "Find room" } } };
  assert.deepEqual((await turns(2)).map((words) => changesIn(words)), [[{ how: "taken back", number: 2, refs: ["a", "b"], act: "asked" }], [own]]);
  // Finished before anything was told.
  const other = await trip();
  await (await makesFor(other))("asked", { do: "text", ref: "b", old: "hotel", new: "hostel" });
  await does(other.anns, undoes("b"));
  await does(other.anns, { do: "text", ref: "b", old: "Book hotel", new: "Find room" });
  await took(other.anns.look("finished", "b"));
  assert.deepEqual((await other.turns(1)).map((words) => changesIn(words)), [[own, { ...REWORDED, act: "asked" }]]);
});

void it("undo and redo: what was told as taken back and is undone is told as it stands again; done again it is taken back, once; one's own act undone is not", async () => {
  const its = await trip();
  const { anns, turns } = its;
  await (await makesFor(its))("asked", { do: "text", ref: "b", old: "hotel", new: "hostel" });
  const act = async (id: string, edit: Parameters<Page["surface"]["operate"]>[1]) => { assert.ok((await anns.surface.operate(id, edit)).ok, id); };
  const undo = (id: string, operation: string) => act(id, { do: "undo", operation });
  await act("back", undoes("b"));
  // Undone and done again before anything is told: one take back.
  await undo("undone early", "back");
  await undo("again early", "undone early");
  await took(anns.press("told"));
  // The page names what an undo changed, as any change of the person's.
  await undo("undone", "again early");
  await took(anns.look("stands again", "b"));
  await undo("again", "undone");
  await act("own", { do: "text", ref: "a", old: "bags", new: "light" });
  await undo("own undone", "own");
  await took(anns.look("starts no turn", "a", "b"));
  await took(anns.press("told again"));
  // Neither is there anything to tell of one that was undone and done again since.
  await undo("undone late", "again");
  await undo("again late", "undone late");
  await took(anns.look("nothing", "b"));
  await took(anns.press("last"));
  const back = [{ ...REWORDED, act: "asked" }];
  assert.deepEqual((await turns(4)).map((words) => changesIn(words)), [back, [{ ...REWORDED, how: "changed", before: REWORDED.now, now: REWORDED.before }], back, undefined]);
});

void it("a priority and a Keep of Exo's that were taken back are told once, with the words; a priority a person sets or takes away on a line Exo knows is told", async () => {
  const its = await trip();
  const { anns, turns } = its;
  await (await makesFor(its))("asked", { do: "text", ref: "b", old: "hotel", new: "hostel" }, { do: "priority", ref: "b", priority: "high" }, { do: "keep", ref: "b", keep: "words" });
  await does(anns, undoes("b"));
  await took(anns.press("one"));
  await does(anns, { do: "priority", ref: "b", priority: "low" });
  await took(anns.look("a tag", "b"));
  await turns(2);
  await does(anns, { do: "priority", ref: "b", priority: null });
  await took(anns.look("no tag", "b"));
  const words = { "": "Book hotel" };
  assert.deepEqual((await turns(3)).map((told) => changesIn(told)), [
    [{ ...REWORDED, act: "asked", before: { ...REWORDED.before, priority: "high", keep: "words" }, now: { words, priority: null, keep: null } }],
    [{ ref: "b", type: "text", how: "changed", before: { priority: null }, now: { words, priority: "low" } }],
    [{ ref: "b", type: "text", how: "changed", before: { priority: "low" }, now: { words, priority: null } }],
  ]);
});

/** Exo sets a time on the itinerary in its second round while Ann writes hers, which she began before it: it is told that its own is in, and hers takes its place. */
async function overruled({ exo, anns }: Trip, exos: string, hers: string) {
  const { revision } = await anns.surface.read();
  const told = await exo.value({ id: `sets ${exos}`, round: 2, asked: { revision, edits: [{ ref: "museum", field: "cell:when", value: { time: exos } }] } }, context);
  assert.deepEqual(told, { revision: revision + 1 });
  await does(anns, { do: "value", ref: "museum", field: "cell:when", value: { time: hers }, seen: revision });
}
const saidOf = (words?: string) => changesIn(words)?.map(({ how, say }) => (how === "not taken" ? say : how));
const NOT_TAKEN = "Your 09:30 for Museum was not taken: the person's 10:15 stands.";
const AGAIN = "not set it again unless a person asks for it.";

void it("shared-page#acceptance-person-wins: Exo's time was in first and lost: it is told in the next thing it reads, once, that its own is beside the person's", async () => {
  const its = await trip();
  const { anns, bobs, turns } = its;
  await overruled(its, "09:30", "10:15");
  // Whoever starts the next turn, with nothing of their own finished.
  await took(bobs.press("one"));
  await took(anns.look("two", "museum"));
  await took(anns.press("three"));
  const [one, two, three] = await turns(3);
  assert.deepEqual(saidOf(one), [`${NOT_TAKEN} Yours stands beside it as a suggestion; do ${AGAIN}`]);
  assert.deepEqual([saidOf(two), saidOf(three)], [["changed"], undefined]);
});

void it("rule: Exo hears of its value that lost although it changed another line after that, before anything was ever told", async () => {
  const its = await trip();
  await overruled(its, "09:30", "10:15");
  const { revision } = await its.anns.surface.read();
  await its.exo.value({ id: "the tram", round: 2, asked: { revision, edits: [{ ref: "tram", field: "cell:when", value: { time: "12:30" } }] } }, context);
  await took(its.anns.press("then"));
  const [then] = await its.turns(1);
  assert.deepEqual(saidOf(then), [`${NOT_TAKEN} Yours stands beside it as a suggestion; do ${AGAIN}`]);
});

void it("rule: of a value of its own that lost Exo hears what is so by then: let go, written over again, or taken, which needs no word", async () => {
  const its = await trip();
  const { anns, turns } = its;
  await overruled(its, "09:30", "10:15");
  assert.deepEqual(await anns.surface.letGo({ ref: "museum", field: "cell:when", value: { time: "09:30" } }), { ok: true });
  await took(anns.press("let go"));
  await overruled(its, "09:40", "10:30");
  await time(anns, "museum", "10:45");
  await took(anns.press("written over"));
  await overruled(its, "09:50", "11:00");
  await time(anns, "museum", "09:50");
  await took(anns.press("taken"));
  await overruled(its, "09:55", "11:15");
  await does(anns, { do: "remove", ref: "museum" });
  await took(anns.press("gone"));
  assert.deepEqual((await turns(4)).map((words) => saidOf(words)), [
    [`${NOT_TAKEN} Do ${AGAIN}`], [`Your 09:40 for Museum was not taken: the person's 10:45 stands. Do ${AGAIN}`], undefined, undefined,
  ]);
});

void it("rule: a priority of Exo's that was in first and lost, also one it took away, is told once in the same words", async () => {
  const its = await trip();
  const { exo, anns, turns } = its;
  const lost = async (exos: "low" | null, hers: "high" | "medium") => {
    const { revision } = await anns.surface.read();
    assert.deepEqual(await exo.mark({ id: `tag ${String(exos)}`, round: 2, asked: { revision, marks: [{ ref: "b", priority: exos }] } }, context), { revision: revision + 1 });
    await does(anns, { do: "priority", ref: "b", priority: hers, seen: revision });
  };
  await lost("low", "high");
  await took(anns.press("one"));
  await took(anns.press("two"));
  await lost(null, "medium");
  await took(anns.press("three"));
  const beside = `Yours stands beside it as a suggestion; do ${AGAIN}`;
  assert.deepEqual((await turns(3)).map((words) => saidOf(words)), [
    [`Your low priority for Book hotel was not taken: the person's high priority stands. ${beside}`], undefined, [`Your "no priority" for Book hotel was not taken: the person's medium priority stands. ${beside}`],
  ]);
});
