// shared-page#acceptance-removed, #acceptance-moved, #acceptance-request-goes and #acceptance-keep-value, up to the screen: Exo
// removes, moves and sets a value with its own tools in a turn a person asked for, is refused where it must be, and says which act
// a change answers. On Pi Roam's offline test server with the plugin's own server.ts and worker; only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { dataIn, startSession, TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { StoreObject } from "../surface-store.ts";
import { insert, plain } from "./every-kind.ts";
import { storedAct, storedRows } from "./stored.ts";
import { clientOf, personAt, startServer } from "./support.ts";

let exo: Script = () => ({ say: "" });
let model: ScriptedModel;
let server: TestServer;
before(async () => {
  model = await scriptedModel((request) => exo(request));
  server = await startServer();
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 1 } };
const time = (value: string): BlockBody => ({ type: "input", text: true, value: { holds: "time", value } });
/** One script Exo runs in its turn. */
type Step = () => string | Promise<string>;
/** Exo calls `tool`, and gives back why not when it is refused. `asked` is source, so that it can name what the script read. */
const call = (tool: string, asked: string) =>
  `await tools.${TOOLS}__${tool}(${asked}).catch((error) => ({ refused: String(error.message) }))`;

/** A surface with two sections, the person who drew it, and Exo to ask. */
async function trip(name: string) {
  const person = await personAt(server, name);
  const session = await startSession(server, await owner(server, context), model);
  const page = await clientOf(server, person, session);
  assert.ok((await page.act(
    insert("day", heading, { "": "Monday" }), insert("museum", plain, { "": "Museum" }), insert("wish", plain, { "": "Exo, add a tram" }), insert("lunch", time("13:00"), { "": "Lunch" }),
    insert("later", heading, { "": "Later" }), insert("castle", plain, { "": "Castle" }),
  )).ok);
  const actsOf = async () => (await server.client(person, context)).get(SurfaceActs, { session }, context);
  /** The person asks under `cause`; Exo runs `steps`, one after the other. Gives what each gave back, once the act has ended. */
  const during = async (cause: string, act: () => Promise<unknown>, steps: readonly Step[]) => {
    const [left, gave] = [[...steps], [] as string[]];
    exo = async ({ messages }) => {
      const last = messages.at(-1);
      if (last?.role === "tool") gave.push(wordsOf(last));
      const next = left.shift();
      return next === undefined ? { say: "" } : { run: await next() };
    };
    assert.deepEqual(await act(), { ok: true });
    await ended(session, cause);
    return gave;
  };
  return {
    person, session, page, actsOf,
    ask: async (cause: string, ...steps: Step[]) => {
      const { request } = await actsOf();
      return during(cause, () => request({ cause, page: "a page", text: "Please do.", ref: "day" }, context), steps);
    },
    /** A comment on `block`, which Exo leaves without an answer. */
    comment: async (cause: string, block: string) => {
      const { comment } = await actsOf();
      await during(cause, () => comment({ cause, page: "a page", message: `m-${cause}`, text: "Too long?", on: { block, thread: `t-${cause}` } }, context), []);
    },
  };
}
const ended = (session: SessionId, cause: string) => limited(`the end of ${cause}`, async () => {
  while (typeof storedAct(server.dataDir, session, cause)?.["endedAt"] !== "number") await new Promise((done) => setTimeout(done, 20));
});
const comments = (session: SessionId) => server.host.root(async (ctx) =>
  (await (await ctx.get(StoreObject, {})).threadMessages.of.page({ session }, 20, ctx)).items.map(({ thread, block, text }) => ({ thread, block, text })), context);
/** What two pages show, which is the same. */
async function onTwoPages(who: PagePerson, session: SessionId) {
  const [one, two] = [await clientOf(server, who, session, context, "a page", true), await clientOf(server, await personAt(server, "Another"), session, context, "another page")];
  const shown = await one.read();
  assert.deepEqual(await two.read(), shown);
  return shown.blocks;
}
const refs = (blocks: readonly { readonly ref: string }[]) => blocks.map(({ ref }) => ref);

void it("acceptance-removed: Exo removes a line; it is gone on two pages and after a restart, the removed list names Exo and the act, and Put back brings it with its words and comments", async () => {
  const { person, session, page, ask, comment } = await trip("Ann");
  await comment("said", "museum");
  const said = await comments(session);
  assert.equal(said.length, 1);
  const [was] = (await page.read()).blocks.filter(({ ref }) => ref === "museum");
  const [gave = ""] = await ask("away", () => `const { revision } = await tools.${TOOLS}__read({ ref: "museum" }); return ${call("remove", `{ revision, refs: ["museum"] }`)};`);
  assert.match(gave, /"revision":\s*2/);
  const without = ["day", "wish", "lunch", "later", "castle"];
  assert.deepEqual(refs(await onTwoPages(person, session)), without);
  server = await server.restart(context);
  assert.deepEqual(refs(await onTwoPages(person, session)), without);
  const again = await clientOf(server, person, session);
  const [removed, ...more] = await again.removed();
  assert.deepEqual([removed?.ref, removed?.words, removed?.by, removed?.cause, more], ["museum", { "": "Museum" }, { kind: "exo", session }, "away", []]);
  const { rounds, blocks } = await again.round();
  assert.deepEqual([rounds.length, blocks.map(({ ref, after }) => [ref, after])], [1, [["museum", null]]]);
  assert.ok((await again.act({ do: "putBack", ref: "museum" })).ok);
  const now = await onTwoPages(person, session);
  assert.deepEqual(refs(now), ["day", "museum", "wish", "lunch", "later", "castle"]);
  assert.deepEqual([now[1]?.words, now[1]?.author], [was?.words, was?.author]);
  assert.deepEqual(await comments(session), said);
});

void it("acceptance-moved: Exo moves a line to another section as one move; its ref, words and comments stay, on two pages and after a restart", async () => {
  const { person, session, page, ask, comment } = await trip("Ben");
  await comment("said", "museum");
  const said = await comments(session);
  const [gave = ""] = await ask("over", () => `const { revision } = await tools.${TOOLS}__read({ ref: "museum" }); return ${call("move", `{ revision, moves: [{ ref: "museum", before: "castle" }] }`)};`);
  assert.match(gave, /"revision":\s*2/);
  const shown = async () => (await onTwoPages(person, session)).map(({ ref, words, moves }) => [ref, words[""], moves.map(({ by }) => by.kind)]);
  const moved = [["day", "Monday", []], ["wish", "Exo, add a tram", []], ["lunch", "Lunch", []], ["later", "Later", []], ["museum", "Museum", ["exo"]], ["castle", "Castle", []]];
  assert.deepEqual(await shown(), moved);
  assert.deepEqual(await page.removed(), [], "it was never away");
  assert.deepEqual((await page.round()).blocks.map(({ ref, moved }) => [ref, moved]), [["museum", true]]);
  server = await server.restart(context);
  assert.deepEqual(await shown(), moved);
  assert.deepEqual(await comments(session), said);
});

void it("acceptance-request-goes: Exo does what a line asks for and removes that line, in one round", async () => {
  const { person, session, page, ask } = await trip("Cleo");
  await ask("wished", () => `const start = await tools.${TOOLS}__read({ ref: "wish" });
const { revision } = await tools.${TOOLS}__insert({ revision: start.revision, blocks: [{ ref: "tram", type: "text", value: { as: "plain" }, words: { "": "Tram at ten" }, before: "wish" }] });
return ${call("remove", `{ revision, refs: ["wish"] }`)};`);
  assert.deepEqual(refs(await onTwoPages(person, session)), ["day", "museum", "tram", "lunch", "later", "castle"]);
  const { rounds, blocks } = await page.round();
  assert.deepEqual([rounds.length, blocks.map(({ ref, before, after }) => [ref, before?.words[""] ?? null, after?.words[""] ?? null])], [1, [["tram", null, "Tram at ten"], ["wish", "Exo, add a tram", null]]]);
  assert.deepEqual((await page.removed()).map(({ ref, by, cause }) => [ref, by.kind, cause]), [["wish", "exo", "wished"]]);
});

void it("acceptance-keep-value: Exo moves a kept time by an hour; its words stay and it is still kept, on two pages and after a restart", async () => {
  const { person, session, page, ask } = await trip("Dora");
  assert.ok((await page.act({ do: "keep", ref: "lunch", keep: "words" })).ok);
  const [gave = ""] = await ask("an hour on", () => `const { revision } = await tools.${TOOLS}__read({ ref: "lunch" }); return ${call("value", `{ revision, edits: [{ ref: "lunch", field: "value", value: "14:00" }] }`)};`);
  assert.match(gave, /"revision":\s*3/);
  const shown = async () => (await onTwoPages(person, session)).flatMap(({ ref, words, value, keep, changedBy }) => (ref === "lunch" ? [[words, value, keep?.what, keep?.by.kind, changedBy.kind]] : []));
  const changed = [[{ "": "Lunch" }, { holds: "time", value: "14:00" }, "words", "person", "exo"]];
  assert.deepEqual(await shown(), changed);
  server = await server.restart(context);
  assert.deepEqual(await shown(), changed);
});

void it("rule: a block that is kept, gone, or changed by someone since Exo read it is not removed, moved or given a value, nor is any other in the same change; Exo is told why", async () => {
  const { page, ask } = await trip("Emil");
  assert.ok((await page.act(insert("fee", time("09:00"), { "": "Opens" }), insert("old", time("08:00"), { "": "Breakfast" }), insert("walk", plain, { "": "Walk" }))).ok);
  assert.ok((await page.act({ do: "keep", ref: "castle", keep: "words" }, { do: "keep", ref: "fee", keep: "value" })).ok);
  let before: Awaited<ReturnType<typeof page.read>> | undefined;
  const changes = (revision: string, ref: { readonly remove: string; readonly move: string; readonly value: string }) => `[
${call("remove", `{ revision: ${revision}, refs: ["wish", "${ref.remove}"] }`)},
${call("move", `{ revision: ${revision}, moves: [{ ref: "wish" }, { ref: "${ref.move}", before: "day" }] }`)},
${call("value", `{ revision: ${revision}, edits: [{ ref: "old", field: "value", value: "07:00" }, { ref: "${ref.value}", field: "value", value: "10:00" }] }`)}]`;
  const [, told = ""] = await ask("refused",
    // Exo has read, and then changes another block: what it is told there must not count as having read the rest.
    () => `const { revision } = await tools.${TOOLS}__read({}); return { revision };`,
    async () => {
      assert.deepEqual(await (await (await page.text("museum")).typist()).type("The "), { kind: "applied" });
      assert.ok((await page.act({ do: "move", ref: "walk", parent: null, before: "day" }, { do: "value", ref: "lunch", field: "value", value: "12:00" })).ok);
      return `const { revision } = await tools.${TOOLS}__insert({ revision: 3, blocks: [{ ref: "mine", type: "text", value: { as: "plain" }, words: { "": "Mine" } }] });
return { kept: ${changes("revision", { remove: "castle", move: "castle", value: "fee" })}, gone: ${changes("revision", { remove: "never", move: "never", value: "never" })}, since: ${changes("revision", { remove: "museum", move: "walk", value: "lunch" })} };`;
    },
    async () => { before = await page.read(); return "return null;"; });
  const answers = JSON.parse(/\{[\s\S]*\}/.exec(told)?.[0] ?? "{}") as Record<string, { refused?: string }[]>;
  const says = (of: string) => (answers[of] ?? []).map(({ refused }) => refused ?? "taken");
  const each = (of: string, ...expected: readonly RegExp[]) => { for (const [n, one] of expected.entries()) assert.match(says(of)[n] ?? "", one, `${of} ${String(n)}`); };
  const kept = /The block castle is kept: only a person may.*Nothing was changed/s;
  each("kept", kept, kept, /The block fee is kept with its value: only a person may.*You may still comment on it.*Nothing was changed/s);
  const gone = /The block never is not on this surface\. Nothing was changed/;
  each("gone", gone, gone, gone);
  each("since", /The block museum was changed by someone else since\. Nothing was changed/, /The block walk was moved by someone else since\. Nothing was changed/, /The block lunch was changed by someone else since\. Nothing was changed/);
  assert.deepEqual(before?.blocks.map(({ ref, words, value }) => [ref, words[""], value["value"]]), [
    ["walk", "Walk", undefined], ["day", "Monday", undefined], ["museum", "The Museum", undefined], ["wish", "Exo, add a tram", undefined], ["lunch", "Lunch", "12:00"],
    ["later", "Later", undefined], ["castle", "Castle", undefined], ["fee", "Opens", "09:00"], ["old", "Breakfast", "08:00"], ["mine", "Mine", undefined],
  ]);
  assert.equal(before.revision, 6, "the person's three and Exo's one new line, and nothing refused");
});

void it("rule: of two comments in one round each change names the one it answers, each comment is told its own outcome, and an act of another round is refused", async () => {
  const { person, session, page, actsOf } = await trip("Fay");
  const { comment } = await actsOf();
  const say = async (cause: string, block: string) => { assert.deepEqual(await comment({ cause, page: "a page", message: `m-${cause}`, text: "Hm", on: { block, thread: `t-${cause}` } }, context), { ok: true }); };
  const report = await follow(server, person, session);
  const seen = model.requests.length;
  let told = "";
  exo = ({ messages }) => {
    const last = messages.at(-1) ?? { role: "none" };
    if (last.role === "tool") told = wordsOf(last);
    if (last.role !== "user" || !wordsOf(last).includes("t-second")) return { say: "" };
    // As Exo reads it: the id is in what it was sent.
    const act = (dataIn(wordsOf(last), "surface-act") as { act: string }).act;
    return { run: `const { revision } = await tools.${TOOLS}__read({});
const wrong = ${call("remove", `{ revision, refs: ["castle"], answers: "zero" }`)};
return { wrong, right: ${call("move", `{ revision, moves: [{ ref: "castle", before: "day" }], answers: ${JSON.stringify(act)} }`)} };` };
  };
  const free = model.hold();
  await say("zero", "museum");
  await limited("Exo at work", async () => { while (model.requests.length === seen) await new Promise((done) => setTimeout(done, 20)); });
  // These wait for that turn, and are the next one together.
  await say("first", "museum");
  await say("second", "castle");
  await limited("both accepted", async () => {
    while (!["first", "second"].every((cause) => typeof storedAct(server.dataDir, session, cause)?.["acceptedAt"] === "number")) await new Promise((done) => setTimeout(done, 20));
  });
  free();
  const { causes } = await report.hears("the end of both", (now) => ["first", "second"].every((cause) => now.causes.some((one) => one.cause === cause && one.ended !== undefined)));
  assert.match(told, /\\?"zero\\?" is no act of this turn/);
  assert.deepEqual(refs((await page.read()).blocks), ["castle", "day", "museum", "wish", "lunch", "later"], "moved, and not removed");
  // The end of the round has a row too, with the version it left.
  const byExo = [...storedRows(server.dataDir, session)].flatMap(([key, body]) => (key.startsWith("operations exo") ? [JSON.parse(body) as { cause: string; version: string | null }] : [])).flatMap(({ cause, version }) => (version === null ? [cause] : []));
  assert.deepEqual(byExo, ["second"]);
  assert.deepEqual(causes.filter(({ cause }) => cause !== "zero").map((one) => [one.cause, inWord(one)]), [["first", "nothingToAdd"], ["second", "done"]]);
});
