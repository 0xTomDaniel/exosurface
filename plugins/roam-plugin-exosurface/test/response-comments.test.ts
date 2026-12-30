// A response of Exo's with the comments, priorities and Keeps of the same act, through the surface's server methods on Pi Roam's offline test
// server: Exo's own tools in real turns, with only the model scripted. How a page shows them: response-comments-live.test.ts.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { owner, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument } from "../document-contract.ts";
import { TOOLS } from "../demo/estimate.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { exoTurns, type Step } from "./exo-turns.ts";
import { clientOf, personAt } from "./support.ts";
import { taken } from "./taken.ts";
import { line } from "./write-back-surfaces.ts";

let turns: Awaited<ReturnType<typeof exoTurns>>;
before(async () => {
  turns = await exoTurns();
  // The first turn and the first tool of a server are slow.
  await (await turns.surface("Zed", line("first", "First"))).ask("first", `await tools.${TOOLS}__read({}); return {};`);
});
after(() => turns.close());

const comments = (ref: string, text: string, answers?: string) => `return await tools.${TOOLS}__comment(${JSON.stringify({ ref, text, answers })});`;
const replies = (thread: string, text: string) => `return await tools.${TOOLS}__reply(${JSON.stringify({ thread, text })});`;
const changes = (ref: string, old: string, to: string, answers?: string) => `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__change({ revision, edits: [${JSON.stringify({ ref, old, new: to })}]${answers === undefined ? "" : `, answers: ${JSON.stringify(answers)}`} });`;

/** Exo marks lines, all in one call. */
const marks = (...its: readonly object[]) => `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__mark(${JSON.stringify({ marks: its }).replace("{", "{ revision, ")});`;

/** A surface of three lines, with what a person's page has of its responses and comments. */
async function trip(name: string) {
  const surface = await turns.surface(name, line("museum", "Museum at nine"), line("tram", "Tram"), line("bags", "Pack bags"));
  const { session, person, page, acts, during } = surface;
  const client = await turns.server.client(person, context);
  const [document, held] = [await client.get(SurfaceDocument, { session }, context), await client.get(SurfaceThreads, { session }, context)];
  const about = async (ref: string) => {
    const told = await document.responses({ ref }, context);
    assert.ok(told.ok);
    return told.responses;
  };
  return {
    page, about, session,
    round: async () => {
      const told = await document.round(context);
      assert.ok(told.ok);
      return told;
    },
    /** Someone comments while Exo works: it has the comment at its next step, with the others that came. */
    meanwhile: async (cause: string, text: string, block: string) => {
      const { comment } = await acts();
      assert.deepEqual(await comment({ cause, page: "a page", message: `m ${cause}`, text, on: { block, thread: `t ${cause}` } }, context), { ok: true });
      await taken(turns.server, await owner(turns.server, context), session, cause);
    },
    /** The words of the comments, once they are these. */
    written: async (...texts: string[]) => { await until(held.messages, (now) => now.map(({ text }) => text).join() === texts.join(), within(`the comments ${texts.join()}`, context)); },
    /** Each line's priority, what of it is kept, and by whom. */
    marked: async () => Object.fromEntries((await page.read()).blocks.flatMap(({ ref, priority, keep }) => (priority === null && keep === null ? [] : [[ref, [priority, keep && `${keep.what} by ${keep.by.kind}`]]]))),
    words: async () => (await page.read()).blocks.map(({ words }) => words[""]),
    comment: async (cause: string, text: string, on: { block: string; thread: string } | { thread: string }, ...steps: Step[]) => {
      const { comment } = await acts();
      await during(cause, () => comment({ cause, page: "a page", message: `m ${cause}`, text, on }, context), steps);
    },
    /** Takes back all that is told of the response to an act about `ref`, as the operation `id`. */
    back: async (ref: string, id: string = randomUUID()) => {
      const [one] = await about(ref);
      assert.ok(one);
      return page.operate(id, { do: "undo", rounds: one.rounds, refs: one.blocks.map((block) => block.ref), cause: one.cause, ...(one.comments.length > 0 && { comments: one.comments.map((comment) => comment.id) }) });
    },
  };
}
type Response = Awaited<ReturnType<Awaited<ReturnType<typeof trip>>["about"]>>[number];
const short = ({ blocks, comments: its }: Response) => [blocks.map(({ ref }) => ref), its.map(({ on, text, answered, own }) => [on, text, answered, own])];

void it("acceptance: a response is told with the comments Exo wrote for it, also on lines it did not change; both go back in one act, come again when that is undone, and go when it is done again", async () => {
  const { page, about, written, words, comment, back } = await trip("Ann");
  await comment("ten", "Ten is better", { block: "museum", thread: "t" }, changes("museum", "nine", "ten"), comments("tram", "Leave at 9:30."), comments("bags", "Do it before."), replies("t", "Done."));
  const whole = [["museum"], [["tram", "Leave at 9:30.", false, false], ["bags", "Do it before.", false, false], ["museum", "Done.", false, true]]];
  assert.deepEqual((await about("museum")).map(short), [whole]);
  const all = ["Ten is better", "Leave at 9:30.", "Do it before.", "Done."];
  await written(...all);
  const { revision } = await page.read();
  const isTaken = (told: Awaited<ReturnType<typeof back>>) => { assert.ok(told.ok, told.ok ? "" : told.say); };
  isTaken(await back("museum", "back"));
  await written("Ten is better");
  assert.deepEqual([await words(), await about("museum"), (await page.read()).revision], [["Museum at nine", "Tram", "Pack bags"], [], revision + 1]);
  isTaken(await page.operate("again", { do: "undo", operation: "back" }));
  await written(...all);
  assert.deepEqual([(await words())[0], (await about("museum")).map(short)], ["Museum at ten", [whole]]);
  isTaken(await page.operate("back again", { do: "undo", operation: "again" }));
  await written("Ten is better");
  assert.equal((await words())[0], "Museum at nine");
});

void it("acceptance: a response that made only a comment is told and taken back; an answered comment stays, and an answer alone in the act's own thread is no response", async () => {
  const { about, written, comment, back } = await trip("Ben");
  await comment("far", "Is it far?", { block: "museum", thread: "far" }, comments("tram", "Ten minutes."), comments("bags", "Take water."), replies("far", "No."));
  assert.deepEqual((await about("museum")).map(short), [[[], [["tram", "Ten minutes.", false, false], ["bags", "Take water.", false, false], ["museum", "No.", false, true]]]]);
  const [thread] = await about("museum").then(([one]) => one?.comments.map(({ id }) => id) ?? []);
  assert.ok(thread);
  await comment("thanks", "Good", { thread }, replies(thread, "You are welcome."));
  assert.deepEqual(await about("tram"), []);
  assert.ok((await back("museum")).ok);
  await written("Is it far?", "Ten minutes.", "Good", "You are welcome.");
  assert.deepEqual((await about("museum")).map(short), [[[], [["tram", "Ten minutes.", true, false]]]]);
  const none = await back("museum");
  assert.match(none.ok ? "taken" : none.say, /Nothing was taken back: someone answered there/);
});

void it("acceptance: a round tells and takes back every response of its own, also one that made only a comment; an answer alone in an act's own thread is none", async () => {
  const { page, round, written, words, comment, meanwhile } = await trip("Finn");
  await comment("hello", "Hello", { block: "bags", thread: "hello" }, async () => {
    await meanwhile("ten", "Ten is better", "museum");
    await meanwhile("far", "Is it far?", "tram");
    await meanwhile("thanks", "Good", "bags");
    return "return {};";
  }, changes("museum", "nine", "ten", "ten"), comments("bags", "Take water.", "far"), replies("t thanks", "You are welcome."));
  const asked = ["Hello", "Ten is better", "Is it far?", "Good"];
  await written(...asked, "Take water.", "You are welcome.");
  const told = await round();
  assert.deepEqual(told.responses?.map((one) => [one.cause, ...short(one)]), [["ten", ["museum"], []], ["far", [], [["bags", "Take water.", false, false]]]]);
  assert.deepEqual(told.comments.map(({ text }) => text), ["Take water."]);
  assert.ok((await page.act({ do: "undo", rounds: told.rounds, refs: told.blocks.map(({ ref }) => ref), comments: told.comments.map(({ id }) => id) })).ok);
  await written(...asked, "You are welcome.");
  assert.equal((await words())[0], "Museum at nine");
});

void it("rule: two people each take back a response under the same id; undoing one brings back its comments alone", async () => {
  const { page, session, about, written, comment, back } = await trip("Gus");
  await comment("far", "Is it far?", { block: "museum", thread: "far" }, comments("tram", "Ten minutes."));
  await comment("rain", "Will it rain?", { block: "bags", thread: "rain" }, comments("tram", "Take a coat."));
  assert.ok((await back("museum", "back")).ok);
  const [one] = await about("bags");
  assert.ok(one);
  const bob = await clientOf(turns.server, await personAt(turns.server, "Bob"), session, context, "his page");
  assert.ok((await bob.operate("back", { do: "undo", rounds: one.rounds, refs: [], cause: one.cause, comments: one.comments.map(({ id }) => id) })).ok);
  await written("Is it far?", "Will it rain?");
  const undone = await page.operate("again", { do: "undo", operation: "back" });
  assert.ok(undone.ok, undone.ok ? "" : undone.say);
  await written("Is it far?", "Ten minutes.", "Will it rain?");
  assert.ok((await page.act({ do: "undo", operation: "again" })).ok);
  await written("Is it far?", "Will it rain?");
});

void it("acceptance: when someone changed a block of the response since, its comments stay too", async () => {
  const { page, written, comment, back } = await trip("Cleo");
  await comment("ten", "Ten is better", { block: "museum", thread: "t" }, changes("museum", "nine", "ten"), comments("tram", "Leave at 9:30."));
  assert.ok((await page.act({ do: "text", ref: "museum", old: "ten", new: "noon" })).ok);
  const refused = await back("museum");
  assert.match(refused.ok ? "taken" : refused.say, /museum was changed since/);
  await written("Ten is better", "Leave at 9:30.");
});

void it("acceptance: the priority and the Keep Exo set or lifted go back in one act with its words, also on a line it did nothing else to, and come again when that is undone", async () => {
  const { page, about, marked, words, comment, back } = await trip("Dora");
  const talk = { block: "museum", thread: "t" };
  await comment("first", "Mark them", talk, marks({ ref: "tram", keep: "words", priority: "low" }));
  assert.deepEqual((await about("museum")).map(({ blocks }) => blocks.map(({ ref, before: was, after: is }) => [ref, was?.priority, was?.keep, is?.priority, is?.keep])), [[["tram", undefined, undefined, "low", "words"]]], "marks alone are a response");
  const before = await marked();
  await comment("second", "Ten is better", { thread: "t" }, changes("museum", "nine", "ten"), marks({ ref: "tram", keep: null, priority: "high" }, { ref: "bags", keep: "value" }));
  assert.deepEqual([before, await marked()], [{ tram: ["low", "words by exo"] }, { tram: ["high", null], bags: [null, "value by exo"] }]);
  const { revision } = await page.read();
  const [second, ...others] = await about("museum");
  assert.ok(second);
  assert.deepEqual([second.cause, others], ["second", []], "the tram is marked for the second act now");
  const taken = await page.operate("back", { do: "undo", rounds: second.rounds, refs: second.blocks.map(({ ref }) => ref), cause: "second" });
  assert.ok(taken.ok, taken.ok ? "" : taken.say);
  assert.deepEqual([(await words())[0], await marked(), taken.revision], ["Museum at nine", before, revision + 1]);
  assert.ok((await page.act({ do: "undo", operation: "back" })).ok);
  assert.deepEqual([(await words())[0], await marked()], ["Museum at ten", { tram: ["high", null], bags: [null, "value by exo"] }]);
  assert.ok((await page.act({ do: "undo", rounds: second.rounds, refs: second.blocks.map(({ ref }) => ref), cause: "second" })).ok);
  assert.ok((await back("museum")).ok);
  assert.deepEqual([await marked(), await about("museum")], [{}, []]);
});

void it("acceptance: a priority or a Keep that a person set since stays theirs, and all else of the response goes back; what Exo added and kept goes too", async () => {
  const { page, about, marked, words, comment, back } = await trip("Eve");
  const adds = `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "fado", type: "text", value: { as: "plain" }, words: { "": "Fado" }, before: null }] });`;
  await comment("ten", "Ten is better", { block: "museum", thread: "t" }, changes("museum", "nine", "ten"), adds,
    marks({ ref: "museum", priority: "high" }, { ref: "tram", priority: "high", keep: "words" }, { ref: "bags", priority: "medium" }, { ref: "fado", keep: "words" }));
  for (const edit of [{ do: "priority", ref: "museum", priority: "low" }, { do: "keep", ref: "tram", keep: "value" }, { do: "priority", ref: "bags", priority: "low" }] as const) assert.ok((await page.act(edit)).ok);
  assert.deepEqual((await about("museum"))[0]?.blocks.map(({ ref, after: is }) => [ref, is?.priority, is?.keep]), [["museum", undefined, undefined], ["tram", "high", undefined], ["fado", undefined, "words"]], "the bags are the person's now");
  const taken = await back("museum");
  assert.ok(taken.ok, taken.ok ? "" : taken.say);
  assert.deepEqual([await words(), await marked()], [["Museum at nine", "Tram", "Pack bags"], { museum: ["low", null], tram: [null, "value by person"], bags: ["low", null] }]);
  assert.deepEqual(await about("museum"), []);
});
