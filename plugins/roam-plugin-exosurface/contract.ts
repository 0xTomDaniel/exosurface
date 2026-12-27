// The Exo surface of a session, as every host sees it. The session's id is the surface's id. Data only.
import {
  arr,
  bool,
  int,
  lit,
  method,
  nullable,
  obj,
  opt,
  Server,
  SessionId,
  type Static,
  str,
  union,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { Change, Insert, Reading, Revised } from "./exo-form.ts";
import { surfacesPlugin } from "./plugin.ts";

/** The view that shows a session's surface. */
export const SurfaceView = surfacesPlugin.view("surface");

/** A person's act as the session's transcript keeps it: `cause` is its dispatch row's. */
export const ActEntry = surfacesPlugin.entry<{ cause: CauseId }>("act");

/** A round, one turn of Exo's, that ended with words outside the surface. `round`: its run's first entry; `causes`: the acts it answers. */
export const Ended = obj({ round: int(), causes: arr(str<CauseId>()), text: str() });
export type Ended = Static<typeof Ended>;

/**
 * One page's place on a surface: opening it is the claim, answered with it. The newest page of a browser has the surface and
 * the one before loses it for good; a page that opens this again under its id, as after a lost connection, changes nothing.
 */
export const SurfacePlace = surfacesPlugin.remote("surface-place", {
  version: 1,
  params: {
    session: SessionId,
    /** The browser's own id, kept on the device; one fixed id for all that can keep nothing. */
    browser: str({ min: 1, max: 200 }),
    /** New each time the page is loaded or brought back. */
    page: str({ min: 1, max: 200 }),
  },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    /** Whether this page has the surface; null while its claim is not answered. */
    open: nullable(bool()),
    /** The pages of this person and browser that lost the surface, oldest first; null while the claim is not answered. */
    lost: nullable(arr(str())),
  },
  methods: {},
});

/**
 * What a change of Exo's comes with: its own id, the same when it is sent again, the round it was made in, and the act it
 * answers: the round's first, none when no person's act on the surface began the round.
 */
const byExo = { id: str({ min: 1 }), round: int({ min: 0 }), cause: opt(str<CauseId>({ min: 1 })) };
/**
 * How a person's act comes. `cause`: the act's own id, the same when it is delivered again. `page`: the page it is made on
 * (`SurfacePlace`); one that lost the surface fails with `elsewhere`, as its typing does.
 */
const byPerson = { cause: str({ min: 1, max: 200 }), page: str({ min: 1, max: 200 }) };
/** Kept, or why not. `again`: it could not be saved now, and the same act may be sent again. */
const Kept = union([obj({ ok: lit(true) }), obj({ ok: lit(false), again: bool(), say: str() })]);
/** What is done on a session's live document beside editing it in place: a person's acts for Exo, and Exo's reading and changes. */
export const SurfaceActs = surfacesPlugin.remote("surface-acts", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    /** Keeps the press of button `ref`, with the values it offers as saved. */
    press: method(obj({ ...byPerson, ref: str() }), Kept),
    /** Keeps a person's request in their own words, about block `ref` or the whole surface. */
    request: method(obj({ ...byPerson, text: str(), ref: nullable(str()) }), Kept),
    read: method(undefined, Reading),
    insert: method(obj({ ...byExo, asked: Insert }), Revised),
    change: method(obj({ ...byExo, asked: Change }), Revised),
    /** Keeps the words a round ended with, until Exo answers on the surface. Not `kept`: it could not be saved now, and is to be sent again. */
    ended: method(Ended, obj({ kept: bool() })),
  },
});

/** Exo's surface tools, each switchable in a place's settings. */
export const SURFACE_TOOLS = ["read", "insert", "change"] as const;
export const SurfaceToolsKind = surfacesPlugin.thing("tools", toolSwitches(SURFACE_TOOLS, "Exosurface"));
