// One surface, one tab: which of a person's pages in one browser has the surface open. The newest opening wins, and a page
// that lost its place never gets it back. The rows live in the store whose saves ask for them, so a save and its answer
// are one. This is about tabs alone: having the surface open gives no right to anything.
import { and, bool, type Context, eq, int, obj, PersonId, queries, query, SessionId, str } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerTx } from "./server-host.ts";
import type { PageOf, RowsSelf } from "./surface-store.ts";

const Pages = surfacesPlugin.table("open-pages", {
  version: 1,
  columns: {
    session: SessionId,
    person: PersonId,
    /** The page's own id, new each time a page is loaded. */
    page: str(),
    browser: str(),
    /** Its place among the claims of this person in this browser, from 1. */
    place: int(),
    open: bool(),
  },
  key: ["session", "person", "page"],
  indexes: { by_place: ["session", "person", "browser", "place"] },
});

/** What the plugin's other objects read live: whether a page has the surface; no row before its claim is saved. */
export const OPEN_PAGES = { openPages: queries(obj({ open: bool() }), { of: obj({ session: SessionId, person: PersonId, page: str() }) }) };

/** The claims, for the store that keeps the surface. */
export function openPagesOf(self: RowsSelf) {
  const pages = self.table(Pages);
  return {
    live: {
      openPages: self.queries(
        pages,
        { map: ({ open }) => ({ open }), reads: ["open"] },
        { of: ({ session, person, page }: PageOf) => query(Pages).where((row) => and(eq(row.session, session), eq(row.person, person), eq(row.page, page))) },
      ),
    },
    stillOpen: async (tx: ServerTx, { session, person, page }: PageOf): Promise<boolean> =>
      (await tx.get(pages, { session, person, page }))?.open === true,
    /**
     * Gives the surface to a new `page` and takes it from the one before; a page that claimed already stays as it is. Answers
     * the browser's pages that lost the surface, oldest first: what they still keep on the device is found by that.
     */
    claim: async (tx: ServerTx, { session, person, page, browser }: PageOf & { readonly browser: string }): Promise<string[]> => {
      const isNew = (await tx.get(pages, { session, person, page })) === undefined;
      const lost: string[] = [];
      let place = 1;
      const claims = query(Pages).where((row) => and(eq(row.session, session), eq(row.person, person), eq(row.browser, browser)));
      for await (const row of tx.rows(pages, claims.orderBy((one) => one.place, "asc"))) {
        place = row.place + 1;
        if (row.open && isNew) tx.update(pages, { session, person, page: row.page }, { open: false });
        if (row.page !== page && (isNew || !row.open)) lost.push(row.page);
      }
      if (isNew) tx.put(pages, { session, person, page, browser, place, open: true });
      return lost;
    },
    /** Whoever had a page open on the surface. */
    people: (session: SessionId, ctx: Context): Promise<PersonId[]> =>
      self.tx(async (tx) => {
        const people = new Set<PersonId>();
        for await (const { person } of tx.rows(pages, query(Pages).where((row) => eq(row.session, session)))) people.add(person);
        return [...people];
      }, ctx),
    /** Takes away all of a session's claims. */
    forget: (tx: ServerTx, session: SessionId): void => {
      tx.deleteWhere(pages, (row) => eq(row.session, session));
    },
  };
}
