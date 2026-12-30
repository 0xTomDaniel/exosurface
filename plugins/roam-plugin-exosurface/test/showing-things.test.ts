// What Exo is told of showing things, read from what the model receives: shared-page#acceptance-answer-timeline, how to choose a
// form, in every request of a surface's; #acceptance-topic-heading, that a new topic gets a section; and #acceptance-answer-renewed,
// `insert` with every form there is, each of which it takes.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, uuidv7, withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationId } from "@earendil-works/pi-roam/v1/worker";
import { mainOf, startSession, TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { type Answer, type ModelRequest, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { NewBlock } from "../exo-blocks.ts";
import { showingThings } from "../presenting.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, startServer } from "./support.ts";
import { send } from "./support/naming.ts";
import { copyStoppingBefore, startRoam } from "./support/roam-window.ts";

const HELP = "Look at it with me.";
let server: TestServer;
let model: ScriptedModel;
let tom: PagePerson;
/** What Exo does next, a request each; then it ends its turn. */
const next: string[] = [];
const answers = ({ messages }: ModelRequest): Answer => {
  const last = messages.at(-1);
  if (last?.role === "user" && wordsOf(last).includes(HELP) && !wordsOf(last).includes("surface-act")) return { say: "Seen." };
  const run = next.shift();
  return run === undefined ? { say: "" } : { run };
};
before(async () => {
  model = await scriptedModel(answers);
  server = await startServer();
  tom = await owner(server, context);
});
after(async () => { await server.close(context); await model.close(); });

/** The requests that come of `does`, once there are `count`. */
async function requestsOf(count: number, does: () => Promise<unknown>) {
  const from = model.requests.length;
  await does();
  await limited(`${String(count)} requests`, async () => { while (model.requests.length < from + count) await new Promise((done) => setTimeout(done, 20)); });
  return model.requests.slice(from);
}
/** What a request holds beside what the person said. */
const instructed = ({ messages }: ModelRequest) => messages.filter(({ role }) => role !== "user").map(wordsOf).join("\n");
const ask = (session: SessionId) => send(server, tom, session, "request", "Show me.");
const surface = async () => {
  const session = await startSession(server, tom, model);
  assert.ok((await (await clientOf(server, exoOf(session), session)).act(insert("line", plain, { "": "A line" }))).ok);
  return session;
};
/** How often a request tells how to show things. */
const told = (request: ModelRequest) => instructed(request).split("<showing-things>").length - 1;

void it("shared-page#acceptance-answer-timeline: every request of a surface's Exo tells once how to choose a form; a helper's and those of a session without a surface do not", async () => {
  const session = await surface();
  next.push(`return await tools.pi__subagents__tools__spawn({ name: "helper", task: ${JSON.stringify(HELP)}, once: true });`);
  const requests = await requestsOf(3, () => ask(session));
  const helpers = (request: ModelRequest) => !request.messages.some((message) => wordsOf(message).includes("surface-act"));
  assert.deepEqual([requests.filter(helpers).map(told), requests.filter((one) => !helpers(one)).map(told).slice(0, 2)], [[0], [1, 1]]);
  assert.deepEqual((await requestsOf(1, () => ask(session))).map(told), [1], "in a later turn too, and not again");
  server = await server.restart(context);
  assert.deepEqual((await requestsOf(1, () => ask(session))).map(told), [1], "a new worker's first request");
  const chat = await startSession(server, tom, model);
  const client = await server.client(tom, context);
  const [first] = await requestsOf(1, () => client.root(async (ctx) => { await withTicks(await mainOf(chat, ctx), "send")?.submit({ parts: ["Hello."], whenBusy: "followUp", requestId: uuidv7() }, ctx); }, context));
  assert.equal(first && told(first), 0);
});

void it("shared-page#acceptance-topic-heading: a surface's first request tells Exo to give a new topic a section of its own without asking, and to put what follows up on a topic into its section", async () => {
  const session = await surface();
  const [first] = await requestsOf(1, () => ask(session));
  assert.match(first === undefined ? "" : instructed(first), /new topic gets a section of its own[^.]*without asking[^.]*follows up on a topic goes into its section/);
});

void it("rule: a session is told while the server never said whether it is a surface, and one it said is none is not, however slow a later answer", async () => {
  const asks = "return found.some(";
  const copy = await copyStoppingBefore("home/stays/server.ts", asks);
  const silent = await startRoam({ plugin: copy.dir });
  try {
    const who = await owner(silent, context);
    const chat = await startSession(silent, who, model);
    const client = await silent.client(who, context);
    const say = (words: string) => requestsOf(1, () => client.root(async (ctx) => { await withTicks(await mainOf(chat, ctx), "send")?.submit({ parts: [words], whenBusy: "followUp", requestId: uuidv7() }, ctx); }, context));
    const heard = [(await say("One.")).map(told)];
    copy.goOn();
    heard.push((await say("Two.")).map(told));
    copy.stopAt(undefined, asks);
    heard.push((await say("Three.")).map(told));
    assert.deepEqual(heard, [[1], [0], [0]]);
  } finally {
    copy.goOn();
    await silent.close(context);
    await copy.remove();
  }
});

void it("rule: a request cancelled while the server is asked stays cancelled", async () => {
  const main = 1 as ConversationId; // Cast: any id does, as the section only compares it.
  const cancel = new AbortController();
  const asked = () => { cancel.abort(new Error("cancelled")); return Promise.reject(new Error("no answer")); };
  const [section] = showingThings(asked, () => Promise.resolve(main)).sections ?? [];
  assert.ok(section !== undefined);
  // Cast: of a request the section reads its conversation alone.
  const request = { conversationId: main } as Parameters<typeof section.render>[0];
  await assert.rejects(async () => section.render(request, withAbortSignal(cancel.signal, context)), /no answer/);
});

type Value<Type extends NewBlock["type"]> = Extract<NewBlock, { type: Type }>["value"];
const all: NewBlock[] = [];
const add = (type: NewBlock["type"], value: unknown, slots: readonly string[], parent: string | null = null) => {
  const ref = `b${String(all.length)}`;
  // Cast: a type and its value are given side by side below.
  all.push({ ref, type, value, words: Object.fromEntries(slots.map((slot) => [slot, slot === "source" ? "graph LR; a-->b" : "x"])), parent } as NewBlock);
  return ref;
};
const text = (value: Value<"text">, ...slots: string[]) => add("text", value, ["", ...slots]);
const input = (value: Value<"input">, ...slots: string[]) => add("input", value, ["", ...slots]);

/** Every value of every setting, as editor/blocks.ts has them, in blocks that hold what they may. */
function everyValue(): readonly NewBlock[] {
  for (const as of ["plain", "caption", "bullet"] as const) text({ as });
  for (const level of [1, 2, 3, 4, 5] as const) text({ as: "heading", level });
  text({ as: "callout" });
  for (const tone of ["note", "decision", "caution", "good"] as const) text({ as: "callout", tone, titled: true }, "title");
  const columns = add("group", { as: "columns" }, []);
  // One column alone is none: its page would take the columns away.
  add("group", { as: "stack" }, [""], columns);
  add("group", { as: "stack" }, [""], columns);
  add("group", { as: "tab" }, [""], add("group", { as: "tabs" }, []));
  add("group", { as: "divider" }, []);
  for (const as of ["stack", "card"] as const) add("group", { as, example: true }, [""]);
  add("group", { as: "toggle", open: false }, [""]);
  add("group", { as: "toggle", open: true, summarized: true, example: true }, ["", "summary"]);
  const fields = (["words", "time", "state", "number", "goal"] as const).map((holds) => ({ id: `f-${holds}`, holds }));
  for (const show of ["timeline", "table", "bars", "line", "fills"] as const) {
    const items = add("items", { show, fields, max: 10, highlight: "names" }, ["", "names", ...fields.map(({ id }) => `field:${id}`)]);
    for (const state of ["done", "now", "next", "later", "blocked"] as const)
      add("item", { fields: { "f-time": { time: "9:00" }, "f-state": { state }, "f-number": { number: 2, unit: "kg", as: "2.0" }, "f-goal": { words: "about 4" } } }, ["", "cell:f-words"], items);
    for (const tone of ["neutral", "accent", "good", "caution", "risk"] as const) add("item", { fields: {}, tone }, ["", "cell:f-words"], items);
  }
  input({ holds: "check", value: true });
  input({ holds: "words", long: true }, "value");
  input({ holds: "time", value: "14:00" });
  input({ holds: "time", value: "" });
  input({ holds: "number", value: null, unit: "" });
  const number = input({ holds: "number", value: 3, unit: "$", as: "3.00", slider: { min: 0, max: 9 } });
  const choice = input({ holds: "choice", many: true, picked: [`b${String(all.length + 1)}`], chips: true });
  add("option", { sends: "one" }, [""], choice);
  for (const look of ["default", "primary", "borderless"] as const) add("button", { action: "go", sends: [number], look }, [""]);
  add("diagram", {}, ["", "source"]);
  return all;
}
/** Every fixed value in `schema`. */
const fixed = (schema: unknown): unknown[] =>
  typeof schema !== "object" || schema === null ? [] : Object.entries(schema as Record<string, unknown>).flatMap(([key, held]) => (key === "const" ? [held] : key === "enum" ? (held as unknown[]) : fixed(held)));
const valuesIn = (held: unknown): unknown[] => (typeof held === "object" && held !== null ? Object.values(held as Record<string, unknown>).flatMap(valuesIn) : [held]);

void it("shared-page#acceptance-answer-renewed: `insert` names every form with every value and slot, whole, and takes each of them", async () => {
  const session = await surface();
  const blocks = everyValue();
  next.push(`return await api("insert")`, `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: ${JSON.stringify(blocks)} });`);
  const last = (await requestsOf(3, () => ask(session))).at(-1)?.messages.map(wordsOf) ?? [];
  const { blocks: there } = await (await clientOf(server, exoOf(session), session)).read();
  assert.equal(there.length, blocks.length + 1, last.at(-1));
  const api = last.find((words) => words.includes("Puts new blocks on the surface")) ?? "";
  assert.doesNotMatch(api, /…/, "nothing cut");
  const taken = new Set(blocks.flatMap(valuesIn)), named = new Set(fixed(NewBlock));
  assert.ok(named.size > 40, String(named.size));
  assert.deepEqual([...named].filter((value) => !taken.has(value)), [], "named, and tried above");
  for (const value of named) assert.ok(api.includes(JSON.stringify(value)), String(value));
  for (const slot of new Set(blocks.flatMap(({ words }) => Object.keys(words)))) assert.ok(api.includes(`"${slot.replace(/:.*/, ":<id>")}"`), slot);
});
