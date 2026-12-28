// The demo's `comment`: two comments and a request on the estimate, sent as the editor's boxes will send them, from a page of
// their own while the surface is open in the browser. Exo replies in each thread and puts its answer to the request on the surface.
// Then a person's own comments on the open page: two while the session starts, and one with a second surface of the same refs beside it.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { targetPath, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfacePlace, SurfaceView } from "../contract.ts";
import { StoreObject } from "../surface-store.ts";
import { screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt, startServer } from "../test/support.ts";
import { actIn, dataIn, exo, openEstimate, startSession, TOOLS, turnsOf } from "./estimate.ts";
import { limited } from "./limits.ts";
import { forExoAlone, shownIn, watchPage } from "./outside.ts";
import { type Script, scriptedModel, wordsOf } from "./scripted-model.ts";

const ADVICE = "Ask for a discount on ten.";
/** Exo answers what it was just sent: each comment in its thread, a request with a block. The rest is the estimate's own script. */
const answering: Script = (request) => {
  const { messages } = request;
  const sent = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1);
  const acts = sent.flatMap((message) => (dataIn(wordsOf(message), "surface-act") as { kind: string; thread?: string } | null) ?? []);
  if (acts.length === 0) return exo(request);
  return { run: acts.map(({ kind, thread }) => kind === "comment"
    ? `await tools.${TOOLS}__reply({ thread: "${String(thread)}", text: "Exo's answer about ${String(thread)}" });`
    : `const { revision } = await tools.${TOOLS}__read({});
await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "advice", type: "text", value: { as: "plain" }, words: { "": "${ADVICE}" } }] });`).join("\n") };
};

export async function comment(): Promise<void> {
  const estimate = await openEstimate("light", answering);
  try {
    const { page: { server, as, browser }, session } = estimate;
    const client = await server.client(as, context);
    const page = "the boxes' page";
    const place = await client.get(SurfacePlace, { session, browser: "the boxes' browser", page }, context);
    await limited("the boxes' page to have the surface", () => until(place.open, (open) => open === true, within("the claim", context)), estimate.page);
    const acts = await client.get(SurfaceActs, { session }, context);
    const answer = estimate.model.hold();
    for (const [block, thread, text] of [["price", "the price", "Is this with tax?"], ["quantity", "the quantity", "Would ten be cheaper?"]] as const) {
      const sent = await acts.comment({ cause: uuidv7(), page, message: uuidv7(), text, on: { block, thread } }, context);
      console.log(`comments on ${block}: ${text}`);
      assert.deepEqual(sent, { ok: true });
    }
    answer();
    const threads = () => server.host.root(async (ctx) => {
      const { items } = await (await ctx.get(StoreObject, {})).threadMessages.of.page({ session }, 20, ctx);
      return Map.groupBy(items.map(({ thread, author, text }) => ({ thread, said: `${author.kind === "person" ? author.name : "Exo"}: ${text}` })), ({ thread }) => thread);
    }, context);
    await limited("a reply in each thread", async () => {
      while ([...(await threads()).values()].filter((said) => said.length === 2).length < 2) await new Promise((done) => setTimeout(done, 50));
    }, estimate.page);
    const text = "How could this get cheaper?";
    assert.deepEqual(await acts.request({ cause: uuidv7(), page, text, ref: null }, context), { ok: true });
    console.log(`requests, about the whole surface: ${text}`);
    await limited("Exo's answer on the open page", () => browser.wait(`person.words().includes(${JSON.stringify(ADVICE)})`), estimate.page);
    await estimate.rested();

    for (const [thread, said] of await threads()) {
      console.log(`the thread about ${thread}: ${said.map((one) => one.said).join(" | ")}`);
      assert.equal(said.length, 2);
      assert.equal(said[1]?.said, `Exo: Exo's answer about ${thread}`);
    }
    console.log("the surface:");
    for (const { ref, words } of await estimate.saved()) console.log(`  ${ref}: ${JSON.stringify(words)}`);
    const turns = estimate.turns().slice(1).map(actIn);
    console.log(`acts Exo received: ${String(turns.length)}`);
    for (const words of turns) console.log(words);
    assert.deepEqual(turns.map((words) => (dataIn(words, "surface-act") as { thread?: string }).thread), ["the price", "the quantity", undefined]);
  } finally {
    await estimate.close();
  }
  await onTwoSurfaces();
  console.log("ok: two comments and a request, each once and in order; each reply in its own thread, the request's answer on the surface");
}

const QUESTIONS = { itinerary: "Which tram is it?", budget: "Is this for both of us?" };
const CHEAPER = "Can this be cheaper?";
/** Exo replies to each comment in its thread, with the block's name; asked for less, it lowers the budget too. */
const replying: Script = ({ messages }) => {
  const sent = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map(wordsOf);
  const runs = sent.flatMap((words) => {
    const act = dataIn(words, "surface-act") as { readonly ref: string; readonly thread: string } | null;
    if (act === null) return [];
    const reply = `await tools.${TOOLS}__reply({ thread: "${act.thread}", text: "Exo's answer about ${act.ref}" });`;
    return actIn(words).includes(CHEAPER) ? [`{ const { revision } = await tools.${TOOLS}__read({}); await tools.${TOOLS}__change({ revision, edits: [{ ref: "${act.ref}", old: "600", new: "500" }] }); }`, reply] : [reply];
  });
  return runs.length === 0 ? { say: "" } : { run: runs.join("\n") };
};

/** Two surfaces of Ann's with the same refs, each in a session that has not started yet; she comments on the open page, in one browser. */
async function onTwoSurfaces(): Promise<void> {
  const model = await scriptedModel(replying);
  const server = await startServer().catch(async (error: unknown) => { await model.close(); throw error; });
  try {
    const ann = await personAt(server, "Ann");
    const [trip, other] = [await startSession(server, ann, model), await startSession(server, ann, model)];
    const [tripsOwn, others] = [await clientOf(server, exoOf(trip), trip), await clientOf(server, exoOf(other), other)];
    for (const doc of [tripsOwn, others])
      assert.ok((await doc.act(insert("itinerary", plain, { "": "Belem by tram" }), insert("budget", plain, { "": "Budget 600" }))).ok);
    const { pi } = await thingsStore(server.host, context);
    const hers = await screenOf(server, ann, trip);
    try {
      const hasWorker = async (session: typeof trip) => Object.hasOwn(await server.workers(context), session);
      const says = async (on: string, words: string) => {
        await hers.click(`Comment on ${on}`);
        await hers.type(words);
        await hers.enter();
        await hers.shows(`You: ${words}`);
      };
      /** The block, the thread and the words of each comment Exo received, in its order. */
      const received = () => turnsOf(model).map((words) => {
        const { ref, thread } = dataIn(words, "surface-act") as { readonly ref: string; readonly thread: string };
        return { ref, thread, said: [QUESTIONS.itinerary, QUESTIONS.budget, CHEAPER].filter((one) => actIn(words.replace(/<surface-thread>.*?<\/surface-thread>/s, "")).includes(one)) };
      });
      /** The messages of a session's comments, oldest first. */
      const kept = (session: typeof trip) => server.host.root(async (ctx) => {
        const { items } = await (await ctx.get(StoreObject, {})).threadMessages.of.page({ session }, 20, ctx);
        return items.map(({ thread, author, text }) => ({ thread, by: author.kind, text }));
      }, context);

      const watched = await watchPage(hers.browser);
      /** What of Exo's requests, the sessions' names, and `more` these frames of the page showed. */
      const shown = (frames: readonly string[], ...more: readonly string[]) => shownIn(frames, [...turnsOf(model).flatMap(forExoAlone), trip, other, ...more]);
      let answer = model.hold();
      assert.deepEqual([await hasWorker(trip), model.requests.length], [false, 0], "the session has not started");
      await says("Belem by tram", QUESTIONS.itinerary);
      await says("Budget 600", QUESTIONS.budget);
      const waiting = await kept(trip);
      console.log(`comments on the itinerary, then on the budget, in a session that had no worker yet; no answer so far: ${JSON.stringify(waiting)}`);
      assert.deepEqual(waiting.map(({ text }) => text), [QUESTIONS.itinerary, QUESTIONS.budget], "no answer yet");
      answer();
      await hers.shows(`You: ${QUESTIONS.budget}`, "Exo: Exo's answer about budgetNew");
      await hers.marked("budget", "2");
      await hers.click("Comments on Belem by tram, 1 new");
      await hers.shows(`You: ${QUESTIONS.itinerary}`, "Exo: Exo's answer about itineraryNew");
      const [one, two] = waiting.map(({ thread }) => thread);
      console.log(`Exo received: ${JSON.stringify(received())}`);
      assert.notEqual(one, two);
      assert.deepEqual(received(), [{ ref: "itinerary", thread: one, said: [QUESTIONS.itinerary] }, { ref: "budget", thread: two, said: [QUESTIONS.budget] }]);
      const states = await watched.until("Exo's answer about itinerary");
      // Every line the page showed since before the first comment is a word of the surface, the comments or what became of them: none tells of an order.
      const lines = [...new Set(states.flatMap((words) => words.split("\n").map((line) => line.trim())))].filter((line) => line !== "");
      console.log(`what the page showed meanwhile, in ${String(states.length)} states: ${JSON.stringify(lines)}`);
      assert.deepEqual([shown(states), lines.filter((line) => /queue|order|waiting|turn|\b(1st|2nd|first|second|next|ahead|before|after)\b|\b\d+ (of|in) \d+/i.test(line))], [[], []]);
      console.log("ok roam-page-turns#acceptance-queued-pages: Exo received both comments in the order they were sent, each with its own block and thread, and the page showed nothing of that order");

      const untouched = await others.read();
      answer = model.hold();
      await hers.click("Comments on Budget 600");
      await hers.click("New comment");
      await hers.type(CHEAPER);
      await hers.enter();
      await hers.wait(`[...document.querySelectorAll(".thread .rec")].some((one) => one.textContent === "Seen")`);
      const first = await hers.browser.evaluate<string>("location.href");
      const asking = await watched.until(CHEAPER);
      const open = async (address: string, budget: string) => {
        await hers.browser.open(address);
        await hers.wait(`document.querySelector('.b[data-id="budget"] .txt')?.textContent === ${JSON.stringify(budget)}`);
      };
      await open(new URL(targetPath([pi, other], { kind: "workspace", workspace: other }, { kind: "view", view: SurfaceView }), first).href, "Budget 600");
      console.log("asks about the budget of one surface, and goes to the other, with a block of the same ref, while the answer is pending");
      answer();
      await limited("Exo's answer in the first session", async () => {
        while ((await kept(trip)).filter(({ by }) => by === "exo").length < 3) await new Promise((done) => setTimeout(done, 50));
      }, hers);
      assert.deepEqual([await others.read(), await kept(other), await hasWorker(other)], [untouched, [], false], "the other session is as it was");
      assert.deepEqual([await hers.marks("budget"), await hers.browser.evaluate(`document.querySelector('.b[data-id="budget"] .txt').textContent`)], ["", "Budget 600"]);
      console.log("Exo has answered; the open surface still shows Budget 600 and no comment, and its session no worker");
      assert.deepEqual(shown([...asking, ...await watched.until("Budget 600")]), [], "neither page showed a session's records");
      assert.deepEqual(shownIn(await watched.until("Budget 600"), [CHEAPER, "Exo's answer", "Budget 500"]), [], "nor the other anything of the request or its answer");
      await open(first, "Budget 500");
      await hers.marked("budget", "4 new 1");
      assert.deepEqual(received().slice(2).map(({ ref, said }) => [ref, said]), [["budget", [CHEAPER]]], "one request, in the session it was made in");
      console.log("back on the first: Budget 500, and one new comment there");
      await hers.click("Comments on Budget 500, 1 new");
      assert.deepEqual(shown(await watched.until("Exo's answer about budget")), []);
      console.log("ok roam-page-turns#acceptance-isolation: only the session she asked in has the request and its answer; the other is as it was");
      assert.deepEqual([hers.errors(), server.errors], [[], []]);
    } finally {
      await hers.close();
    }
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
}
