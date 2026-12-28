// roam-page-turns#acceptance-return: an act behind a turn that was let go stops that turn first. When the stop's answer is lost it
// is tried again, and by then a person may have a turn of their own under way in Pi Roam's chat: that one goes on to its end.
// On Pi Roam's offline test server with the plugin's own server.ts and worker; only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { setArchived } from "./removal.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";
import { taken } from "./taken.ts";

let exo: Script;
const model = await scriptedModel((request) => exo(request));
const server = await startServer();
after(async () => { try { await server.close(context); } finally { await model.close(); } });

const until = (what: string, so: () => boolean | Promise<boolean>) => limited(what, async () => { while (!(await so())) await sleep(10); }, undefined, 30_000);

/** The plugin's first stop goes through, `then` happens, and its answer is lost. */
async function losesFirstStop(then: () => Promise<void>): Promise<void> {
  const runtime = (await server.host.registry(ServerRuntime, context)).value;
  const { host } = runtime;
  let isLost = false;
  const root: typeof host.root = (run, ctx) => host.root((own) => {
    const get = own.get.bind(own);
    const losing = async (...asked: Parameters<typeof get>) => {
      const got = await get(...asked);
      if (asked[0].name !== SessionControl.name || isLost) return got;
      const control = got as unknown as Awaited<ReturnType<typeof controlIn>>;
      const stop: typeof control.stop = async (...how) => {
        isLost = true;
        await control.stop(...how);
        await then();
        throw new Error("the answer is lost");
      };
      return { stop, send: control.send.bind(control), answer: control.answer.bind(control) };
    };
    Object.defineProperty(own, "get", { configurable: true, value: losing });
    return run(own);
  }, ctx);
  Object.defineProperty(runtime, "host", { configurable: true, value: { root, hold: host.hold.bind(host) } });
}
const controlIn = (ctx: Parameters<Parameters<typeof server.host.root>[0]>[0], session: SessionId) => ctx.get(SessionControl, { session });

void it("a stop that is tried again leaves the turn that a person started after it: it goes on to its end, and then the act is answered", async () => {
  const ann = await personAt(server, "Ann");
  const session = await startSession(server, ann, model);
  await clientOf(server, ann, session);
  const acts = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  const ask = async (cause: string) => { assert.deepEqual(await acts.request({ cause, page: "a page", text: `Do ${cause}.`, ref: null }, context), { ok: true }); };
  const report = await follow(server, ann, session);

  // Exo's turn is told as failed with its worker gone, and Pi Roam still has it.
  const never = new Promise<never>(() => undefined);
  exo = () => never;
  await ask("one");
  await report.hears("that Exo began", ({ working }) => working);
  await until("its request", () => model.requests.length === 1);
  const { pi } = await thingsStore(server.host, context);
  await setArchived(server, session, pi);
  await until("no worker", async () => (await server.workers(context))[session] === undefined);
  await setArchived(server, session, pi, false);
  await (await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context)).over({ round: 1, causes: ["one"], how: "broke" }, context);

  const chat = Promise.withResolvers<{ say: string }>();
  let chats = 0;
  exo = ({ messages }) => {
    const last = messages.at(-1);
    if (last === undefined || !wordsOf(last).includes("How are you?")) return { say: "" };
    chats += 1;
    return chat.promise;
  };
  await losesFirstStop(async () => {
    await server.host.root(async (ctx) => {
      await (await controlIn(ctx, session)).send({ text: "How are you?", author: { kind: "person", person: ann.person, name: "Ann" }, requestId: "chat" }, ctx);
    }, context);
    await until("the chat turn's request", () => chats === 1);
  });
  await ask("two");
  await taken(server, ann, session, "two");
  chat.resolve({ say: "Very well." });
  await report.hears("the act's end", ({ causes }) => causes.some((one) => one.cause === "two" && inWord(one) === "nothingToAdd"));
  assert.equal(chats, 1);
  // What Exo is given with the act is all that stands in the conversation.
  const last = model.requests.at(-1)?.messages ?? [];
  assert.deepEqual(last.filter(({ role }) => role === "assistant").map(wordsOf), ["Very well."]);
});
