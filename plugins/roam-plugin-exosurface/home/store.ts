// Which place is whose, which session in it is Home, and how far the person's last New surface has come. Server code of this plugin only: it checks no caller.
import { bool, eq, evolveTable, gt, int, method, nul, obj, opt, PersonId, queries, query, reportError, SessionId, type Static, str, type Tx, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerHost } from "../server-host.ts";
import { HOMES_KEPT } from "./stays/contract.ts";

const FirstRows = surfacesPlugin.table("places", {
  version: 1,
  columns: {
    person: PersonId,
    place: WorkspaceId,
    /** The place was seen to exist: from then on one that is gone is lost, not one still to make. */
    made: bool(),
    home: opt(SessionId),
  },
  key: ["person"],
  indexes: { by_place: ["place", "person"] },
});
/** `number`: which of the Homes that are kept this Home is, one Home's alone; 0: none. */
const Rows = evolveTable(FirstRows, (table) => table.add("number", int({ default: 0 })).index("by_number", ["number", "person"]));

const PlaceRow = obj({ person: PersonId, place: WorkspaceId, made: bool(), home: opt(SessionId) });
export type PlaceRow = Static<typeof PlaceRow>;

/** A row as it is told: without its number, which is told of a Home (`homes`). */
const placeRow = ({ person, place, made, home }: PlaceRow): PlaceRow => ({ person, place, made, ...(home === undefined ? {} : { home }) });

const NumberedHome = obj({ person: PersonId, home: opt(SessionId), number: int() });

const Acts = surfacesPlugin.table("acts", {
  version: 1,
  columns: {
    person: PersonId,
    /** One press's id. */
    act: str(),
    /** An id minted just before the making, no session's: what it makes is newer. */
    after: str(),
    /** What it made, once known, until that is deleted for good. */
    session: opt(SessionId),
    /** The act is over: a window of the person's has shown what it made, or that was deleted. The next press is a new act. */
    opened: bool(),
  },
  key: ["person"],
});

const ActRow = obj({ person: PersonId, act: str(), after: str(), session: opt(SessionId), opened: bool() });
export type ActRow = Static<typeof ActRow>;

export const PlaceStore = surfacesPlugin.local("place-store", {
  version: 1,
  params: {},
  members: {
    places: queries(PlaceRow, { ofPerson: obj({ person: PersonId }), at: obj({ place: WorkspaceId }), withHome: obj({ home: SessionId }) }),
    /**
     * Saves how far a person's place has come and gives what is then recorded: a Home once recorded, and a place once
     * seen to exist, are never replaced, so a making that comes second goes on with the first one's. The save that records
     * a Home gives it its number too, from which it is kept (`stays/keep.ts`), whatever becomes of its caller.
     */
    save: method(PlaceRow, PlaceRow),
    /** Everyone's Homes by their numbers (`stays/`). */
    homes: queries(NumberedHome, { above: obj({ number: int() }), of: obj({ number: int() }) }),
    /** Gives the person's recorded Home a number if it has none: one from before Homes were kept. */
    giveNumber: method(obj({ person: PersonId }), nul()),
    /** Each person's last New surface. */
    acts: queries(ActRow, { ofPerson: obj({ person: PersonId }) }),
    saveAct: method(ActRow, nul()),
    forgetAct: method(obj({ person: PersonId }), nul()),
    /** Marks the person's last act opened, if `session` is what it made. */
    openedAct: method(obj({ person: PersonId, session: SessionId }), nul()),
    /** Ends the act that made `session`, deleted for good, and keeps nothing of the session; a Home's number is free again. Again, it changes nothing. */
    forget: method(obj({ session: SessionId }), nul()),
  },
});

const reportNotKept = (home: SessionId, ctx: Parameters<typeof reportError>[2]) => {
  reportError(`exosurface: Home ${home} is not kept`, `${String(HOMES_KEPT)} Homes are kept, the most there can be`, ctx);
};

export function servePlaceStore(host: ServerHost): void {
  host.serve(PlaceStore, (_params, self) => {
    const rows = self.table(Rows);
    const acts = self.table(Acts);
    /** The lowest number no Home has, for as long as the Home lives; 0 when none is free. */
    const freeNumber = async (tx: Tx): Promise<number> => {
      let free = 1;
      for await (const { number } of tx.rows(rows, query(Rows).where((row) => gt(row.number, 0)).orderBy((row) => row.number))) {
        if (number > free) break;
        free = number + 1;
      }
      return free > HOMES_KEPT ? 0 : free;
    };
    return {
      places: self.queries(
        rows,
        { map: placeRow },
        {
          ofPerson: ({ person }: { person: PersonId }) => query(Rows).where((row) => eq(row.person, person)),
          at: ({ place }: { place: WorkspaceId }) => query(Rows).where((row) => eq(row.place, place)),
          withHome: ({ home }: { home: SessionId }) => query(Rows).where((row) => eq(row.home, home)),
        },
      ),
      save: async (row, ctx) => {
        const { saved, number } = await self.tx(async (tx) => {
          const recorded = await tx.get(rows, { person: row.person });
          if (recorded?.home !== undefined || (recorded?.made === true && recorded.place !== row.place)) return { saved: placeRow(recorded) };
          const given = row.home === undefined ? 0 : await freeNumber(tx);
          tx.put(rows, { ...row, number: given });
          return { saved: row, number: given };
        }, ctx);
        if (row.home !== undefined && number === 0) reportNotKept(row.home, ctx);
        return saved;
      },
      homes: self.queries(
        rows,
        { map: ({ person, home, number }) => ({ person, number, ...(home === undefined ? {} : { home }) }) },
        {
          above: ({ number }: { number: number }) => query(Rows).where((row) => gt(row.number, number)).orderBy((row) => row.number),
          of: ({ number }: { number: number }) => query(Rows).where((row) => eq(row.number, number)),
        },
      ),
      giveNumber: async ({ person }, ctx) => {
        const without = await self.tx(async (tx) => {
          const recorded = await tx.get(rows, { person });
          if (recorded?.home === undefined || recorded.number > 0) return undefined;
          const number = await freeNumber(tx);
          tx.update(rows, { person }, { number });
          return number === 0 ? recorded.home : undefined;
        }, ctx);
        if (without !== undefined) reportNotKept(without, ctx);
        return null;
      },
      acts: self.queries(acts, { map: (row) => row }, { ofPerson: ({ person }: { person: PersonId }) => query(Acts).where((row) => eq(row.person, person)) }),
      saveAct: (row, ctx) =>
        self.tx((tx) => {
          tx.put(acts, row);
          return Promise.resolve(null);
        }, ctx),
      forgetAct: (key, ctx) =>
        self.tx((tx) => {
          tx.delete(acts, key);
          return Promise.resolve(null);
        }, ctx),
      openedAct: ({ person, session }, ctx) =>
        self.tx(async (tx) => {
          if ((await tx.get(acts, { person }))?.session === session) tx.update(acts, { person }, { opened: true });
          return null;
        }, ctx),
      forget: ({ session }, ctx) =>
        self.tx(async (tx) => {
          for await (const { person, act, after } of tx.rows(acts, query(Acts).where((row) => eq(row.session, session)))) tx.put(acts, { person, act, after, opened: true });
          for await (const { person, number, home } of tx.rows(rows, query(Rows).where((row) => gt(row.number, 0)))) if (home === session && number > 0) tx.update(rows, { person }, { number: 0 });
          return null;
        }, ctx),
    };
  });
}
