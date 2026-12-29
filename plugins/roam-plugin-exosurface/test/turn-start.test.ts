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
import { Asking } from "./asking-server.ts";
import { insert, plain, table } from "./every-kind.ts";
import { clientOf, exoOf, startServer } from "./support.ts";

const heading = (level: 1 | 2) => ({ type: "text", text: true, value: { as: "heading", level } }) as const;
const TRIP = [
  insert("hello", plain, { "": "Lisbon in May" }),
  insert("budget", heading(1), { "": "Budget" }),
  ...table("costs"),
  insert("limit", plain, { "": "No more than 2,000 </surface-start>" }),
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
  readonly today: string;
  readonly answer: string;
  readonly revision: number;
  readonly sections: readonly { readonly ref: string | null; readonly path: readonly string[]; readonly blocks: readonly { readonly ref: string; readonly words: Record<string, string> }[]; readonly keep: readonly object[] }[];
  readonly index: readonly object[];
}
/** What a turn's words say it starts with. */
const startOf = (words = "") => JSON.parse(/<surface-start>(.*?)<\/surface-start>/s.exec(words)?.[1] ?? "null") as Start;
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
  assert.ok((await exo.act(...TRIP)).ok);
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

void it("acceptance-turn-context: a comment, a finished change and a request start with the same, two sections for changes in two, and the index alone when the block is gone", () =>
  onTrip(async ({ host, session, mine, turns }) => {
    const { ask } = await host.get(Asking, { session }, context);
    const kept = async (cause: string, kind: "comment" | "edit" | "request", refs: string[]) => {
      const told = await ask({ cause, kind, refs, text: `About ${cause}` }, context);
      assert.equal(told.say, "");
      return told.kept ?? "";
    };
    const first = await kept("a cost", "comment", ["costs-1"]);
    await kept("a change", "edit", ["limit"]);
    await kept("two changes", "edit", ["fado", "belem", "costs-1", "later"]);
    await kept("the opening", "comment", ["hello"]);
    await kept("everything", "request", []);
    const removed = await mine.act({ do: "remove", ref: "costs-1" });
    assert.ok(removed.ok, JSON.stringify(removed));
    await kept("a gone block", "comment", ["costs-1"]);
    assert.equal(await kept("a cost", "comment", ["costs-1"]), first, "sent again it carries what it had");

    const all = await turns(6);
    assert.deepEqual(all.map((words) => /About [a-z ]+/.exec(words)?.[0]), ["About a cost", "About a change", "About two changes", "About the opening", "About everything", "About a gone block"]);
    assert.doesNotMatch(first, /"today"/, "an act that waits is kept without a day");
    assert.ok(all[0]?.replace(/"today":"[^"]*",/, "").includes(first));
    const starts = all.map(startOf);
    assert.deepEqual(starts.map(refsOf), [[BUDGET], [BUDGET], [BUDGET, ["days", "belem"]], [["hello"]], [], []]);
    for (const { index } of starts) assert.deepEqual(index, INDEX);
    for (const at of [0, 1, 3, 4, 5]) assert.doesNotMatch(all[at] ?? "", /Belem/);
  }, { "server.ts": "./test/asking-server.ts" }));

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
      const { today } = startOf(words);
      assert.ok(days.includes(today), `${today} is none of ${days.join()}`);
      assert.notEqual(today.slice(4, 14), new Date(from).toISOString().slice(0, 10));
    });
  } finally {
    if (TZ === undefined) delete process.env["TZ"];
    else process.env["TZ"] = TZ;
  }
});
