// A surface and rounds of Exo's on it, one after the other, for the test and the demo of what a round leaves when it ends: Pi
// Roam's offline test server with the plugin's own server.ts and worker processes; only the model is scripted.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type Answer, scriptedModel } from "../demo/scripted-model.ts";
import { surfacesPlugin } from "../plugin.ts";
import { insert, plain } from "./every-kind.ts";
import { type Held, inOrder, readBack } from "./read-back.ts";
import { storedRows } from "./stored.ts";
import { clientOf, personAt, startServer } from "./support.ts";

/** Exo changes the words `old` of `ref` to `next`. */
export const changes = (ref: string, old: string, next: string) => (): Answer => ({
  run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__change({ revision, edits: [{ ref: "${ref}", old: "${old}", new: "${next}" }] });`,
});
export const breaks = (): Answer => ({ refuse: "the model is out of order" });
/** An answer that waits: `asked` once Exo thinks, which it does until `goOn`. */
export function thinking() {
  const [asked, free] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const answer = (): Promise<Answer> => { asked.resolve(undefined); return free.promise.then(() => ({ say: "" })); };
  return { asked: asked.promise, goOn: () => { free.resolve(undefined); }, answer };
}
export async function eventually(what: string, done: () => Promise<boolean> | boolean): Promise<void> {
  const end = Date.now() + 30_000;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`Not within 30 s: ${what}`);
    await sleep(10);
  }
}

/** The versions `ids` as `client` reads them, oldest first. */
export async function versionsRead(client: Pick<Awaited<ReturnType<typeof clientOf>>, "version">, ids: readonly string[]) {
  const read = await Promise.all(ids.map(async (id) => {
    const version = await client.version(id);
    assert.ok(version !== null, `the version ${id} is there`);
    return version;
  }));
  return read.sort((one, two) => one.revision - two.revision);
}

/** The server, its one person and its Exo. `answers`: what Exo answers to its next requests, one each; with none left it ends its turn. */
export async function exoAtWork() {
  let answers: (() => Answer | Promise<Answer>)[] = [];
  const model = await scriptedModel(() => answers.shift()?.() ?? { say: "" });
  let server = await startServer();
  const ann = await personAt(server, "Ann");
  /** A new session with three lines on its surface, which Ann has open. */
  const surfaceOf = async () => {
    const session = await startSession(server, ann, model);
    const page = await clientOf(server, ann, session);
    assert.ok((await page.act(insert("b1", plain, { "": "." }), insert("b2", plain, { "": "one" }), insert("b3", plain, { "": "two" }))).ok);
    /** The id of every version there is. */
    const versions = () => [...storedRows(server.dataDir, session).keys()].flatMap((key) => (key.startsWith("versions ") ? [key.slice("versions ".length)] : []));
    type Root = Parameters<Parameters<typeof server.host.root>[0]>[0];
    const heldBy = (ctx: Root) => ctx.get(SessionControl, { session });
    const control = <T>(use: (held: Awaited<ReturnType<typeof heldBy>>, ctx: Root) => Promise<T>) => server.host.root(async (ctx) => use(await heldBy(ctx), ctx), context);
    return {
      session, page, versions,
      now: async (): Promise<Held> => inOrder((await page.read()).blocks),
      /** The `count`th version, once it is there and no other, as what it holds. */
      version: async (count: number) => {
        await eventually(`version ${String(count)}`, () => versions().length >= count);
        const made = (await versionsRead(page, versions()))[count - 1];
        assert.ok(made !== undefined && versions().length === count, `${String(versions().length)} versions, not ${String(count)}`);
        return { by: made.author.kind, held: readBack(made) };
      },
      /** Someone asks Exo in the session's chat: a round no act on the surface began. */
      chat: (text: string) => control((held, ctx) => held.send({ text, author: { kind: "plugin", plugin: surfacesPlugin.name, name: "Exosurface" }, requestId: text, whenBusy: "followUp" }, ctx)),
      /** Ann asks Exo on the surface. */
      request: async (cause: string) => {
        const acts = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
        assert.deepEqual(await acts.request({ cause, page: "a page", text: `Do ${cause}.`, ref: null }, context), { ok: true });
      },
      stop: () => control((held, ctx) => held.stop({}, ctx)),
      rested: () => eventually("Exo at rest", () => control(async (held, ctx) => (await held.answer({}, ctx)).state === "idle")),
      /** Kills the session's worker while it runs, and has Pi Roam start the next one, if any is to come, without its rest. */
      killWorker: async () => {
        let pid = 0;
        await eventually("a worker that runs", async () => {
          const now = (await server.workers(context))[session];
          pid = now?.status === "running" ? now.pid : 0;
          return pid !== 0;
        });
        process.kill(pid, "SIGKILL");
        await eventually("its end", async () => { const now = (await server.workers(context))[session]; return now === undefined || !("pid" in now) || now.pid !== pid; });
        await sleep(400); // Longer than a look of `watch` (dispatch.ts), which counts the deaths.
        (await (await server.host.registry(ServerRuntime, context)).value.runner(context))?.retry(session);
      },
      hasWorker: async () => (await server.workers(context))[session] !== undefined,
    };
  };
  return {
    ann, surfaceOf,
    get server() { return server; },
    answers: (...next: typeof answers) => { answers = next; },
    restart: async () => { server = await server.restart(context); },
    close: async () => { try { await server.close(context); } finally { await model.close(); } },
  };
}
