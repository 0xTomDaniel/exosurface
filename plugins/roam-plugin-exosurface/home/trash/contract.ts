// Trash: the week between a person's Delete and the end of a surface. The names every facet shares.
import { arr, bool, EpochMs, lit, method, nul, nullable, obj, Server, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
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

/** What Pi Roam lets the signed-in person restore, whoever deleted it. No params: the person comes from the authenticated call. Persons only. */
export const Trash = surfacesPlugin.remote("trash", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  /** The one gone first is first. */
  state: {
    surfaces: arr(InTrash),
    /** Pi Roam does not say of every deletion whether they may restore it: those are not listed, but for what is late of their own. */
    silent: bool(),
  },
  methods: {
    /** Puts a surface in Trash, as the person: refused as Pi Roam refuses, and for a Home. One that is there already stays as it is. */
    delete: method(obj({ session: SessionId }), obj({ deletion: str(), until: EpochMs })),
    /** Takes it back, as the person; `over` when that deletion is no longer in force, its week has passed, or Pi Roam does not let them. */
    restore: method(obj({ session: SessionId, deletion: str() }), union([lit("restored"), lit("over")])),
    /** Looks now whether what is listed is still in Trash: Pi Roam's own Archive may have restored it. */
    refresh: method(obj({}), nul()),
  },
});

/**
 * A page whose surface is not there any more: whether that is in Trash, for whoever deleted it, and whoever had opened it
 * and might read it then, also someone it was shared with. Anyone else is told what is told of a surface that never was: "no".
 */
export const TrashedPage = surfacesPlugin.remote("trashed-page", {
  version: 1,
  /** As those of `SurfacePlace`: in Trash too the newest page takes over what the pages before it kept on the device. */
  params: { session: SessionId, browser: str({ min: 1, max: 200 }), page: str({ min: 1, max: 200 }) },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    /** `asking`: not known yet, or it is on its way there or back. `lost`: as `SurfacePlace` has it. */
    is: union([lit("asking"), lit("no"), obj({ until: EpochMs, lost: arr(str()) })]),
  },
  methods: {},
});

/** What Exo was at when its surface went to Trash, for the session's own worker (`worker.ts`): it goes on only when a person asks. */
export const TrashedWork = surfacesPlugin.remote("trashed-work", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    /** The deletion before which all is to be stopped; null: there is none, or it is done. */
    due: method(obj({}), nullable(str())),
    /** All of it is stopped, and saved so. False while the surface is in Trash: to be told again. */
    stopped: method(obj({ deletion: str() }), bool()),
  },
});
