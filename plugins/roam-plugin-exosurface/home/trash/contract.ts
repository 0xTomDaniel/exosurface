// Trash: the week between a person's Delete and the end of a surface. The names every facet shares.
import { arr, bool, EpochMs, lit, method, nul, obj, Server, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../../plugin.ts";

/** How long a surface is in Trash: 168 hours. */
export const TRASH_MS = 168 * 60 * 60 * 1000;

/** One deletion of a surface; the same surface deleted again is another. */
export const InTrash = obj({
  session: SessionId,
  deletion: str(),
  name: str(),
  /** From then on it can't be restored, and is deleted for good. */
  until: EpochMs,
  /** Its week is over and it could not be deleted yet. */
  late: bool(),
});
export type InTrash = Static<typeof InTrash>;

/** What the signed-in person deleted and can restore. No params: the person comes from the authenticated call. Persons only. */
export const Trash = surfacesPlugin.remote("trash", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  /** The one gone first is first. */
  state: { surfaces: arr(InTrash) },
  methods: {
    /** Puts a surface in Trash, as the person: refused as Pi Roam refuses, and for a Home. One that is there already stays as it is. */
    delete: method(obj({ session: SessionId }), obj({ deletion: str(), until: EpochMs })),
    /** Takes it back, as the person; `over` when that deletion is no longer in force, or its week has passed. */
    restore: method(obj({ session: SessionId, deletion: str() }), union([lit("restored"), lit("over")])),
    /** Looks now whether what is listed is still in Trash: Pi Roam's own Archive may have restored it. */
    refresh: method(obj({}), nul()),
  },
});
