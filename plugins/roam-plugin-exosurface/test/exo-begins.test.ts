// What Exo does by itself on a live surface: it begins a comment, keeps a block, lifts a Keep of its own and sets a priority. Its
// tools are called in turns on Pi Roam's offline test server, and a person's page of that server reads back what became of it;
// only the model is scripted. How a page draws a comment of Exo's and "kept by Exo": demo/surface begins.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { dataIn, TOOLS } from "../demo/estimate.ts";
import { threadsFrom } from "../editor/live-threads.ts";
import { threadsOn, unreadIn } from "../editor/threads.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { exoTurns, type Part, READ, reads, readsOne, type Step, withBlocks, writes } from "./exo-turns.ts";
import { insert } from "./every-kind.ts";
import { exoOf } from "./support.ts";
import { heading, line } from "./write-back-surfaces.ts";

let turns: Awaited<ReturnType<typeof exoTurns>>;
before(async () => {
  turns = await exoTurns();
  // The first turn of a server is slow.
  await (await turns.surface("Zed", line("first", "First"))).ask("first");
});
after(() => turns.close());

type Block = Part["section"]["blocks"][number];
type Surface = Awaited<ReturnType<typeof turns.surface>>;
/** Exo calls one tool; the script gives back what it answered, or why it was refused. */
const calls = (tool: string, asked: object) => `return await tools.${TOOLS}__${tool}(${JSON.stringify(asked)}).catch((error) => ({ refused: String(error.message) }));`;
const begins = (ref: string, text: string) => calls("comment", { ref, text });
type Mark = Readonly<{ ref: string; keep?: "words" | "value" | null; priority?: "high" | "medium" | "low" | null }>;
const closing = { say: "I left a comment." };
/** Exo marks blocks on the surface as it is now; what it was told. */
async function marked({ ask, page }: Surface, cause: string, ...marks: Mark[]) {
  const { revision } = await page.read();
  const [told] = await ask(cause, calls("mark", { revision, marks }));
  assert.ok(told);
  return told;
}
/** The comments as the person's page has them, from the first opening on: each thread's messages, and how many are new to them. */
async function commentsOf({ session, person }: Surface) {
  const held = await (await turns.server.client(person, context)).get(SurfaceThreads, { session }, context);
  await until(held.mine, (mine) => mine !== null, within("the person's own marks", context));
  return async (block: string, count: number) => {
    await until(held.messages, (now) => now.filter((one) => one.block === block).length >= count, within(`${String(count)} messages on ${block}`, context));
    const threads = threadsFrom({ messages: held.messages.value, resolved: held.resolved.value, joined: held.joined.value, mine: held.mine.value }, person.person);
    return threadsOn(threads, block).map((thread) => ({ id: thread.id, says: thread.messages.map(({ author, text }) => `${author.kind}: ${text}`), unread: unreadIn(threads, thread, person.person) }));
  };
}
/** How the act `cause` ended for its person, and the words of Exo's for it that the page shows as not on the surface. */
async function endOf({ session, person }: Surface, cause: string) {
  const report = await (await turns.server.client(person, context)).get(SurfaceReport, { session }, context);
  const { causes, undelivered } = await until(report.exo, (now) => now.causes.some((one) => one.cause === cause && one.ended !== undefined), within(`the end of ${cause}`, context));
  report.release();
  const state = causes.find((one) => one.cause === cause)?.state;
  return { state: typeof state === "object" ? state.failed : state, undelivered: undelivered.flatMap((one) => (one.cause === cause ? [one.text] : [])) };
}

void it("Exo begins a comment on a line, and on one kept with its value: each is unread, and a reply in it goes to Exo with what Exo wrote", async () => {
  const surface = await turns.surface("Ann", line("museum", "Museum"), line("tram", "Tram"));
  const { page, acts, ask, during } = surface;
  assert.ok((await page.act({ do: "keep", ref: "tram", keep: "value" })).ok);
  const comments = await commentsOf(surface);
  const before = await page.read();
  const told = await ask("look around", begins("museum", "Closed on Mondays."), begins("tram", "Line 28 is full by ten."));
  const [[museum], [tram]] = [await comments("museum", 1), await comments("tram", 1)];
  assert.deepEqual([museum, tram], [
    { id: told[0]?.thread, says: ["exo: Closed on Mondays."], unread: 1 },
    { id: told[1]?.thread, says: ["exo: Line 28 is full by ten."], unread: 1 },
  ]);
  assert.deepEqual(await page.read(), before, "a comment changes no block");

  const thread = museum?.id ?? "";
  let read: unknown;
  const { comment } = await acts();
  await during("a reply", () => comment({ cause: "a reply", page: "a page", message: "m1", text: "Tuesday then?", on: { thread } }, context), [
    (_last, words) => { read = dataIn(words, "surface-thread"); return calls("reply", { thread, text: "Yes." }); },
  ]);
  assert.deepEqual(read, { messages: [{ by: "Exo", text: "Closed on Mondays." }], others: [] });
  assert.deepEqual((await comments("museum", 3)).map(({ says }) => says), [["exo: Closed on Mondays.", "person: Tuesday then?", "exo: Yes."]]);
  assert.deepEqual(await endOf(surface, "a reply"), { state: "answered", undelivered: [] });
});

void it("rule: when Exo begins a comment by itself, its cursor goes to that line and writes there, and a comment that is refused leaves it where it was", async () => {
  const { ask, session, person } = await turns.surface("Cleo", line("museum", "Museum"), line("tram", "Tram"));
  const report = await (await turns.server.client(person, context)).get(SurfaceReport, { session }, context);
  const isAt = (ref: string, doing: string) => until(report.exo, ({ at }) => at?.ref === ref && at.doing === doing, within(`Exo's cursor ${doing} at ${ref}`, context));
  await ask("look around", begins("tram", "Line 28 is full by ten."));
  await isAt("tram", "writing");
  await ask("and there", readsOne("museum"), begins("nowhere", "Is it far?"));
  await isAt("museum", "reading");
  report.release();
});

void it("a comment of Exo's on a block that is gone is refused with what to do, and nothing is saved; the same call sent again adds nothing", async () => {
  const surface = await turns.surface("Ben", line("museum", "Museum"), line("tram", "Tram"));
  const { page, session, ask } = surface;
  assert.ok((await page.act({ do: "remove", ref: "tram" })).ok);
  const comments = await commentsOf(surface);
  const [told] = await ask("on what is gone", begins("tram", "Is it far?"));
  assert.match(told?.refused ?? "", /The block tram is not on the surface.*Nothing was added.*search/s);
  assert.deepEqual([await comments("tram", 0), await endOf(surface, "on what is gone")], [[], { state: "nothingToAdd", undelivered: [] }]);

  const { commentByExo } = await (await turns.server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  const call = { id: "one call", round: 1, cause: "sent again", causes: ["sent again"], asked: { ref: "museum", text: "Closed on Mondays." } };
  await ask("sent again", async () => {
    assert.deepEqual(await commentByExo(call, context), await commentByExo(call, context));
    return "return {};";
  });
  await assert.rejects(commentByExo({ ...call, id: "too late" }, context), /this turn is over/);
  assert.deepEqual((await comments("museum", 1)).map(({ says }) => says), [["exo: Closed on Mondays."]]);
});

void it("a comment Exo begins answers a finished change and a request, also when its words came first", async () => {
  const surface = await turns.surface("Cleo", line("museum", "Museum"), line("tram", "Tram"));
  const { page, acts, during } = surface;
  const { look, request } = await acts();
  const changed = await page.act({ do: "text", ref: "tram", old: "Tram", new: "Tram 28" });
  assert.ok(changed.ok);
  await during("a change", () => look({ cause: "a change", page: "a page", at: changed.revision, finished: ["tram"] }, context), [begins("tram", "Full by ten."), closing]);
  assert.deepEqual(await endOf(surface, "a change"), { state: "answered", undelivered: [] });
  const asks = (cause: string, ...steps: Step[]) => during(cause, () => request({ cause, page: "a page", text: "What do you think?", ref: "museum" }, context), steps);
  await asks("a request", begins("museum", "Closed on Mondays."), closing);
  assert.deepEqual(await endOf(surface, "a request"), { state: "answered", undelivered: [] });
  await asks("words first", { say: "It is closed." }, begins("museum", "Closed on Sundays too."));
  assert.deepEqual(await endOf(surface, "words first"), { state: "answered", undelivered: [] });
});

void it("a comment Exo begins never answers a person's comment: only a reply in its own thread does", async () => {
  const surface = await turns.surface("Finn", line("museum", "Museum"), line("tram", "Tram"));
  const { acts, during } = surface;
  const { comment } = await acts();
  const says = (cause: string, ...steps: Step[]) => during(cause, () => comment({ cause, page: "a page", message: `m ${cause}`, text: "Is it far?", on: { block: "museum", thread: cause } }, context), steps);
  await says("only beside it", begins("museum", "Ten minutes."));
  assert.deepEqual(await endOf(surface, "only beside it"), { state: "nothingToAdd", undelivered: [] });
  await says("beside it and words", begins("tram", "Ten minutes."), closing, closing);
  assert.deepEqual(await endOf(surface, "beside it and words"), { state: "undelivered", undelivered: [closing.say] });
  await says("in its thread", calls("reply", { thread: "in its thread", text: "Ten minutes." }), closing);
  assert.deepEqual(await endOf(surface, "in its thread"), { state: "answered", undelivered: [] });
});

void it("acceptance-keep-exo, -keep-exo-lift: Exo keeps a block's words, and one with its value, as its own, and lifts them; a person's Keep it is refused, and it stays", async () => {
  const surface = await turns.surface("Dora", line("museum", "Museum"), line("tram", "Tram"), line("lunch", "Lunch"));
  const { page } = surface;
  const kept = async () => (await page.read()).blocks.map(({ ref, keep }) => [ref, keep && `${keep.what} by ${keep.by.kind}`]);
  assert.ok((await page.act({ do: "keep", ref: "lunch", keep: "words" })).ok);
  assert.equal((await marked(surface, "keep", { ref: "museum", keep: "words" }, { ref: "tram", keep: "value" })).refused, undefined);
  assert.deepEqual(await kept(), [["museum", "words by exo"], ["tram", "value by exo"], ["lunch", "words by person"]]);
  assert.match((await marked(surface, "all of them", { ref: "museum", keep: null }, { ref: "lunch", keep: null })).refused ?? "", /The block lunch is kept: a person kept it/);
  assert.deepEqual(await kept(), [["museum", "words by exo"], ["tram", "value by exo"], ["lunch", "words by person"]]);
  assert.equal((await marked(surface, "its own", { ref: "museum", keep: null }, { ref: "tram", keep: null })).refused, undefined);
  assert.deepEqual(await kept(), [["museum", null], ["tram", null], ["lunch", "words by person"]]);
});

void it("Exo sets and takes away a priority and nothing moves; read tells it, of now and not of an old version, and a section with one goes back unchanged as nothing", async () => {
  const surface = await turns.surface("Eve", line("museum", "Museum"), line("tram", "Tram"), line("lunch", "Lunch"));
  const { page, ask } = surface;
  const priorities = async () => (await page.read()).blocks.map(({ ref, priority }) => [ref, priority]);
  assert.equal((await marked(surface, "set", { ref: "lunch", priority: "high" }, { ref: "museum", priority: "low" }, { ref: "tram", priority: "medium", keep: "value" })).refused, undefined);
  assert.deepEqual(await priorities(), [["museum", "low"], ["tram", "medium"], ["lunch", "high"]]);
  assert.equal((await marked(surface, "lift and set", { ref: "tram", keep: null, priority: "high" }, { ref: "museum", priority: null })).refused, undefined);
  assert.deepEqual(await priorities(), [["museum", null], ["tram", "high"], ["lunch", "high"]]);

  const [read] = await ask("read", READ);
  const parts = read?.parts;
  assert.ok(parts);
  assert.deepEqual(parts.flatMap(({ section }) => section.blocks.map(({ ref, ["priority"]: priority }) => [ref, priority])), [["museum", undefined], ["tram", "high"], ["lunch", "high"]]);
  const before = await page.read();
  assert.deepEqual(await ask("the same", writes(parts)), [{ revision: before.revision }]);
  assert.deepEqual(await page.read(), before);

  const drawn = await page.finish("drawn");
  assert.ok(drawn.ok && drawn.version !== null);
  // A version has no `asRead`, which each part of a read of now has.
  const [old] = await ask("as it was", `return { parts: [{ asRead: "", ...await tools.${TOOLS}__read(${JSON.stringify({ version: drawn.version })}) }] };`);
  assert.deepEqual(old?.parts?.flatMap(({ section }) => section.blocks.map((block) => [block.ref, "priority" in block])), [["museum", false], ["tram", false], ["lunch", false]]);
});

void it("a priority Exo writes other than it read is refused with all else and sent to mark; as it was read it passes, and one a person set since stays", async () => {
  const surface = await turns.surface("Gus", line("museum", "Museum"), line("tram", "Tram"));
  const { page, ask } = surface;
  const sets = async (ref: string, priority: "high" | "low") => { assert.ok((await page.act({ do: "priority", ref, priority })).ok); };
  await sets("museum", "high");
  const [read] = await ask("read", READ);
  const parts = read?.parts;
  assert.ok(parts);
  /** The parts with a new word in the tram's line, and the museum as `museum` makes it. */
  const written = (museum: (block: Block) => Block) => withBlocks(parts, (blocks) => blocks.map((block) => (block.ref === "museum" ? museum(block) : { ...block, words: { "": "Tram 28" } })));
  const before = await page.read();
  const others = { "another": (block: Block) => ({ ...block, priority: "low" }), "none": (block: Block) => ({ ...block, priority: undefined }) };
  for (const [cause, museum] of Object.entries(others)) {
    const [told] = await ask(cause, writes(written(museum)));
    assert.match(told?.refused ?? "", /The block museum .*priority.* mark.*Nothing was changed/s);
    assert.deepEqual(await page.read(), before);
  }

  await sets("museum", "low");
  const [told] = await ask("as it was read", writes(written((block) => block)));
  assert.equal(told?.refused, undefined);
  assert.deepEqual((await page.read()).blocks.map(({ words, priority }) => [words[""], priority]), [["Museum", "low"], ["Tram 28", null]]);
});

void it("two sections read before and after a person set a priority go back as they were read, with a word changed", async () => {
  const { page, ask } = await turns.surface("Hana", insert("one", heading, { "": "Day one" }), line("museum", "Museum"), insert("two", heading, { "": "Day two" }), line("tram", "Tram"));
  const answers = await ask("read", reads("one"), async () => {
    assert.ok((await page.act({ do: "priority", ref: "tram", priority: "high" })).ok);
    return reads("two");
  });
  const parts = answers.flatMap((answer) => answer.parts ?? []);
  assert.equal(new Set(parts.map(({ revision }) => revision)).size, 2);
  const [told] = await ask("write", writes(withBlocks(parts, (blocks) => blocks.map((block) => (block.ref === "museum" ? { ...block, words: { "": "Museum at ten" } } : block)))));
  assert.equal(told?.refused, undefined);
  assert.deepEqual((await page.read()).blocks.map(({ words, priority }) => [words[""], priority]), [["Day one", null], ["Museum at ten", null], ["Day two", null], ["Tram", "high"]]);
});
