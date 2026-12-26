// The surface's pages in Pi Roam's store until the live document store (#424) takes over: this file alone knows how they are
// kept. One row per page change, with the pages it made. Every change is decided by the page rules inside the store's own
// transaction, on what is stored then, so it is made from the revision it names or refused.
import {
  epochNow,
  eq,
  forbidden,
  int,
  invalid,
  json,
  method,
  obj,
  PersonId,
  queries,
  query,
  SessionId,
  str,
  type Tx,
  unknown,
  uuidv7,
} from "@earendil-works/pi-roam/v1";
import { openSurface, type SurfacePages } from "./built/pages.js";
import { PageRead, PageUpdate, Press, Shown, Told } from "./contract.ts";
import { Dispatch, Dispatches } from "./dispatch.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerHost } from "./server-host.ts";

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
    /** The pages now: the newest row. */
    shown: queries(Shown, { ofSession: obj({ session: SessionId }) }),
    read: method(obj({ session: SessionId, args: PageRead }), Told),
    update: method(obj({ session: SessionId, args: PageUpdate }), Told),
    /** Keeps a person's press: its page changes and its dispatch together, or neither. The same press again changes nothing. */
    press: method(obj({ session: SessionId, person: PersonId, name: str(), press: Press }), Dispatch),
    /** The session took the press `cause`. */
    taken: method(obj({ session: SessionId, cause: str() })),
  },
});

export function serveStore(host: ServerHost): void {
  host.serve(SurfaceStore, (_params, self) => {
    const changes = self.table(Changes);
    const dispatches = self.table(Dispatches);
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
      update: ({ session, args }, ctx) =>
        self.tx(async (tx) => {
          const pages = await pagesIn(tx, session);
          const { said, change } = await ruled(() => pages.update(args));
          tx.put(changes, { session, ...change });
          return { said, revision: change.revision };
        }, ctx),
      press: ({ session, person, name, press }, ctx) =>
        self.tx(async (tx) => {
          const known = await tx.get(dispatches, { session, cause: press.cause });
          if (known) {
            if (known.person !== person) throw forbidden("exosurface: this press is another person's");
            return known;
          }
          const pages = await pagesIn(tx, session);
          const { changes: made, text, ...pressed } = await ruled(() => pages.press(press));
          for (const change of made) tx.put(changes, { session, ...change });
          const row: Dispatch = {
            session, cause: press.cause, operation: uuidv7(), person, name,
            page: pressed.page, block: pressed.button,
            text: `${text}\n<surface-press>${JSON.stringify(pressed).replaceAll("<", "\\u003c")}</surface-press>`,
            savedAt: epochNow(),
          };
          tx.put(dispatches, row);
          return row;
        }, ctx),
      taken: ({ session, cause }, ctx) =>
        self.tx((tx) => {
          tx.update(dispatches, { session, cause }, { takenAt: epochNow() });
          return Promise.resolve(null);
        }, ctx),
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
