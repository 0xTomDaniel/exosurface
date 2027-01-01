// #740: the surface as it stands goes with each request to the model and is saved nowhere. Read from the requests a scripted model
// got from a real session, and from what the session's worker and the server saved.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { globSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it, mock } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationId, createModels, createProvider, createRegistry, Harness, MemoryStorage, openAICompletionsApi } from "@earendil-works/pi-roam/v1/worker";
import { owner, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { withData } from "../act-data.ts";
import { ActEntry, SurfaceActs, SurfaceReport } from "../contract.ts";
import { dataIn, startSession, TOOLS } from "../demo/estimate.ts";
import { type Answer, type ModelRequest, type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { present } from "../present.ts";
import { viewNow } from "../view-now.ts";
import { insert, plain } from "./every-kind.ts";
import { SILENT, SILENT_LOOK, VIEW_HELD_MS, VIEWS_ASKED } from "./silent-server.ts";
import { clientOf, personAt, startServer } from "./support.ts";

const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;
/** Stands in a block that no act names, and in no index. */
const MARK = "MARKWORDS";
interface View { readonly revision: number; readonly sections: readonly { readonly blocks: readonly { readonly ref: string; readonly words: Readonly<Record<string, string>> }[] }[]; readonly index: readonly unknown[] }
const viewOf = ({ view }: ModelRequest) => dataIn(view ?? "", "surface") as View | null;

/** The tools a request offers, as the scripted model gets them. */
type Offered = readonly { readonly function: { readonly name: string; readonly description: string } }[];
/**
 * `kept` without what Pi Roam saves of the texts of offered tools, which are Standing (ADR 0011) and may name what a request has. Only one
 * that is letter for letter what `offered` has for that tool is set aside.
 */
function besideToolTexts(kept: string, offered: Offered): string {
  const entry = (JSON.parse(kept) as { readonly record: string }[]).map(({ record }) => JSON.parse(record) as { readonly model?: readonly { toolsAdded?: readonly { readonly name: string; description?: string }[] }[] });
  for (const { toolsAdded = [] } of entry.flatMap(({ model = [] }) => model))
    for (const tool of toolsAdded)
      if (offered.some((one) => one.function.name === tool.name && one.function.description === tool.description)) delete tool.description;
  return JSON.stringify(entry.map((one) => ({ record: JSON.stringify(one) })));
}

/** All that is saved of the talk: every entry of the session's worker and every act's row. `offered`: without the texts of these tools. */
function saved(server: TestServer, session: SessionId, offered: Offered = []): string {
  const read = (file: string, sql: string) => { const store = new DatabaseSync(file, { readOnly: true }); try { return JSON.stringify(store.prepare(sql).all()); } finally { store.close(); } };
  const own = globSync(join(server.dataDir, "workers", "*", "store.sqlite"));
  assert.equal(own.length, 1, session);
  return own.map((file) => besideToolTexts(read(file, `select record from "pi.harness.durable:entries"`), offered)).join() + read(join(server.dataDir, "server", "store.sqlite"), `select * from "exosurface.surfaces.surface-store:exosurface.surfaces.dispatches"`);
}

const refsIn = (request: ModelRequest) => viewOf(request)?.sections.map(({ blocks }) => blocks.map(({ ref }) => ref));
type Says = (cause: string, block: string, text: string, ...answers: (Answer | (() => Promise<Answer>))[]) => Promise<void>;
/** A request about the whole surface. */
type Asks = (cause: string, ...answers: (Answer | (() => Promise<Answer>))[]) => Promise<void>;
/** A request about these blocks, which the person selected. */
type AsksAbout = (cause: string, about: string[], text: string, ...answers: (Answer | (() => Promise<Answer>))[]) => Promise<void>;
/** A person who comments, asks and finishes changes on it; each waits until Exo's turn for it is over. */
async function talking(use: (at: { server: TestServer; session: SessionId; requests: readonly ModelRequest[]; model: ScriptedModel; comment: Says; asks: Asks; request: AsksAbout; finishes: (cause: string, block: string, ...answers: Parameters<Asks>[1][]) => Promise<void>; restart: () => Promise<void>; mine: Awaited<ReturnType<typeof clientOf>> }) => Promise<void>, on?: Parameters<typeof startServer>[0]) {
  const next: (Answer | (() => Promise<Answer>))[] = [];
  const model = await scriptedModel(() => { const one = next.shift() ?? { say: "" }; return typeof one === "function" ? one() : one; });
  try {
    let server = await startServer(on);
    try {
      const tom = await owner(server, context);
      const session = await startSession(server, tom, model);
      const mine = await clientOf(server, tom, session);
      assert.ok((await mine.act(insert("budget", heading, { "": "Budget" }), insert("limit", plain, { "": "Limit 0" }), insert("days", heading, { "": "Days" }), insert("belem", plain, { "": `Belem ${MARK}` }))).ok);
      const page = "a page";
      const during = async (cause: string, act: (acts: Awaited<ReturnType<typeof actsNow>>) => Promise<unknown>, answers: Parameters<Says>[3][] = []) => {
        next.push(...answers);
        assert.deepEqual(await act(await actsNow()), { ok: true });
        const { exo } = await (await server.client(tom, context)).get(SurfaceReport, { session }, context);
        await until(exo, ({ working, causes }) => !working && causes.some((one) => one.cause === cause && one.ended !== undefined), within(cause, context));
      };
      const actsNow = async () => (await server.client(tom, context)).get(SurfaceActs, { session }, context);
      await use({
        server, session, requests: model.requests, model, mine,
        comment: (cause, block, text, ...answers) => during(cause, ({ comment }) => comment({ page, cause, message: cause, text, on: { block, thread: cause } }, context), answers),
        asks: (cause, ...answers) => during(cause, ({ request }) => request({ page, cause, text: `About ${cause}`, ref: null }, context), answers),
        request: (cause, about, text, ...answers) => during(cause, ({ request }) => request({ page, cause, text, ref: null, about }, context), answers),
        finishes: async (cause, block, ...answers) => {
          const { revision } = await mine.read();
          await during(cause, ({ look }) => look({ page, cause, at: revision, finished: [block] }, context), answers);
        },
        restart: async () => { server = await server.restart(context); },
      });
      assert.deepEqual(server.errors, []);
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
}

void it("each request ends with the surface as it stands at that step, begins as the one before, and nothing of it is saved", () =>
  talking(async ({ server, session, requests, comment, mine }) => {
    const stood: string[] = [];
    let count = 0;
    const stands = async () => { stood.push((await mine.read()).blocks.find(({ ref }) => ref === "limit")?.words[""] ?? ""); };
    /** A person changes the line just before the model answers, so the next request is to have it. */
    const typed = (answer: Answer) => async () => {
      await stands();
      count += 1;
      assert.ok((await mine.act({ do: "text", ref: "limit", old: `Limit ${String(count - 1)}`, new: `Limit ${String(count)}` })).ok);
      return answer;
    };
    const adds = (ref: string): Answer => ({ run: `const { revision } = await tools.${TOOLS}__read({ ref: "budget" }); await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "${ref}", type: "text", value: { as: "plain" }, words: { "": "By Exo" }, before: "days" }] });` });
    const reply = (cause: string) => async (): Promise<Answer> => { await stands(); return { run: `await tools.${TOOLS}__reply({ thread: "${cause}", text: "Done" });` }; };
    const ends = async (): Promise<Answer> => { await stands(); return { say: "" }; };
    for (const cause of ["one", "two", "three"]) await comment(cause, "limit", `About ${cause}`, typed(adds(`exo-${cause}`)), typed({ run: "return 1;" }), reply(cause), ends);

    assert.equal(requests.length, 12);
    const views = requests.map(viewOf);
    // a. One, the last, and as it stood then.
    assert.deepEqual(views.map((view) => view?.sections.flatMap(({ blocks }) => blocks.flatMap(({ ref, words }) => (ref === "limit" ? [words[""]] : [])))), stood.map((words) => [words]));
    assert.deepEqual(views.map((view) => view?.sections.flatMap(({ blocks }) => blocks.filter(({ ref }) => ref.startsWith("exo-"))).length), [0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3], "with what Exo just did");
    for (const { view, messages } of requests) {
      assert.match(view ?? "", /<now>\n[A-Z][a-z]{2} \d{4}-\d\d-\d\d \d\d:\d\d [+-]\d\d:\d\d\n<\/now>/);
      assert.doesNotMatch(view ?? "", new RegExp(MARK));
      assert.doesNotMatch(JSON.stringify(messages), /surface-start|<surface>|<now>|sectionsLeft|\\"index\\"/);
    }
    // b. All but the view is where the next one begins, letter for letter.
    const lasting = requests.map((request) => ({ ...request, messages: [], view: undefined }));
    for (const [n, { messages }] of requests.slice(1).entries()) {
      const before = requests[n]?.messages ?? [];
      assert.equal(JSON.stringify(messages.slice(0, before.length)), JSON.stringify(before), `request ${String(n + 2)}`);
      assert.deepEqual(lasting[n + 1], lasting[n]);
    }
    // c.
    const offered = requests.at(-1)?.tools as Offered;
    const kept = saved(server, session, offered);
    const now = new RegExp(`${MARK}|surface-start|<surface>|<now>|\\\\"index\\\\"`);
    assert.match(kept, /About three/);
    assert.doesNotMatch(kept, now);
    // It would be seen beside the texts of the tools, and within one.
    const [entry] = globSync(join(server.dataDir, "workers", "*", "store.sqlite")).map((file) => { const store = new DatabaseSync(file, { readOnly: true }); try { return store.prepare(`select record from "pi.harness.durable:entries"`).all() as { record: string }[]; } finally { store.close(); } });
    const change = offered.find((one) => one.function.name.endsWith("__change"))?.function.description ?? "";
    const text = JSON.stringify(change).slice(1, -1), state = `<surface>{}</surface>`;
    const planted = (from: string, to: string) => {
      const all = (entry ?? []).map(({ record }) => ({ record: record.replace(from, () => to) }));
      assert.notDeepEqual(all, entry, "planted");
      return besideToolTexts(JSON.stringify(all), offered);
    };
    assert.match(planted('"toolsAdded":', `"beside":${JSON.stringify(state)},"toolsAdded":`), now);
    assert.match(planted(text, `${text} ${state}`), now);
  }));

void it("shared-page#acceptance-ask-on-block: each request of a turn about selected blocks ends with the sections of all of them, as they stand then, and none is saved", () =>
  talking(async ({ server, session, requests, request, mine }) => {
    assert.ok((await mine.act(insert("tram", plain, { "": "Tram tickets" }, null, "days"), insert("food", heading, { "": "Food" }), insert("lunch", plain, { "": "Lunch LUNCHWORDS" }))).ok);
    const step = async (): Promise<Answer> => {
      assert.ok((await mine.act({ do: "text", ref: "limit", old: "Limit 0", new: "Limit 1" })).ok);
      return { run: "return 1;" };
    };
    await request("three", ["limit", "tram", "lunch"], "Shorten these", step, { run: `const { revision } = await tools.${TOOLS}__read({}); await tools.${TOOLS}__remove({ revision, refs: ["lunch"] });` }, { say: "" });
    assert.deepEqual(requests.map((one) => viewOf(one)?.sections.map(({ blocks }) => blocks.map(({ words }) => words[""]))), [
      [["Budget", "Limit 0", "Tram tickets"], ["Food", "Lunch LUNCHWORDS"]],
      [["Budget", "Limit 1", "Tram tickets"], ["Food", "Lunch LUNCHWORDS"]],
      // Exo removed the one selected there.
      [["Budget", "Limit 1", "Tram tickets"]],
    ]);
    const kept = saved(server, session);
    assert.match(kept, /Shorten these/);
    assert.doesNotMatch(kept, /LUNCHWORDS/);
    // They are no part of the next one's.
    await request("one", ["belem"], "And this", { say: "" });
    assert.deepEqual(viewOf(requests.at(-1) ?? { messages: [] })?.sections.map(({ blocks }) => blocks.map(({ ref }) => ref)), [["days", "belem"]]);
  }));

/** A turn of the session's own chat, or of a build before #740 with `act`. */
const sends = async ({ server, session }: { server: TestServer; session: SessionId }, text: string, act?: string) => {
  const { person, name } = await owner(server, context);
  await server.host.root(async (ctx) => {
    await (await ctx.get(SessionControl, { session })).send({ text, author: { kind: "person", person, name }, requestId: randomUUID(), whenBusy: "followUp", ...(act !== undefined && { entry: { kind: ActEntry.kind, data: { cause: act } } }) }, ctx);
  }, context);
};
const come = async (requests: readonly ModelRequest[], count: number) => { for (const end = Date.now() + 20_000; requests.length < count;) { assert.ok(Date.now() < end, `${String(count)} requests`); await sleep(10); } };

void it("the views an older build saved with its acts are sent no more, and stay as they are saved; words that only look like one go on", () =>
  talking(async (at) => {
    const old = (words: string, act: string) => withData(withData(words, "surface-start", { answer: "OLDVIEW", sections: [], index: [] }), "surface-act", { act, kind: "request", ref: null });
    await sends(at, old('I wrote\n<surface-start>{"mine":1}</surface-start>', "old-1"), "old-1");
    await come(at.requests, 1);
    await sends(at, old("Second", "old-2"), "old-2");
    await come(at.requests, 2);
    await at.comment("new", "limit", "About new");
    const [first, , third] = at.requests;
    assert.ok(first && third);
    assert.doesNotMatch(JSON.stringify(at.requests), /OLDVIEW/);
    assert.match(JSON.stringify(third.messages), /I wrote.{2}<surface-start>/);
    assert.equal(JSON.stringify(third.messages.slice(0, first.messages.length)), JSON.stringify(first.messages));
    assert.equal(saved(at.server, at.session).split("OLDVIEW").length, 3);
  }));

void it("a session without a surface has no view, and its requests are as they were", () =>
  talking(async (at) => {
    const plain = await startSession(at.server, await owner(at.server, context), at.model);
    const count = at.requests.length;
    await sends({ server: at.server, session: plain }, "Just a chat");
    await come(at.requests, count + 1);
    assert.equal(at.requests.at(-1)?.view, undefined);
    assert.doesNotMatch(JSON.stringify(at.requests.at(-1)?.messages), /<now>|<surface>/);
  }));

const [BUDGET, DAYS] = [["budget", "limit"], ["days", "belem"]];
const reads = (ref: string): Answer => ({ run: `await tools.${TOOLS}__read({ ref: "${ref}" });` });
const changes = (ref: string, old: string, now: string): Answer => ({ run: `const { revision } = await tools.${TOOLS}__read({ ref: "${ref}" }); await tools.${TOOLS}__change({ revision, edits: [${JSON.stringify({ ref, old, new: now })}] });` });
const removes = (ref: string): Answer => ({ run: `const { revision } = await tools.${TOOLS}__read({ ref: "${ref}" }); await tools.${TOOLS}__remove({ revision, refs: ["${ref}"] });` });
const replies = (thread: string): Answer => ({ run: `await tools.${TOOLS}__reply({ thread: "${thread}", text: "Yes" });` });
const DONE: Answer = { say: "" };

void it("shared-page#acceptance-view-follows: the view keeps the section the turn is about while a person types in another and Exo reads it, and has the one Exo changes beside it until its work is back", () =>
  talking(async ({ requests, comment, mine }) => {
    const typed = async () => {
      await (await (await mine.text("belem")).typist()).type("Old ");
      return reads("days");
    };
    await comment("one", "limit", "Is it enough?", typed, changes("belem", "Belem", "Alfama"), changes("limit", "Limit 0", "Limit 1"), changes("belem", "Alfama", "Sintra"), removes("belem"), DONE);
    // Of the line it removed no section is left to tell: then what the turn is about.
    assert.deepEqual(requests.map(refsIn), [[BUDGET], [BUDGET], [BUDGET, DAYS], [BUDGET], [BUDGET, DAYS], [BUDGET]]);
  }));

void it("shared-page#acceptance-view-last-worked: asked about the whole surface, the view has the section Exo last changed or answered in, also after a restart, and none before there is one", () =>
  talking(async ({ requests, asks, comment, finishes, restart, mine }) => {
    const seen = async (what: string) => {
      const from = requests.length;
      await asks(what);
      return requests.slice(from).map(refsIn);
    };
    assert.deepEqual(await seen("nothing yet"), [[]]);
    await comment("silent", "limit", "Hm");
    assert.deepEqual(await seen("after a comment it left without an answer"), [[]]);
    await comment("change", "limit", "Another place, please", changes("belem", "Belem", "Alfama"), DONE);
    assert.deepEqual(await seen("after a change"), [[DAYS]]);
    await comment("words", "limit", "Enough?", { say: "Yes, it is" }, { say: "Yes, it is" });
    assert.deepEqual(await seen("after an answer in words only"), [[BUDGET]]);
    await comment("broke", "belem", "Is it far?", { refuse: "Not now" });
    assert.deepEqual(await seen("after a turn that broke without an answer"), [[BUDGET]]);
    await comment("answer", "limit", "Enough?", replies("answer"), DONE);
    assert.deepEqual(await seen("after an answer"), [[BUDGET]]);
    await asks("everything", { run: `await tools.${TOOLS}__comment({ ref: "belem", text: "This one is far out" });` }, DONE);
    assert.deepEqual(await seen("after a comment of its own on a line, for the whole surface"), [[DAYS]]);
    await comment("another", "limit", "Still enough?", replies("another"), DONE);
    assert.deepEqual(await seen("after another answer"), [[BUDGET]]);
    assert.ok((await mine.act({ do: "text", ref: "belem", old: "Alfama", new: "Sintra" })).ok);
    await finishes("a finished change", "belem");
    assert.deepEqual(await seen("after a finished change of a person's"), [[BUDGET]]);
    await restart();
    assert.deepEqual(await seen("after a restart"), [[BUDGET]]);
    assert.doesNotMatch(requests.at(-1)?.view ?? "", /Sintra/);
  }));

const FOOD = ["food", "lunch"];
const NOTES = ["notes", "visa"];
/** Two sections more, after Budget and Days. */
const twoMore = async (mine: Awaited<ReturnType<typeof clientOf>>) => {
  assert.ok((await mine.act(insert("food", heading, { "": "Food" }), insert("lunch", plain, { "": "Lunch" }), insert("notes", heading, { "": "Notes" }), insert("visa", plain, { "": "Visa" }))).ok);
};

void it("shared-page#acceptance-ask-on-block: the view keeps the sections of all selected blocks while Exo changes any of them, and has another one that Exo changes beside them", () =>
  talking(async ({ requests, request, mine }) => {
    await twoMore(mine);
    await request("three", ["limit", "belem", "lunch"], "Shorten these", changes("limit", "Limit 0", "Limit"), reads("notes"), changes("lunch", "Lunch", "Eat"), changes("visa", "Visa", "Passport"), reads("days"), changes("belem", "Belem", "Alfama"), DONE);
    const all = [BUDGET, DAYS, FOOD];
    assert.deepEqual(requests.map(refsIn), [all, all, all, all, [...all, NOTES], [...all, NOTES], all]);
  }));

void it("while Exo works on what a person wrote, the view has that section as it stands then beside the one Exo changed last, and no other", () =>
  talking(async ({ requests, finishes, mine }) => {
    await twoMore(mine);
    const wordsIn = (request: ModelRequest) => viewOf(request)?.sections.map(({ blocks }) => blocks.map(({ words }) => words[""]));
    const adds = (ref: string, before: string): Answer => ({ run: `const { revision } = await tools.${TOOLS}__read({}); await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "${ref}", type: "text", value: { as: "plain" }, words: { "": "By Exo" }, before: "${before}" }] });` });
    const after = (act: Parameters<typeof mine.act>[0], answer: Answer) => async () => { assert.ok((await mine.act(act)).ok); return answer; };
    const from = requests.length;
    await finishes("written", "limit", adds("first", "notes"), after({ do: "text", ref: "limit", old: "Limit 0", new: "Limit 1" }, { run: "return 1;" }), changes("visa", "Visa", "Passport"), after({ do: "text", ref: "budget", old: "Budget", new: "Money" }, { run: "return 1;" }), DONE);
    assert.deepEqual(requests.slice(from).map(wordsIn), [
      [["Budget", "Limit 0"]],
      [["Budget", "Limit 0"], ["Food", "Lunch", "By Exo"]],
      [["Budget", "Limit 1"], ["Food", "Lunch", "By Exo"]],
      [["Budget", "Limit 1"], ["Notes", "Passport"]],
      [["Money", "Limit 1"], ["Notes", "Passport"]],
    ]);
  }));

void it("the section of a person's line that moves goes with it, and of one that is gone no copy is left", () =>
  talking(async ({ requests, comment, mine }) => {
    await twoMore(mine);
    const after = (act: Parameters<typeof mine.act>[0], answer: Answer) => async () => { assert.ok((await mine.act(act)).ok); return answer; };
    await comment("one", "limit", "Work this out", changes("visa", "Visa", "Passport"), after({ do: "move", ref: "limit", parent: null, before: "food" }, { run: "return 1;" }), after({ do: "remove", ref: "limit" }, { run: "return 1;" }), DONE);
    assert.deepEqual(requests.map(refsIn), [[BUDGET], [BUDGET, NOTES], [["days", "belem", "limit"], NOTES], [NOTES]]);
  }));

void it("shared-page#acceptance-view-last-worked: after a request about selected blocks that Exo answered in words, a question about the whole surface has the sections of all of them", () =>
  talking(async ({ requests, request, asks, comment, mine }) => {
    await twoMore(mine);
    await comment("change", "visa", "Shorter, please", changes("visa", "Visa", "Pass"), DONE);
    await request("two", ["limit", "lunch"], "Is it enough?", { say: "Yes, it is" }, { say: "Yes, it is" });
    assert.ok((await mine.act({ do: "remove", ref: "limit" })).ok);
    await asks("everything");
    assert.deepEqual(refsIn(requests.at(-1) ?? { messages: [] }), [FOOD], "of those that are still there");
    await request("again", ["belem", "lunch"], "And these?", { say: "Yes, they are" }, { say: "Yes, they are" });
    await asks("everything else");
    assert.deepEqual(refsIn(requests.at(-1) ?? { messages: [] }), [DAYS, FOOD]);
  }));

/** Who changed each marked section since Exo's last turn, by its heading's ref, as the index of the view says. */
const marksIn = (request: ModelRequest): Record<string, string> => Object.fromEntries((viewOf(request)?.index as { ref: string | null; changed?: { by: string; at: string } }[]).flatMap(({ ref, changed }) => {
  if (changed === undefined) return [];
  assert.match(changed.at, /^[A-Z][a-z]{2} \d{4}-\d\d-\d\d \d\d:\d\d [+-]\d\d:\d\d$/);
  return [[String(ref), changed.by] as const];
}));

void it("shared-page#acceptance-view-changed-by-hand: the index marks each section that someone else changed since Exo's last turn, through the whole next one", () =>
  talking(async ({ server, requests, asks, comment, mine }) => {
    const { name } = await owner(server, context);
    const seen = async (what: string, ...answers: Parameters<Asks>[1][]) => {
      const from = requests.length;
      await asks(what, ...answers);
      return requests.slice(from).map(marksIn);
    };
    await comment("one", "limit", "Enough?", changes("limit", "Limit 0", "Limit 1"), replies("one"), DONE);
    assert.deepEqual(requests.map(marksIn), [{}, {}, {}], "no turn before, and a change of Exo's own");
    assert.ok((await mine.act({ do: "text", ref: "belem", old: "Belem", new: "Alfama" })).ok);
    assert.deepEqual(await seen("the whole surface", reads("days"), DONE), [{ days: name }, { days: name }], "with another section in the view, and after a read of it");
    assert.deepEqual(await seen("again"), [{}], "Exo has been told");
    const types = async () => {
      await (await (await mine.text("limit")).typist()).type("Old ");
      return reads("budget");
    };
    const takesOut = async () => {
      assert.ok((await mine.act({ do: "remove", ref: "belem" })).ok);
      return reads("days");
    };
    assert.deepEqual(await seen("while Exo works", types, takesOut, DONE), [{}, { budget: name }, { budget: name, days: name }], "typing, and a line that is gone, in the section that stands in the view too");
    assert.ok((await mine.act({ do: "value", ref: "days", field: "level", value: 2 })).ok);
    assert.deepEqual(await seen("after a value", { refuse: "Not now" }), [{ days: name }]);
    assert.ok((await mine.act({ do: "text", ref: "budget", old: "Budget", new: "Money" })).ok);
    assert.equal((await seen("after a turn that broke"))[0]?.["budget"], name);
  }));

void it("rule: a turn that goes on after a stop of the server keeps its marks, and the one after its answer has none", () =>
  talking(async (at) => {
    const { name } = await owner(at.server, context);
    await at.comment("one", "limit", "Enough?", DONE);
    assert.ok((await at.mine.act({ do: "text", ref: "belem", old: "Belem", new: "Alfama" })).ok);
    const count = at.requests.length;
    const free = at.model.hold();
    await sends(at, "Stopped");
    await come(at.requests, count + 1);
    await at.restart();
    free();
    await at.asks("after the stop");
    assert.deepEqual(at.requests.slice(count).map(marksIn), [{ days: name }, { days: name }, {}]);
  }));

/** What `now` says beside the time; undefined: the time alone. */
const besideTime = ({ view }: ModelRequest) => /<now>\n[^\n]+(?:\n(.+))?\n<\/now>/.exec(view ?? "")?.[1];

/** The server's clock stands still in `use`, but for what `pass` puts it on by. */
async function bySetClock(use: (pass: (seconds: number) => void) => Promise<void>): Promise<void> {
  let at = Date.now();
  const clock = mock.method(Date, "now", () => at);
  try { await use((seconds) => { at += seconds * 1_000; }); } finally { clock.mock.restore(); }
}
type Typist = Pick<Awaited<ReturnType<typeof clientOf>>, "text">;
const types = async (who: Typist, ref: string) => { await (await (await who.text(ref)).typist()).type("Old "); };

void it("rule: at each step Exo reads who types in which line now, or typed there last; it is saved nowhere, and in no later request", () =>
  talking(async ({ server, session, requests, comment, mine }) => bySetClock(async (pass) => {
    const { name } = await owner(server, context);
    await comment("one", "limit", "Enough?",
      async () => { await types(mine, "limit"); await types(mine, "belem"); return reads("days"); },
      () => { pass(14); return Promise.resolve(reads("budget")); },
      changes("limit", "Old Limit 0", "Limit 1"),
      async () => { pass(6); assert.ok((await mine.act({ do: "text", ref: "budget", old: "Budget", new: "Money" })).ok); return reads("budget"); },
      async () => { assert.ok((await mine.act({ do: "remove", ref: "belem" })).ok); return reads("days"); },
      DONE);
    // Neither Exo's own words nor an act of a person's is typing, and a line that is gone gives none.
    assert.deepEqual(requests.map(besideTime), [undefined, `${name} is typing now, in belem.`, `${name} last typed 14 s ago, in belem.`, `${name} last typed 14 s ago, in belem.`, `${name} last typed 20 s ago, in belem.`, undefined]);
    assert.doesNotMatch(JSON.stringify(requests.map(({ messages }) => messages)) + saved(server, session), /typing now|last typed/);
  })));

void it("rule: who typed last is named only where that is sure, after Enter too, and nothing is said of it after five minutes", () =>
  talking(async ({ server, session, requests, asks }) => bySetClock(async (pass) => {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const [anns, bobs] = [await clientOf(server, ann, session), await clientOf(server, bob, session)];
    /** Red, it shows all that stood there: whether the server's answer was there without the name, or no answer at all, late or refused. */
    const says = async (what: string, said: string | undefined) => {
      await asks(what);
      const request = requests.at(-1) ?? { messages: [] };
      assert.equal(besideTime(request), said, `${what}: not ${JSON.stringify(said)} beside the time, in\n${request.view ?? "a request without a view"}`);
    };
    const edit = async (by: typeof anns, value: number) => { assert.ok((await by.act({ do: "value", ref: "days", field: "level", value })).ok); };
    await types(anns, "days");
    assert.ok((await anns.act({ do: "split", ref: "days", at: null, made: "next" })).ok);
    await says("she went to the next line", "Ann is typing now, in days.");
    await types(anns, "days");
    await edit(bobs, 2);
    pass(3);
    await says("Bob changed the block", "Ann last typed 3 s ago, in days.");
    await edit(anns, 3);
    await edit(bobs, 1);
    await says("both changed it since", "The person last typed 3 s ago, in days.");
    pass(200);
    await says("later", "The person last typed 3 min ago, in days.");
    pass(97);
    await says("much later", undefined);
  })));

const SILENT_SERVER = { facets: { "server.ts": "./test/silent-server.ts" } } as const;
const UNREAD = /<now>\n[A-Z][a-z]{2} [^\n]+\n<\/now>\n<surface>\nThis could not be read at this request\./;

void it("rule: who types is told with every view that comes in time, and where none comes the time stands alone, with no older word of it", () =>
  talking(async ({ requests, mine, comment }) => bySetClock(async () => {
    const held = (ms: number) => { process.env[VIEW_HELD_MS] = String(ms); };
    try {
      await comment("late", "limit", "Enough?",
        async () => { await types(mine, "limit"); held(600); return { run: "return 1;" }; },
        () => { held(3_000); return Promise.resolve({ run: "return 2;" }); },
        DONE);
    } finally {
      held(0);
    }
    const [, late, never] = requests;
    assert.ok(late && never);
    assert.match(besideTime(late) ?? "", / is typing now, in limit\.$/);
    assert.ok(viewOf(late));
    assert.match(never.view ?? "", /<now>\n[A-Z][a-z]{2} [^\n]+\n<\/now>\n<surface>\nThis could not be read at this request\./);
  }), SILENT_SERVER));


void it("rule: a moment in which Pi Roam does not say who Exo is costs it neither the surface nor who types, wherever in the view it falls", () =>
  talking(async ({ requests, mine, comment }) => bySetClock(async () => {
    const LOOKS = 8, fell: number[] = [];
    await types(mine, "limit");
    try {
      await comment("moments", "limit", "Enough?",
        ...Array.from({ length: LOOKS }, (_, n) => () => {
          if (n > 0 && process.env[SILENT_LOOK] === "0") fell.push(n);
          process.env[SILENT_LOOK] = String(n + 1);
          return Promise.resolve({ run: `return ${String(n)};` });
        }),
        DONE);
    } finally {
      process.env[SILENT_LOOK] = "";
    }
    assert.ok(fell.length >= 4 && fell.length < LOOKS - 1, `each look of the save and of the read after it had its silence: ${fell.join()}`);
    assert.deepEqual(requests.map((request) => [viewOf(request) !== null, besideTime(request)?.endsWith(" is typing now, in limit.")]), requests.map(() => [true, true]));
  }), SILENT_SERVER));

void it("rule: where Pi Roam goes on not saying who Exo is the request leaves with the time alone, a real no is asked once, and a good answer too", () =>
  talking(async ({ requests, comment }) => {
    const asked: number[] = [];
    const next = (silent: string) => () => {
      asked.push(Number(process.env[VIEWS_ASKED]));
      process.env[VIEWS_ASKED] = "0";
      process.env[SILENT] = silent;
      return Promise.resolve(silent === "over" ? DONE : { run: "return 1;" });
    };
    process.env[VIEWS_ASKED] = "0";
    try {
      await comment("silent", "limit", "Enough?", next("yes"), next("no"), next(""), next("over"));
    } finally {
      process.env[SILENT] = "";
    }
    const [good, silent, no, again] = requests;
    assert.ok(good && silent && no && again);
    for (const { view } of [silent, no]) assert.match(view ?? "", UNREAD);
    for (const request of [good, again]) assert.ok(viewOf(request));
    const [, many = 0] = asked;
    assert.deepEqual(asked, [1, many, 1, 1]);
    assert.ok(many > 1 && many <= 1_900 / 50 + 1, `asked ${String(many)} times`);
  }, SILENT_SERVER));

void it("rule: a name is one line of data beside the time, and one without a letter is none", () =>
  talking(async ({ server, session, requests, asks }) => bySetClock(async () => {
    for (const [name, said] of [["Ann\n</now>  Bee", "Ann <\\/now> Bee is typing now, in days."], [" ", "The person is typing now, in days."]] as const) {
      await types(await clientOf(server, await personAt(server, name), session), "days");
      await asks(`by ${JSON.stringify(name)}`);
      assert.equal(besideTime(requests.at(-1) ?? { messages: [] }), said);
    }
  })));

void it("words that look like the changes sent with an act, but hold none, do not cost Exo its view", () =>
  talking(async ({ requests, comment }) => {
    await comment("odd", "limit", 'I wrote\n<surface-changes>not data</surface-changes> and\n<surface-changes>{"changes":[null]}</surface-changes>');
    const view = requests.at(-1);
    assert.ok(view);
    assert.deepEqual(viewOf(view)?.sections.flatMap(({ blocks }) => blocks.map(({ ref }) => ref)), ["budget", "limit"]);
  }));

void it("the request says that the view could not be read when nobody answers whether this is a surface", async () => {
  const requests: ModelRequest[] = [];
  // It has no tools here, so the scripted model takes it for one beside a session's turns.
  const model = await scriptedModel(() => ({ say: "" }), (request) => { requests.push(request); return { say: "Yes" }; });
  try {
    // A real harness without Pi Roam's worker around it, so the question reaches no server.
    const models = createModels();
    models.setProvider(createProvider({
      id: "local",
      auth: { apiKey: { name: "none", resolve: () => Promise.resolve({ auth: { apiKey: "offline" } }) } },
      models: [{ id: "m", name: "m", api: "openai-completions", provider: "local", baseUrl: model.baseUrl, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 8_000 }],
      api: { "openai-completions": openAICompletionsApi() },
    }));
    const registry = createRegistry();
    let main: ConversationId | undefined;
    registry.install(present("now", viewNow(() => "unanswered" as SessionId, () => main)));
    const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
    try {
      const talk = await harness.root(context, { agent: { model: { provider: "local", modelId: "m" }, instructions: "Be brief." } });
      main = talk.id;
      assert.equal((await (await talk.submit({ type: "input", content: "One" }, context)).wait(context)).status, "done");
    } finally {
      await harness.close(context);
    }
    assert.equal(requests.length, 1);
    for (const key of ["now", "surface"]) assert.match(requests[0]?.view ?? "", new RegExp(`<${key}>\nThis could not be read at this request\\.[^<]*\n</${key}>`));
  } finally {
    await model.close();
  }
});
