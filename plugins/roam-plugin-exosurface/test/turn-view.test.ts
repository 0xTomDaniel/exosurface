// #740: the surface as it stands goes with each request to the model and is saved nowhere. Read from the requests a scripted model
// got from a real session, and from what the session's worker and the server saved.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { globSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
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
import { clientOf, startServer } from "./support.ts";

const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;
/** Stands in a block that no act names, and in no index. */
const MARK = "MARKWORDS";
interface View { readonly revision: number; readonly sections: readonly { readonly blocks: readonly { readonly ref: string; readonly words: Readonly<Record<string, string>> }[] }[]; readonly index: readonly unknown[] }
const viewOf = ({ view }: ModelRequest) => dataIn(view ?? "", "surface") as View | null;

/** All that is saved of the talk: every entry of the session's worker and every act's row. */
function saved(server: TestServer, session: SessionId): string {
  const read = (file: string, sql: string) => { const store = new DatabaseSync(file, { readOnly: true }); try { return JSON.stringify(store.prepare(sql).all()); } finally { store.close(); } };
  const own = globSync(join(server.dataDir, "workers", "*", "store.sqlite"));
  assert.equal(own.length, 1, session);
  return own.map((file) => read(file, `select record from "pi.harness.durable:entries"`)).join() + read(join(server.dataDir, "server", "store.sqlite"), `select * from "exosurface.surfaces.surface-store:exosurface.surfaces.dispatches"`);
}

type Says = (cause: string, block: string, text: string, ...answers: (Answer | (() => Promise<Answer>))[]) => Promise<void>;
type Asks = (cause: string, about: string[], text: string, ...answers: (Answer | (() => Promise<Answer>))[]) => Promise<void>;
async function talking(use: (at: { server: TestServer; session: SessionId; requests: readonly ModelRequest[]; model: ScriptedModel; comment: Says; request: Asks; mine: Awaited<ReturnType<typeof clientOf>> }) => Promise<void>) {
  const next: (Answer | (() => Promise<Answer>))[] = [];
  const model = await scriptedModel(() => { const one = next.shift() ?? { say: "" }; return typeof one === "function" ? one() : one; });
  try {
    const server = await startServer();
    try {
      const tom = await owner(server, context);
      const session = await startSession(server, tom, model);
      const mine = await clientOf(server, tom, session);
      assert.ok((await mine.act(insert("budget", heading, { "": "Budget" }), insert("limit", plain, { "": "Limit 0" }), insert("days", heading, { "": "Days" }), insert("belem", plain, { "": `Belem ${MARK}` }))).ok);
      const host = await server.client(tom, context);
      const { comment, request } = await host.get(SurfaceActs, { session }, context);
      const { exo } = await host.get(SurfaceReport, { session }, context);
      const says: Says = async (cause, block, text, ...answers) => {
        next.push(...answers);
        assert.deepEqual(await comment({ page: "a page", cause, message: cause, text, on: { block, thread: cause } }, context), { ok: true });
      };
      const over = (cause: string) => until(exo, ({ working, causes }) => !working && causes.some((one) => one.cause === cause && one.ended !== undefined), within(cause, context));
      await use({ server, session, requests: model.requests, model, mine, comment: async (cause, ...rest) => {
        await says(cause, ...rest);
        await over(cause);
      }, request: async (cause, about, text, ...answers) => {
        next.push(...answers);
        assert.deepEqual(await request({ page: "a page", cause, text, ref: null, about }, context), { ok: true });
        await over(cause);
      } });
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
    const kept = saved(server, session);
    assert.match(kept, /About three/);
    assert.doesNotMatch(kept, new RegExp(`${MARK}|surface-start|<surface>|<now>|\\\\"index\\\\"`));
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
