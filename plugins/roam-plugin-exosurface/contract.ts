// The Exo surface of a session, as every host sees it. The session's id is the surface's id. Data only.
import {
  arr,
  bool,
  int,
  lit,
  method,
  num,
  nullable,
  obj,
  opt,
  Server,
  SessionId,
  type Static,
  str,
  union,
  unknown,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { Change, Insert, Reading, Revised } from "./exo-form.ts";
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
    update: method(PageUpdate, Told),
  },
});

/** What a change of Exo's comes with: its own id, the same when it is sent again, and the round it was made in. */
const byExo = { id: str({ min: 1 }), round: int({ min: 0 }) };
/** What is done on a session's live document beside editing it in place: a person's press, and Exo's reading and changes. */
export const SurfaceActs = surfacesPlugin.remote("surface-acts", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    /**
     * Keeps the press of button `ref`, with the values it offers as saved. `cause`: the act's own id, the same when it is
     * delivered again. `again`: it could not be saved now, and the same act may be sent again.
     */
    press: method(obj({ cause: str({ min: 1, max: 200 }), ref: str() }), union([obj({ ok: lit(true) }), obj({ ok: lit(false), again: bool(), say: str() })])),
    read: method(undefined, Reading),
    insert: method(obj({ ...byExo, asked: Insert }), Revised),
    change: method(obj({ ...byExo, asked: Change }), Revised),
  },
});

/** Exo's surface tools, each switchable in a place's settings. */
export const SURFACE_TOOLS = ["read", "insert", "change"] as const;
export const SurfaceToolsKind = surfacesPlugin.thing("tools", toolSwitches(SURFACE_TOOLS, "Exosurface"));
