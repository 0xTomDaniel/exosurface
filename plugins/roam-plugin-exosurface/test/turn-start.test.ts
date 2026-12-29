// roam-page-turns#acceptance-turn-context: what a turn of Exo's starts with, whatever began it: the whole section it is about
// with its Keep rules and the index of all sections, no other section's body. Read from the requests the model received.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { actIn, startSession, turnsOf } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { insert, plain, table } from "./every-kind.ts";
import { clientOf, exoOf, startServer } from "./support.ts";

const heading = (level: 1 | 2) => ({ type: "text", text: true, value: { as: "heading", level } }) as const;
const TRIP = [
  insert("hello", plain, { "": "Lisbon in May" }),
  insert("budget", heading(1), { "": "Budget" }),
  ...table("costs"),
  insert("limit", plain, { "": "No more than 2,000 </surface>" }),
  insert("check", { type: "button", text: true, value: { action: "check", sends: [], look: "default" } }, { "": "Check the costs" }),
  insert("later", heading(2), { "": "Maybe later" }),
  insert("fado", plain, { "": "A fado evening" }),
  insert("days", heading(1), { "": "Itinerary" }),
  insert("belem", plain, { "": "Belem by tram" }),
];
const BUDGET = ["budget", "costs", "costs-1", "costs-2", "costs-3", "limit", "check", "later", "fado"];
const INDEX = [
  { ref: null, path: [], level: 0 },
  { ref: "budget", path: ["Budget"], level: 1 },
  { ref: "later", path: ["Budget", "Maybe later"], level: 2 },
  { ref: "days", path: ["Itinerary"], level: 1 },
];

interface Start {
  readonly answer: string;
  readonly revision: number;
  readonly sections: readonly { readonly ref: string | null; readonly path: readonly string[]; readonly blocks: readonly { readonly ref: string; readonly words: Record<string, string> }[]; readonly keep: readonly object[] }[];
  readonly index: readonly { readonly ref: string | null; readonly path: readonly string[]; readonly level: number; readonly changed?: object }[];
}
/** What a turn's words say it starts with. */
const startOf = (words = "") => JSON.parse(/<surface>(.*?)<\/surface>/s.exec(words)?.[1] ?? "null") as Start;
const refsOf = ({ sections }: Start) => sections.map(({ blocks }) => blocks.map(({ ref }) => ref));

/** The trip's surface in a real session, "No more than 2,000" kept, for `use`; `facets`: the test's own server code. */
async function onTrip(use: (trip: Awaited<ReturnType<typeof tripOn>>) => Promise<void>, facets?: Readonly<Record<string, string>>) {
  const model = await scriptedModel(() => ({ say: "" }));
  try {
    const server = await startServer(facets === undefined ? {} : { facets });
    try {
      await use(await tripOn(server, model));
      assert.deepEqual(server.errors, []);
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
}
async function tripOn(server: TestServer, model: ScriptedModel) {
  const tom = await owner(server, context);
  const session = await startSession(server, tom, model);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.actIn(0, ...TRIP)).ok);
  const mine = await clientOf(server, tom, session);
  assert.ok((await mine.act({ do: "keep", ref: "limit", keep: "words" })).ok);
  const host = await server.client(tom, context);
  /** Exo's turns so far, once there are `count`. */
  const turns = async (count: number) => {
    for (const end = Date.now() + 30_000; turnsOf(model).length < count;) {
      if (Date.now() > end) throw new Error(`no ${String(count)} turns in 30 s`);
      await sleep(20);
    }
    return turnsOf(model);
  };
  return { host, session, mine, turns };
}

void it("a press in Budget starts with all of Budget, its Keep rules and the index, and nothing of Itinerary's body", () =>
  onTrip(async ({ host, session, mine, turns }) => {
    const acts = await host.get(SurfaceActs, { session }, context);
    const press = () => acts.press({ cause: "one press", ref: "check", page: "a page" }, context);
    assert.deepEqual(await press(), { ok: true });
    const [words = ""] = await turns(1);
    const start = startOf(words);
    assert.deepEqual([start.revision, refsOf(start), start.index], [2, [BUDGET], INDEX]);
    const [budget] = start.sections;
    assert.deepEqual([budget?.ref, budget?.path, budget?.keep], ["budget", ["Budget"], [{ ref: "limit", keep: "words", by: "person" }]]);
    assert.deepEqual(budget?.blocks[2], { ref: "costs-1", type: "item", value: { fields: { cost: { number: 1200, unit: "$", as: "$1,200" } } }, parent: "costs", words: { "": "Flights", "cell:who": "Ann" } });
    assert.match(words, /▸ Check the costs/);
    assert.match(start.answer, /sees only the surface.*end the turn without any words/, "told where to answer, before it has answered elsewhere");
    assert.doesNotMatch(actIn(words), /sees only the surface/, "never as the person's own words");
    assert.doesNotMatch(words, /Belem|Lisbon/);

    // Sent again after Budget changed: the act is the one kept, and starts no second turn.
    assert.ok((await mine.act({ do: "text", ref: "fado", old: "fado", new: "jazz" })).ok);
    assert.deepEqual(await press(), { ok: true });
    assert.deepEqual(await acts.press({ cause: "another", ref: "check", page: "a page" }, context), { ok: true });
    const [, second = "", ...more] = await turns(2);
    assert.deepEqual([startOf(second).revision, more], [3, []]);
    assert.match(second, /A jazz evening/);
  }));

void it("acceptance-turn-context: a comment, a finished change and a request are shown the same, two sections for changes in two, the section Exo made last for the whole surface, and the index alone when the block is gone", () =>
  onTrip(async ({ host, session, mine, turns }) => {
    const { comment, look, request } = await host.get(SurfaceActs, { session }, context);
    const page = "a page";
    const say = async (cause: string, block: string) => { assert.deepEqual(await comment({ page, cause, message: cause, text: `About ${cause}`, on: { block, thread: cause } }, context), { ok: true }); };
    const finishes = async (cause: string, ...changed: [ref: string, old: string][]) => {
      assert.ok((await mine.act(...changed.map(([ref, old]) => ({ do: "text" as const, ref, old, new: `${old}!` })))).ok);
      assert.deepEqual(await look({ page, cause, at: (await mine.read()).revision, finished: changed.map(([ref]) => ref) }, context), { ok: true });
    };
    // Each in a turn of its own.
    await say("a cost", "costs-1"); await turns(1);
    await finishes("a change", ["limit", "more"]); await turns(2);
    await finishes("two changes", ["limit", "more!"], ["belem", "tram"]); await turns(3);
    await say("the opening", "hello"); await turns(4);
    assert.deepEqual(await request({ page, cause: "everything", text: "About everything", ref: null }, context), { ok: true }); await turns(5);
    await say("a gone block", "costs-2"); await turns(6);
    assert.ok((await mine.act({ do: "remove", ref: "costs-2" })).ok);
    assert.deepEqual(await comment({ page, cause: "again", message: "again", text: "About it again", on: { thread: "a gone block" } }, context), { ok: true });

    const all = (await turns(7)).map(startOf);
    assert.deepEqual(all.map(refsOf), [[BUDGET], [BUDGET], [BUDGET, ["days", "belem"]], [["hello"]], [["days", "belem"]], [BUDGET], []]);
    for (const { index } of all) assert.deepEqual(index.map(({ ref, path, level }) => ({ ref, path, level })), INDEX);
    assert.deepEqual(all.map(({ index }) => index.flatMap(({ ref, changed }) => (changed === undefined ? [] : [ref]))), [[], ["budget"], ["budget", "days"], [], [], [], ["budget"]], "marked in the turn after each change of a person's, and no longer");
  }));

void it("a turn says which day and time it began on, by the clock of the machine Pi runs on, also where that is another day than UTC's", async () => {
  const { TZ } = process.env;
  // Never the day it is in UTC.
  const [zone, offset, hours] = new Date().getUTCHours() < 11 ? ["Etc/GMT+12", "-12:00", -12] as const : ["Etc/GMT-14", "+14:00", 14] as const;
  process.env["TZ"] = zone;
  try {
    await onTrip(async ({ host, session, turns }) => {
      const from = Date.now();
      assert.deepEqual(await (await host.get(SurfaceActs, { session }, context)).press({ cause: "one press", ref: "check", page: "a page" }, context), { ok: true });
      const [words] = await turns(1);
      const there = [from, Date.now()].map((time) => new Date(time + hours * 3_600_000));
      const days = there.map((time) => `${time.toUTCString().slice(0, 3)} ${time.toISOString().slice(0, 16).replace("T", " ")} ${offset}`);
      const today = /<now>\n(.*?)\n<\/now>/.exec(words ?? "")?.[1] ?? "";
      assert.ok(days.includes(today), `${today} is none of ${days.join()}`);
      assert.notEqual(today.slice(4, 14), new Date(from).toISOString().slice(0, 10));
    });
  } finally {
    if (TZ === undefined) delete process.env["TZ"];
    else process.env["TZ"] = TZ;
  }
});
