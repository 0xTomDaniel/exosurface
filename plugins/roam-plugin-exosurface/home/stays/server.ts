// Homes that stay, on the server: the thing in each Home (`keep.ts`), our switch, and its lock in `pi.json`.
import { setTimeout as sleep } from "node:timers/promises";
import { awaitWithContext, bool, contribute, FilePolicy, nullable, reportError, type Watchable, type Writable } from "@earendil-works/pi-roam/v1";
import { type ServerConfig, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { surfacesPlugin } from "../../plugin.ts";
import type { ServerCtx, ServerHost } from "../../server-host.ts";
import { PlaceStore } from "../store.ts";
import { HOMES_KEPT, HomesStayKind, NotKept } from "./contract.ts";
import { serveKeeping } from "./keep.ts";
import { putEntry } from "./pi-json.ts";

/** How long until `pi.json` is looked at again while the lock is not in force: what mends it may be a right to the file, which nothing tells. */
const AGAIN_MS = 60_000;

/** Whether Homes are kept, for whoever may see the switch. */
const HomeLock = surfacesPlugin.local("home-lock", { version: 1, params: {}, members: { problem: nullable(NotKept), full: bool() } });

export function serveHomesStay(host: ServerHost): void {
  serveKeeping(host);
  thingServer(host, HomesStayKind, {
    implement: ({ self }) => {
      const lock = self.get(HomeLock, {});
      return { homesStay: () => self.derive([], () => true), problem: () => lock.problem, full: () => lock.full };
    },
    policy: {
      value: {
        fields: { homesStay: bool() },
        // Always on: a file that says otherwise changes nothing.
        convert: () => Promise.resolve({ homesStay: { kind: "converted", value: true } }),
        read: () => Promise.resolve({ homesStay: true }),
        apply: () => Promise.resolve({ homesStay: { kind: "written" } }),
      },
      lock: { withholds: [] },
    },
  });
  host.serve(HomeLock, (_params, self) => {
    const problem = self.writable<NotKept | null>(null);
    const runtime = self.registry(ServerRuntime);
    const locked = self.derive([self.get(FilePolicy, {}).kinds], ([kinds]) => kinds.some(({ kind, lock }) => kind === HomesStayKind.name && lock?.state === "inForce"));
    const numbered = self.liveQuery(self.get(PlaceStore, {}).homes.above, { number: 0 }, { first: HOMES_KEPT });
    self.onLive((ctx) => staysLocked(runtime.value.config, locked, problem, ctx));
    return { problem: self.derive([problem], ([now]) => now), full: self.derive([numbered], ([{ rows }]) => rows.length === HOMES_KEPT) };
  });
  contribute(host, surfacesPlugin.id("home-locked"), (self) => { self.get(HomeLock, {}); });
}

/** Has our entry in `pi.json` whenever the lock is not in force, and says in `problem` and once in the log why it can't. Until `ctx` ends. */
async function staysLocked(config: ServerConfig, locked: Watchable<boolean>, problem: Writable<NotKept | null>, ctx: ServerCtx): Promise<never> {
  let changed = Promise.withResolvers<undefined>();
  (await locked.watch(ctx)).start(() => {
    changed.resolve(undefined);
    return Promise.resolve();
  });
  let entered = false;
  for (;;) {
    changed = Promise.withResolvers();
    if (locked.value) {
      problem.set(null);
      entered = false;
      await awaitWithContext(changed.promise, ctx);
      continue;
    }
    const path = await piJson(config, ctx);
    const put = await putEntry(path, ctx.abortSignal);
    // Has Pi Roam read it now, not once its watcher tells it: a stop of the server in between fails as said in `pi-json.ts`.
    if (put.kind === "written") await config.reconcile(ctx);
    // An entry Pi Roam has not taken by the next look, it refuses.
    const now = put.kind === "not" ? put.problem : put.kind === "there" && entered ? "notTaken" : null;
    if (now !== null && now !== problem.value) reportError(`exosurface: Homes are not kept, ${path}`, put.kind === "not" ? put.why : "Pi Roam has not taken our entry", ctx);
    problem.set(now);
    entered = true;
    const waited = new AbortController();
    try {
      await awaitWithContext(Promise.race([changed.promise, sleep(AGAIN_MS, undefined, { signal: waited.signal })]), ctx);
    } finally {
      waited.abort();
    }
  }
}

/** Where the Pi's own `pi.json` is, or would be. */
async function piJson(config: ServerConfig, ctx: ServerCtx): Promise<string> {
  const path = (await config.reports(ctx)).find(({ name }) => name === "pi.json")?.layers.find(({ layer }) => layer === "pi")?.looked[0];
  if (path === undefined) throw new Error("exosurface: Pi Roam names no pi.json of its own");
  return path;
}
