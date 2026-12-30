// Names on the server. A person's name always wins: it is recorded before it is written, and Exo's is written only while there is none.
import { allow, BACKGROUND_CONTEXT, constant, deny, NAME_MAX, reportError, type SessionId, withAbortSignal, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { isYes, letIn, mayLive } from "../access.ts";
import { SURFACE_NAME } from "../home/contract.ts";
import { PlaceStore } from "../home/store.ts";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { askForName } from "./ask.ts";
import { SurfaceName } from "./contract.ts";
import { serveModels } from "./models.ts";
import { Names, Naming } from "./store.ts";
import { cleanName } from "./words.ts";

/** The longest a name is waited for. */
const ASK_MS = 60_000;

export function serveNaming(host: ServerHost): void {
  serveModels(host);
  serveNames(host);
  serveSurfaceName(host);
}

function serveNames(host: ServerHost): void {
  host.serve(Naming, (_params, self) => {
    const names = self.table(Names);
    const runtime = self.registry(ServerRuntime);
    const last = new Map<SessionId, Promise<unknown>>();
    /** Runs `work` once every rename of the session before it has ended. */
    const inTurn = async <T>(session: SessionId, work: () => Promise<T>): Promise<T> => {
      const mine = (last.get(session) ?? Promise.resolve()).then(work, work);
      last.set(session, mine);
      try {
        return await mine;
      } finally {
        if (last.get(session) === mine) last.delete(session);
      }
    };
    const forget = (session: SessionId, ctx: ServerCtx) =>
      self.tx((tx) => {
        tx.delete(names, { session });
        return Promise.resolve(null);
      }, ctx);
    return {
      first: async ({ session, words }, ctx) => {
        const isFirst = await self.tx(async (tx) => {
          if ((await tx.get(names, { session })) !== undefined) return false;
          tx.put(names, { session, by: "exo" });
          return true;
        }, ctx);
        if (isFirst)
          runtime.value.host.root((server) => nameFrom(session, words, server), withAbortSignal(AbortSignal.timeout(ASK_MS), BACKGROUND_CONTEXT)).catch((error: unknown) => {
            reportError("exosurface: a surface keeps the name New surface", error);
          });
        return null;
      },
      rename: ({ session, name, by }, ctx) =>
        inTurn(session, async () => {
          const mayName = await self.tx(async (tx) => {
            if (by === "exo") return (await tx.get(names, { session }))?.by === "exo";
            tx.put(names, { session, by });
            return true;
          }, ctx);
          if (!mayName) return null;
          if (await isGone(session, ctx)) return forget(session, ctx);
          if (by === "exo" && !(await isUnnamed(session, ctx))) return null;
          await runtime.value.host.root(async (server) => {
            const may = withTicks(await server.get(Workspace, { workspace: session }), "rename");
            if (may === undefined) throw new Error("exosurface: Pi Roam lets the server rename nothing here");
            await may.setName({ name }, server);
          }, ctx);
          return null;
        }),
      forget: ({ session }, ctx) => forget(session, ctx),
    };
  });
}

/** Has the model name `session` from `words`, and gives it that name. Throws why not. `ctx` is the server's. */
async function nameFrom(session: SessionId, words: string, ctx: ServerCtx): Promise<void> {
  const naming = await ctx.get(Naming, {}); // Held for as long as this runs, and its queue with it.
  if (await isGone(session, ctx)) {
    await naming.forget({ session }, ctx);
    return;
  }
  if (!(await isUnnamed(session, ctx))) return;
  await naming.rename({ session, name: cleanName(await askForName(session, words, ctx)), by: "exo" }, ctx);
}

/** Whether `session` was deleted for good. Asked after a save that names it: Pi Roam clears up after a deletion once, so a later save would stay. */
export async function isGone(session: SessionId, ctx: ServerCtx): Promise<boolean> {
  return (await (await ctx.get(Things, {})).archivedOf({ workspaces: [session] }, ctx)).length === 0;
}

/** Whether `session` is a surface, not a Home, that still has the name it was made with. */
async function isUnnamed(session: SessionId, ctx: ServerCtx): Promise<boolean> {
  const held = await ctx.get(Workspace, { workspace: session });
  try {
    const { kind, parent, name } = held.info.value;
    if (kind !== SessionWorkspace.name || parent === null || name !== SURFACE_NAME) return false;
    const [place] = (await (await ctx.get(PlaceStore, {})).places.at.page({ place: parent }, 1, ctx)).items;
    return place !== undefined && place.home !== session;
  } finally {
    held.release();
  }
}

/** Takes a session deleted for good out of the names. It may run more than once. */
export async function forgetName(session: SessionId, ctx: ServerCtx): Promise<void> {
  await (await ctx.get(Naming, {})).forget({ session }, ctx);
}

function serveSurfaceName(host: ServerHost): void {
  host.serve(
    SurfaceName,
    ({ session }, principal, _admitted, self) => {
      const { info } = self.get(Workspace, { workspace: session });
      const ofPlaces = self.get(PlaceStore, {}).places;
      const places = self.liveQuery(ofPlaces.withHome, { home: session }, { first: 1 });
      const right = mayLive(self, session, principal, "edit");
      const naming = self.get(Naming, {});
      const isHome = () => places.value.rows.length > 0;
      return {
        may: self.derive([right, places, info], ([given, { rows }, { kind }]) => principal.kind === "person" && given === "yes" && rows.length === 0 && kind === SessionWorkspace.name),
        rename: async ({ name }, ctx) => {
          const clean = name.replace(/[\s\p{Cc}]+/gu, " ").trim();
          if (principal.kind !== "person" || isHome() || !isYes(right.value)) return { ok: false, why: "notAllowed" };
          if (clean === "") return { ok: false, why: "blank" };
          if (clean.length > NAME_MAX) return { ok: false, why: "long" };
          await naming.rename({ session, name: clean, by: "person" }, ctx);
          return { ok: true };
        },
      };
    },
    {
      admit: ({ session }, principal, self) =>
        principal.kind === "person" ? self.derive([letIn(self, session, principal)], ([isIn]) => (isIn ? allow({}) : deny("exosurface: not let in on this session"))) : constant(deny("exosurface: only people name a surface")),
    },
  );
}
