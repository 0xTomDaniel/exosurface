// roam-page-turns#acceptance-return: an act that waits for a model (#836) while the turn before it breaks, or while the surface's worker
// dies, is answered once when there is a model, and the turn that was told as failed is not begun again (#848). On Pi Roam's offline
// test server with the plugin's own server.ts and real session workers, which are killed; only the models are scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { follow, inWord } from "../demo/report-follower.ts";
import { wordsOf } from "../demo/scripted-model.ts";
import { eventually } from "./rounds.ts";
import { ownPlacesOf } from "./stored.ts";
import { twoModels } from "./support/two-models.ts";

// Awaited here, so that the server's start is in no test's time. No default: a surface whose model is taken away has none.
const roam = await twoModels({ isChosen: false });
after(() => roam.close());
type Surface = Awaited<ReturnType<typeof roam.surfaceOn>>;

const worker = async (session: SessionId) => (await roam.server.workers(context))[session];
/** Kills the worker that is as `when` says, or the next one that is, and ends the rest Pi Roam then gives it, unless `rests`. */
async function kill({ session }: Surface, when: "starting" | "running", rests = false): Promise<void> {
  let pid = 0;
  await eventually(`a worker that is ${when}`, async () => { const now = await worker(session); pid = now?.status === when ? now.pid : 0; return pid !== 0; });
  process.kill(pid, "SIGSTOP"); // So it gets no further, and is there for longer than a look of dispatch.ts.
  await sleep(400);
  process.kill(pid, "SIGKILL");
  await eventually("its end", async () => { const now = await worker(session); return now === undefined || !("pid" in now) || now.pid !== pid; });
  if (rests) return;
  await sleep(400);
  await endRest(session);
}
const endRest = async (session: SessionId) => { (await (await roam.server.host.registry(ServerRuntime, context)).value.runner(context))?.retry(session); };
/** Takes the surface's model away, as its settings do. */
async function loseModel({ session }: Surface): Promise<void> {
  await (await roam.server.client(roam.tom, context)).root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
    const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
    const thing = row && idOf(AgentKind, row);
    const agent = thing && withTicks(await ctx.get(AgentKind.contract, { workspace: session, thing }), "configure");
    assert.ok(agent);
    await agent.setModel({ model: null }, ctx);
  }, context);
}
/** A surface at the turn of "a", which has no end by itself, and "b" behind it, which waits for a model. */
async function waitsBehind() {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [new Promise<never>(() => undefined)];
  await surface.ask("a");
  await eventually("Exo at work", () => surface.asked().length === 1);
  await eventually("the turn watched", () => ownPlacesOf(roam.server.dataDir, surface.session).includes("watching"));
  const report = await follow(roam.server, roam.tom, surface.session);
  await loseModel(surface);
  await surface.ask("b");
  await report.hears("that b waits for a model", (now) => now.waitsForModel === true && now.causes.some(({ cause }) => cause === "b"));
  return { surface, report };
}
/** What the newest words of a person's were in each request since `from`, by their act. */
const askedSince = (from: number) => roam.model.requests.slice(from).map(({ messages }) => [...wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "" }).matchAll(/Do (\w+)\./g)].map(([, act]) => act).join());
/** There is a model again: "b" is answered, once, and "a" is not begun again. */
async function answersOnce(surface: Surface): Promise<void> {
  const from = roam.model.requests.length;
  await roam.setOwn(surface.session, "other");
  const { causes } = await surface.ends("b");
  await sleep(3_000);
  assert.deepEqual(askedSince(from), ["b"]);
  assert.equal(causes.filter(({ cause }) => cause === "b").map(inWord).join(), "nothingToAdd");
}

void it("an act that waited for a model while the turn before it was let go is answered once, and that turn is not begun again", async () => {
  const { surface, report } = await waitsBehind();
  await kill(surface, "running");
  await kill(surface, "running");
  await kill(surface, "running", true); // Its rest is left alone: the next one is to die too, at the last start.
  await kill(surface, "starting", true);
  await report.hears("the failure of a", ({ causes }) => causes.some((one) => one.cause === "a" && inWord(one) === "failed: broke"));
  await eventually("the turn let go", () => !ownPlacesOf(roam.server.dataDir, surface.session).includes("watching"));
  await endRest(surface.session);
  await answersOnce(surface);
});

void it("an act that waited for a model while the last start ended the turn before it is answered once, and that turn is not begun again", async () => {
  const { surface, report } = await waitsBehind();
  for (let left = 3; left > 0; left -= 1) await kill(surface, "running");
  await report.hears("the failure of a", ({ causes }) => causes.some((one) => one.cause === "a" && inWord(one) === "failed: broke"));
  await eventually("nobody to watch it", () => !ownPlacesOf(roam.server.dataDir, surface.session).includes("watching"));
  await answersOnce(surface);
});

void it("a surface without a model whose worker dies at every start keeps its act, and answers it once when there is a model", async () => {
  const surface = await roam.surfaceOn(null);
  await surface.ask("b");
  const report = await follow(roam.server, roam.tom, surface.session);
  await report.hears("that b waits for a model", (now) => now.waitsForModel === true);
  // Somebody has its chat open, which alone keeps a worker up there.
  await roam.server.host.root(async (ctx) => {
    await (await ctx.get(SessionControl, { session: surface.session })).answer({}, ctx);
    for (let left = 4; left > 0; left -= 1) await kill(surface, "running");
  }, context);
  assert.ok((await report.hears("the report", () => true)).causes.every(({ ended }) => ended === undefined), "b has no end yet");
  await answersOnce(surface);
});
