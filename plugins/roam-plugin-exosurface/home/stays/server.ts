// Homes that stay, on the server: the thing in each Home (`keep.ts`), our switch, and its lock in `pi.json`.
import { setTimeout as sleep } from "node:timers/promises";
import { allow, awaitWithContext, bool, constant, type Context, contribute, deny, FilePolicy, nullable, reportError, type SessionId, until, type Watchable, withAbortSignal, Workspace, type WorkspaceId, type Writable } from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, type ServerConfig, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { surfacesPlugin } from "../../plugin.ts";
import type { ServerCtx, ServerHost } from "../../server-host.ts";
import { StoreObject } from "../../surface-store.ts";
import { PlaceStore } from "../store.ts";
import { HOMES_KEPT, HomesStayKind, KeptFromExo, NotKept } from "./contract.ts";
import { serveKeeping } from "./keep.ts";
import { putEntry } from "./pi-json.ts";

/** How long until `pi.json` is looked at again while the lock is not in force: what mends it may be a right to the file, which nothing tells. */
const AGAIN_MS = 60_000;

/** The longest a start of the server waits for our entry to be written and read by Pi Roam. */
const START_MS = 600;

/** Whether Homes are kept, for whoever may see the switch. */
const HomeLock = surfacesPlugin.local("home-lock", { version: 1, params: {}, members: { problem: nullable(NotKept), full: bool() } });

export function serveHomesStay(host: ServerHost): void {
  serveKeeping(host);
  serveKeptFromExo(host);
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
    // A start of the server is answered once every such object is open. So whoever can stop the server finds our entry taken:
    // stopped between our write and Pi Roam's reading it, up to half a second under load, it ends in an error nobody catches.
    self.open((ctx) => enterAtStart(runtime.value.config, ctx), () => undefined);
    self.onLive((ctx) => staysLocked(runtime.value.config, locked, problem, ctx));
    return { problem: self.derive([problem], ([now]) => now), full: self.derive([numbered], ([{ rows }]) => rows.length === HOMES_KEPT) };
  });
  contribute(host, surfacesPlugin.id("home-locked"), (self) => { self.get(HomeLock, {}); });
}

function serveKeptFromExo(host: ServerHost): void {
  host.serve(
    KeptFromExo,
    ({ session }, _principal, _admitted, self) => {
      const held = { info: self.get(Workspace, { workspace: session }).info, places: self.get(PlaceStore, {}).places, heads: self.get(StoreObject, {}).heads };
      return {
        isKept: (_args, ctx) => isExos(held, session, ctx),
        // Cast: an id that is no session's has no Home either.
        isHome: async ({ named }, ctx) => {
          const { items } = await held.places.withHome.page({ home: named as SessionId }, 1, ctx);
          return items.length > 0 && (await isIn(session, named as SessionId, ctx));
        },
      };
    },
    { admit: ({ session }, principal) => constant(principal.kind === "worker" && principal.session === session ? allow({}) : deny("exosurface: only the session's own Exo asks this")) },
  );
}

/** Whether Exo in `session` has any role on `named`. With none, Pi Roam refuses its rename there, as of any id it may not see. */
async function isIn(session: SessionId, named: SessionId, ctx: ServerCtx): Promise<boolean> {
  const { answers } = await ctx.get(Gives, { workspace: named, callerKey: callerKey({ kind: "worker", session }) });
  return Object.hasOwn(await until(answers, () => true, ctx), named);
}

/** Whether `session` is a Home, a session directly inside a person's place, or one whose surface was ever written on. */
export async function isExos({ info, places, heads }: Held, session: SessionId, ctx: ServerCtx): Promise<boolean> {
  const { parent } = info.value;
  const found = await Promise.all([
    places.withHome.page({ home: session }, 1, ctx),
    ...(parent === null ? [] : [places.at.page({ place: parent }, 1, ctx)]),
    // A surface has a head from its first change on.
    heads.of.page({ session }, 1, ctx),
  ]);
  return found.some(({ items }) => items.length > 0);
}
type Held = Pick<Awaited<ReturnType<typeof heldOf>>, "places" | "heads"> & { readonly info: Pick<Watchable<{ readonly parent: WorkspaceId | null }>, "value"> };
/** What `isExos` reads, for one that does not hold it. */
export const heldOf = async (session: SessionId, ctx: ServerCtx) => ({ info: (await ctx.get(Workspace, { workspace: session })).info, places: (await ctx.get(PlaceStore, {})).places, heads: (await ctx.get(StoreObject, {})).heads });

/** Has our entry in `pi.json`, and Pi Roam know it, within `START_MS`; what fails or takes longer, `staysLocked` does and tells. */
async function enterAtStart(config: ServerConfig, ctx: Context): Promise<void> {
  try {
    await enter(config, withAbortSignal(AbortSignal.timeout(START_MS), ctx));
  } catch {
    ctx.abortSignal?.throwIfAborted();
  }
}

/** Puts our entry into `pi.json` unless it is there; once written, Pi Roam has read it when this ends. */
async function enter(config: ServerConfig, ctx: Context) {
  const path = await piJson(config, ctx);
  const put = await putEntry(path, ctx.abortSignal);
  // Read now, not once Pi Roam's watcher tells it.
  if (put.kind === "written") await awaitWithContext(config.reconcile(ctx), ctx);
  return { path, put };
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
    const { path, put } = await enter(config, ctx);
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
async function piJson(config: ServerConfig, ctx: Context): Promise<string> {
  const path = (await config.reports(ctx)).find(({ name }) => name === "pi.json")?.layers.find(({ layer }) => layer === "pi")?.looked[0];
  if (path === undefined) throw new Error("exosurface: Pi Roam names no pi.json of its own");
  return path;
}
