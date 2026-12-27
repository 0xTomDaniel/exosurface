// The thing in each Home that keeps it: made there, and put back when somebody moves it out.
import { awaitWithContext, bool, contribute, forbidden, int, type PersonId, reportError, SessionId, type ThingId, ThingPlace, type Watchable, withTicks, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { LockedKeeps, makeThing, Things, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { surfacesPlugin } from "../../plugin.ts";
import type { ServerCtx, ServerHost } from "../../server-host.ts";
import { PlaceStore } from "../store.ts";
import { HOMES_KEPT, HomeKeeperKind, HomesStayKind } from "./contract.ts";

const keyOf = (number: number) => `home-${String(number)}`;
const BY_US = { kind: "plugin", plugin: surfacesPlugin.name } as const;

/** Has `home`, the recorded Home of `person`, kept from now on: its number saved, then its thing made. Again, it changes nothing. */
export async function keepHome(person: PersonId, home: SessionId, ctx: ServerCtx): Promise<void> {
  const { number } = await (await ctx.get(PlaceStore, {})).giveNumber({ person }, ctx);
  if (number !== null) await keeperOf(home, number, ctx);
  else reportError(`exosurface: Home ${home} is not kept`, `${String(HOMES_KEPT)} Homes are kept, the most there can be`, ctx);
}

/** The thing of Home `number`, wherever it lives; made in `home` when there is none. */
async function keeperOf(home: SessionId, number: number, ctx: ServerCtx): Promise<ThingId> {
  const { thing } = await makeThing(await ctx.get(Things, {}), HomeKeeperKind, { workspace: home, name: "Keeps this Home", input: {}, by: BY_US, key: keyOf(number) }, ctx);
  return thing;
}

/** One Home that is kept, for as long as its number is its own. `open`: it is there and not archived. */
const KeptHome = surfacesPlugin.local("kept-home", { version: 1, params: { home: SessionId, number: int() }, members: { open: bool() } });

export function serveKeeping(host: ServerHost): void {
  thingServer(host, HomeKeeperKind, { implement: ({ self }) => ({ here: () => self.derive([], () => true) }) });
  // Pi Roam takes one kept thing from an object, and objects from the plugin's start alone. Each names one number for good,
  // so a Home is kept from the moment its thing is made.
  for (let number = 1; number <= HOMES_KEPT; number++) {
    contribute(host, surfacesPlugin.id(`home-kept-${String(number)}`), (self) => {
      self.contribute(LockedKeeps, { kind: HomeKeeperKind.name, key: keyOf(number), lock: { kind: HomesStayKind.name, field: "homesStay" } });
    });
  }
  host.serve(KeptHome, ({ home, number }, self) => {
    const { kind } = self.get(WorkspaceKindOf, { workspace: home });
    const open = self.derive([kind], ([now]) => now !== null);
    self.onLive((ctx) => staysIn(home, number, open, ctx));
    return { open };
  });
  contribute(host, surfacesPlugin.id("homes-kept"), (self) => {
    const { homes } = self.get(PlaceStore, {});
    const numbered = self.liveQuery(homes.above, { number: 0 }, { first: HOMES_KEPT });
    self.onLive(numberOlder);
    self.onLive((ctx) => holdEach(numbered, ctx));
  });
}

/** Numbers the Homes that have none: those from before Homes were kept, and one whose making stopped before its number. */
async function numberOlder(ctx: ServerCtx): Promise<void> {
  const store = await ctx.get(PlaceStore, {});
  const things = await ctx.get(Things, {});
  const found: { readonly person: PersonId; readonly home: SessionId }[] = [];
  for (let after: string | undefined, more = true; more; more = after !== undefined) {
    const page = await store.homes.of.page({ number: 0 }, 100, ctx, after === undefined ? {} : { after });
    for (const { person, home } of page.items) if (home !== undefined) found.push({ person, home });
    after = page.next;
  }
  for (const { person, home } of found) {
    // One that is gone needs no number; an archived one is kept again once it is restored.
    const [there] = await things.archivedOf({ workspaces: [home] }, ctx);
    if (there?.archived === false) await keepHome(person, home, ctx);
    else if (there !== undefined) await store.giveNumber({ person }, ctx);
  }
}

/** Holds a `KeptHome` for each Home that has a number, until `ctx` ends. */
async function holdEach(numbered: Watchable<{ readonly rows: readonly { readonly home?: SessionId; readonly number: number }[] }>, ctx: ServerCtx): Promise<never> {
  const news = await wakes(ctx, numbered);
  const held = new Map<number, { readonly home: SessionId; readonly release: () => void }>();
  for (;;) {
    const next = news.next();
    const now = new Map(numbered.value.rows.flatMap(({ home, number }) => (home === undefined ? [] : [[number, home] as const])));
    for (const [number, { home, release }] of held) {
      if (now.get(number) === home) continue;
      release();
      held.delete(number);
    }
    for (const [number, home] of now) {
      if (held.has(number)) continue;
      const kept = await ctx.get(KeptHome, { home, number });
      held.set(number, { home, release: () => { kept.release(); } });
    }
    await next;
  }
}

/** Keeps the thing of Home `number` in `home`: made when it is missing, moved back when it lives elsewhere. Until `ctx` ends. */
async function staysIn(home: SessionId, number: number, open: Watchable<boolean>, ctx: ServerCtx): Promise<never> {
  const news = await wakes(ctx, open);
  const isOpen = () => open.value;
  for (;;) {
    const next = news.next();
    if (isOpen()) {
      try {
        const thing = await keeperOf(home, number, ctx);
        const place = await ctx.get(ThingPlace, { thing });
        try {
          const moves = await wakes(ctx, place.workspace, place.state);
          // Over once the thing is gone: deleted while no lock was in force, or archived with its Home.
          while (place.state.value.kind === "live") {
            const move = moves.next();
            const at = place.workspace.value;
            if (at !== home && at !== "") await moveBack(thing, at, home, ctx);
            await move;
          }
        } finally {
          place.release();
        }
        continue;
      } catch (error) {
        // Archived or removed meanwhile. Anything else is tried again by Chord, a little later each time.
        if (isOpen()) throw error;
      }
    }
    await next;
  }
}

async function moveBack(thing: ThingId, from: WorkspaceId, home: SessionId, ctx: ServerCtx): Promise<void> {
  const held = await ctx.get(Workspace, { workspace: home });
  try {
    const move = withTicks(held, "move");
    if (move === undefined) throw forbidden("exosurface: Pi Roam gives its server no Move in a Home");
    await move.moveThing({ thing, from }, ctx);
  } finally {
    held.release();
  }
}

/** Tells of changes of `sources`: `next()` resolves at the first one after it was asked for. */
async function wakes(ctx: ServerCtx, ...sources: readonly { watch(ctx: ServerCtx): Promise<{ start(listener: () => Promise<void>): void }> }[]) {
  let changed = Promise.withResolvers<undefined>();
  for (const source of sources) {
    (await source.watch(ctx)).start(() => {
      changed.resolve(undefined);
      return Promise.resolve();
    });
  }
  return {
    next: () => {
      changed = Promise.withResolvers();
      const next = awaitWithContext(changed.promise, ctx);
      // It is asked for before the work it follows, and `ctx` may end during that work, when nothing awaits it yet.
      next.catch(() => undefined);
      return next;
    },
  };
}
