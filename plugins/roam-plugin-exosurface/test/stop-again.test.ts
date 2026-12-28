// roam-page-turns#acceptance-return: an act behind a turn that was let go stops that turn first. When an answer is lost on the
// way it is tried again, and by then a person may have a turn of their own under way in Pi Roam's chat: that one goes on to its end.
// On Pi Roam's offline test server with the plugin's own server.ts and worker; only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { ExoConversation, SurfaceActs } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { follow } from "../demo/report-follower.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { setArchived } from "./removal.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";
import { taken } from "./taken.ts";

let exo: Script;
const model = await scriptedModel((request) => exo(request));
const server = await startServer();
after(async () => { try { await server.close(context); } finally { await model.close(); } });

const until = (what: string, so: () => boolean | Promise<boolean>) => limited(what, async () => { while (!(await so())) await sleep(10); }, undefined, 30_000);

/** The plugin's first look at the turn under way, or its first stop, goes through, `then` happens, and its answer is lost. Gives back whether it was. */
async function losesFirst(what: "look" | "stop", then: () => Promise<void>): Promise<() => boolean> {
  const runtime = (await server.host.registry(ServerRuntime, context)).value;
  const { host } = runtime;
  const [name, method] = what === "look" ? [ExoConversation.name, "underWay"] : [SessionControl.name, "stop"];
  let isLost = false;
  const root: typeof host.root = (run, ctx) => host.root((own) => {
    const get = own.get.bind(own);
    const losing = async (...asked: Parameters<typeof get>) => {
      const got = await get(...asked);
      if (asked[0].name !== name || isLost) return got;
      return new Proxy(got, { get: (from, member) => {
        const call = Reflect.get(from, member, from) as unknown;
        if (typeof call !== "function") return call;
        if (member !== method) return call.bind(from) as unknown;
        return async (...how: unknown[]) => {
          Object.defineProperty(runtime, "host", { configurable: true, value: host });
          isLost = true;
          await Reflect.apply(call, from, how);
          await then();
          throw new Error("the answer is lost");
        };
      } });
    };
    Object.defineProperty(own, "get", { configurable: true, value: losing });
    return run(own);
  }, ctx);
  Object.defineProperty(runtime, "host", { configurable: true, value: { root, hold: host.hold.bind(host) } });
  return () => isLost;
}
const controlIn = (ctx: Parameters<Parameters<typeof server.host.root>[0]>[0], session: SessionId) => ctx.get(SessionControl, { session });

for (const { lost, name } of [{ lost: "look", name: "Ann" }, { lost: "stop", name: "Bob" }] as const)
  void it(`rule: when the answer to the plugin's ${lost} is lost, the turn that a person started since goes on to its end, also with an act in it that was told as failed, and then the new act is answered`, async () => {
    const who = await personAt(server, name);
    const session = await startSession(server, who, model);
    await clientOf(server, who, session);
    const acts = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
    const ask = async (cause: string) => { assert.deepEqual(await acts.request({ cause, page: "a page", text: `Do ${cause}.`, ref: null }, context), { ok: true }); };
    const report = await follow(server, who, session);
    const control = <T,>(use: (control: Awaited<ReturnType<typeof controlIn>>, ctx: Parameters<typeof controlIn>[0]) => Promise<T>) =>
      server.host.root(async (ctx) => use(await controlIn(ctx, session), ctx), context);

    // Exo's turn, and the act behind it, are told as failed with the worker gone, and Pi Roam still has both.
    const never = new Promise<never>(() => undefined);
    exo = () => never;
    const from = model.requests.length;
    await ask("one");
    await report.hears("that Exo began", ({ working }) => working);
    await until("its request", () => model.requests.length > from);
    await ask("behind");
    await taken(server, who, session, "behind");
    const { pi } = await thingsStore(server.host, context);
    await setArchived(server, session, pi);
    await until("no worker", async () => (await server.workers(context))[session] === undefined);
    await setArchived(server, session, pi, false);
    await (await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context)).over({ round: 1, causes: ["one", "behind"], how: "broke" }, context);

    const chat = Promise.withResolvers<{ say: string }>();
    let chats = 0;
    exo = ({ messages }) => {
      const last = messages.at(-1);
      if (last === undefined || !wordsOf(last).includes("How are you?")) return { say: "" };
      chats += 1;
      return chat.promise;
    };
    const wasLost = await losesFirst(lost, async () => {
      if (lost === "look") await control((it, ctx) => it.stop({}, ctx)); // The old turn is over some other way.
      await control((it, ctx) => it.send({ text: "How are you?", author: { kind: "person", person: who.person, name }, requestId: "chat" }, ctx));
      await until("the chat turn's request", () => chats === 1);
    });
    await ask("two");
    await taken(server, who, session, "two");
    chat.resolve({ say: "Very well." });
    await report.hears("the act's end", ({ causes }) => causes.some((one) => one.cause === "two" && one.ended !== undefined));
    assert.deepEqual([wasLost(), chats], [true, 1]);
    // What Exo is given with the act is all that stands in the conversation.
    const last = model.requests.at(-1)?.messages ?? [];
    assert.deepEqual(last.filter(({ role }) => role === "assistant").map(wordsOf), ["Very well."]);
    assert.match(last.map(wordsOf).join(), /"act":"behind".*How are you\?/s, "in one turn");
  });
