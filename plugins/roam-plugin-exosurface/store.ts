// The surface's pages in Pi Roam's store until the live document store (#424) takes over: this file alone knows how they are
// kept. One row per page change, with the pages it made. Every change is decided by the page rules inside the store's own
// transaction, on what is stored then, so it is made from the revision it names or refused.
import {
  bool,
  eq,
  int,
  invalid,
  json,
  type JsonValue,
  method,
  obj,
  opt,
  PersonId,
  queries,
  query,
  type Self,
  SessionId,
  str,
  type Tx,
  unknown,
  type Watchable,
} from "@earendil-works/pi-roam/v1";
import { openSurface, type SurfacePages } from "../roam-page-code/built/pages.js";
import { Ended, PageRead, PageUpdate, Press, Shown, Told } from "./contract.ts";
import { Dispatch, dispatchesOf, pressText } from "./dispatch.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerHost } from "./server-host.ts";
import { turnsOf } from "./turns.ts";

const Changes = surfacesPlugin.table("page-changes", {
  version: 1,
  columns: {
    session: SessionId,
    revision: int(),
    commit: json(unknown(), { version: 1 }),
    snapshot: json(unknown(), { version: 1 }),
  },
  key: ["session", "revision"],
});

export const SurfaceStore = surfacesPlugin.local("store", {
  version: 1,
  params: {},
  members: {
    /** Newest first; read through shownPages. */
    shown: queries(Shown, { ofSession: obj({ session: SessionId }) }),
    read: method(obj({ session: SessionId, args: PageRead }), Told),
    update: method(obj({ session: SessionId, turn: opt(int()), args: PageUpdate }), Told),
    /** Keeps a person's press: its page changes and its dispatch together, or neither. The same press again changes nothing. */
    press: method(obj({ session: SessionId, person: PersonId, name: str(), press: Press }), Dispatch),
    /** Pi Roam accepted the act `cause` for the session. */
    accepted: method(obj({ session: SessionId, cause: str() })),
    /** Exo ended a turn with words outside the surface (turns.ts). */
    ended: method(obj({ session: SessionId, ended: Ended }), obj({ onSurface: bool() })),
    /** The turns whose words are not on the surface, oldest first, for the visible fallback; one still under way is here too. */
    undelivered: queries(Ended, { ofSession: obj({ session: SessionId }) }),
  },
});

/** The session's pages now, live; null before the first. */
export function shownPages(
  self: Pick<Self, "get" | "liveQuery" | "derive">,
  session: SessionId,
): Watchable<{ revision: number; snapshot: JsonValue } | null> {
  const newest = self.liveQuery(self.get(SurfaceStore, {}).shown.ofSession, { session }, { first: 1 });
  // As JSON, which this file wrote it as.
  return self.derive([newest], ([{ rows }]) => (rows[0] as { revision: number; snapshot: JsonValue } | undefined) ?? null);
}

export function serveStore(host: ServerHost): void {
  host.serve(SurfaceStore, (_params, self) => {
    const changes = self.table(Changes);
    const dispatches = dispatchesOf(self);
    const turns = turnsOf(self);
    const ofSession = (session: SessionId) => query(Changes).where((row) => eq(row.session, session));

    const pagesIn = async (tx: Tx, session: SessionId): Promise<SurfacePages> => {
      const commits: unknown[] = [];
      for await (const { commit } of tx.rows(changes, ofSession(session).orderBy((row) => row.revision, "asc")))
        commits.push(commit);
      return openSurface(commits);
    };

    return {
      shown: self.queries(
        changes,
        { map: ({ revision, snapshot }) => ({ revision, snapshot }), reads: ["revision", "snapshot"] },
        { ofSession: ({ session }: { session: SessionId }) => ofSession(session).orderBy((row) => row.revision, "desc") },
      ),
      read: ({ session, args }, ctx) =>
        self.tx(async (tx) => {
          const pages = await pagesIn(tx, session);
          return { said: await ruled(() => pages.read(args)), revision: pages.revision };
        }, ctx),
      update: ({ session, turn, args }, ctx) =>
        self.tx(async (tx) => {
          const pages = await pagesIn(tx, session);
          const { said, change } = await ruled(() => pages.update(args));
          tx.put(changes, { session, ...change });
          if (turn !== undefined) turns.drew(tx, session, turn);
          return { said, revision: change.revision };
        }, ctx),
      press: ({ session, person, name, press }, ctx) =>
        self.tx(
          (tx) =>
            dispatches.keep(tx, { session, cause: press.cause, kind: "press", person, name }, async () => {
              const pages = await pagesIn(tx, session);
              const pressed = await ruled(() => pages.press(press));
              for (const change of pressed.changes) tx.put(changes, { session, ...change });
              return { ref: pressed.button, page: pressed.page, text: pressText(pressed) };
            }),
          ctx,
        ),
      accepted: (act, ctx) =>
        self.tx((tx) => {
          dispatches.accepted(tx, act);
          return Promise.resolve(null);
        }, ctx),
      ended: ({ session, ended }, ctx) =>
        self.tx(async (tx) => ({ onSurface: await turns.ended(tx, session, ended) }), ctx),
      undelivered: turns.undelivered,
    };
  });
}

/** What the page rules decide, or their refusal in their own words. */
async function ruled<T>(decide: () => T | Promise<T>): Promise<T> {
  try {
    return await decide();
  } catch (error) {
    throw invalid("args", error instanceof Error ? error.message : String(error));
  }
}
