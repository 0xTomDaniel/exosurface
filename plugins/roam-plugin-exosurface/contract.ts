// The Exo surface of a session, as every host sees it. The session's id is the surface's id. Data only.
import {
  arr,
  bool,
  int,
  method,
  num,
  nullable,
  obj,
  opt,
  Server,
  SessionId,
  type Static,
  str,
  unknown,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

/** The view that shows a session's surface. */
export const SurfaceView = surfacesPlugin.view("surface");

/** Exo's page change, as its tool takes it: the page rules (turn-rules.ts) judge it and say what is wrong in it. */
export const PageUpdate = obj({
  baseRevision: opt(num()),
  snapshot: opt(str({ max: 40_000 })),
  edits: opt(
    arr(obj({ page: opt(str()), ref: opt(str()), op: opt(str()), lines: opt(str({ max: 20_000 })) }), { max: 24 }),
  ),
  delete: opt(arr(str(), { max: 8 })),
  focus: opt(str()),
  beside: opt(arr(str(), { max: 2 })),
});
export const PageRead = obj({ page: opt(str()), version: opt(num()) });
/** What Exo is told, and the revision the pages have now. */
export const Told = obj({ said: str(), revision: int({ min: 0 }) });
export type Told = Static<typeof Told>;

/** A press as the page sends it. `cause`: the act's own id, the same when it is delivered again. */
export const Press = obj({ cause: str({ min: 1, max: 200 }), revision: int({ min: 1 }), action: unknown() });
export type Press = Static<typeof Press>;

/** A person's act as the session's transcript keeps it: `cause` is its dispatch row's. */
export const ActEntry = surfacesPlugin.entry<{ cause: CauseId }>("act");

/** A turn Exo ended with words outside the surface. `turn`: the first entry of its run; `causes`: the acts it answers. */
export const Ended = obj({ turn: int(), causes: arr(str<CauseId>()), text: str() });
export type Ended = Static<typeof Ended>;

/** The pages at a revision, as the A2UI renderer takes them. */
export const Shown = obj({ revision: int({ min: 1 }), snapshot: unknown() });

export const Surface = surfacesPlugin.remote("surface", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { shown: nullable(Shown) },
  methods: {
    press: method(Press),
    /** Exo's two page tools, for the session's own worker. */
    read: method(PageRead, Told),
    /** `turn`: the turn it is made in, as `Ended` names it. */
    update: method(obj({ turn: opt(int()), args: PageUpdate }), Told),
    /** For the session's own worker: keeps the words, unless Exo changed the surface in that turn, and says whether it did. */
    ended: method(Ended, obj({ onSurface: bool() })),
  },
});

/** Exo's page tools, each switchable in a place's settings. */
export const SURFACE_TOOLS = ["read", "update"] as const;
export const SurfaceToolsKind = surfacesPlugin.thing("tools", toolSwitches(SURFACE_TOOLS, "Exosurface"));
