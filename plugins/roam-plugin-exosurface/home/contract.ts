// Home and navigation: the names and objects every facet shares.
import { arr, bool, lit, method, nul, obj, Server, SessionId, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { surfacesPlugin } from "../plugin.ts";

/** Exo's own app: it draws `/` once an owner picks it as Pi's Start app, and every surface by its place's Opens with. */
export const ExoApp = surfacesPlugin.app("app");

/**
 * A person's place: the one parent of all their surfaces. An Exo surface is a session directly inside a place, never
 * one with a certain name. It opens with Exo's app from its first commit, which holds for the sessions inside it.
 * People can't make one: only this plugin's server does, one per person.
 */
export const Place = surfacesPlugin.workspace("place", { leaf: false, input: obj({}) });

/** The name every new surface has until it gets its own. */
export const SURFACE_NAME = "New surface";

/** What opening Home answers: its session, or that the saved Home can't be read (no other is made in its stead). */
const HomeOpened = union([obj({ kind: lit("open"), session: SessionId }), obj({ kind: lit("unreadable") })]);

/** The signed-in person's Home. No params: the person comes from the authenticated call, so nobody can name another's. */
export const MyHome = surfacesPlugin.remote("my-home", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  /** Home's session; null until it is first made. */
  state: {
    session: union([SessionId, nul()]),
    /** The place Home is in; null until it is made. */
    place: union([WorkspaceId, nul()]),
    /** What the last New surface made, until a window of the person's has shown it. */
    unopened: union([SessionId, nul()]),
  },
  methods: {
    /** Opens Home, made at the first call; a call that stopped halfway goes on where it stopped. */
    open: method(obj({}), HomeOpened),
    /**
     * Makes a new surface in the person's place, as them: refused as Pi Roam refuses. `act` is the press's id: called
     * again with it, or after a making that stopped before its session was shown, it gives that session; null, and makes
     * none, once the act's session was deleted. `model`: one the caller chose; null leaves it to the session defaults, and without one there Exo waits (sign-in/).
     */
    newSurface: method(obj({ act: str(), model: union([ModelChoice, nul()]) }), obj({ session: union([SessionId, nul()]) })),
    /** A window shows `session`: if the last New surface made it, that act is over. */
    opened: method(obj({ session: SessionId }), nul()),
  },
});

/**
 * The sidebar's surfaces besides the signed-in person's own Home, latest activity first. One for all their
 * windows, so opening Exo again asks it to `refresh`.
 */
export const MySurfaces = surfacesPlugin.remote("my-surfaces", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    /** Null until they are first known. `working`: Exo is working there now. `mayDelete`: Pi Roam lets the person delete it. */
    surfaces: union([arr(obj({ session: SessionId, name: str(), working: bool(), mayDelete: bool() })), nul()]),
    /** Exo is working on the person's own Home now. */
    homeWorking: bool(),
    /** Following them failed: `surfaces` are the last ones known. It is started again by itself. */
    failed: bool(),
  },
  methods: {
    /** Reads who has a role on each of them anew. */
    refresh: method(obj({}), nul()),
  },
});

/**
 * Whether `session` is an Exo surface, as the server's records say: a session directly inside a place. For whoever is
 * present in the session; `parent` is where the reader's path has it, checked against the session itself.
 */
export const IsSurface = surfacesPlugin.remote("is-surface", {
  version: 1,
  params: { session: SessionId, parent: WorkspaceId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    /** `home`: a surface that is somebody's Home, which keeps its name. */
    is: union([lit("home"), lit("surface"), lit("other")]),
  },
});
