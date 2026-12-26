// Which place is whose, and which session in it is Home. Server code of this plugin only: it checks no caller.
import { bool, eq, method, nul, obj, opt, PersonId, queries, query, SessionId, type Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerHost } from "../server-host.ts";

const Rows = surfacesPlugin.table("places", {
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

const PlaceRow = obj({ person: PersonId, place: WorkspaceId, made: bool(), home: opt(SessionId) });
export type PlaceRow = Static<typeof PlaceRow>;

export const PlaceStore = surfacesPlugin.local("place-store", {
  version: 1,
  params: {},
  members: {
    places: queries(PlaceRow, { ofPerson: obj({ person: PersonId }), at: obj({ place: WorkspaceId }) }),
    save: method(PlaceRow, nul()),
  },
});

export function servePlaceStore(host: ServerHost): void {
  host.serve(PlaceStore, (_params, self) => {
    const rows = self.table(Rows);
    return {
      places: self.queries(
        rows,
        { map: (row) => row },
        {
          ofPerson: ({ person }: { person: PersonId }) => query(Rows).where((row) => eq(row.person, person)),
          at: ({ place }: { place: WorkspaceId }) => query(Rows).where((row) => eq(row.place, place)),
        },
      ),
      save: (row, ctx) =>
        self.tx((tx) => {
          tx.put(rows, row);
          return Promise.resolve(null);
        }, ctx),
    };
  });
}
