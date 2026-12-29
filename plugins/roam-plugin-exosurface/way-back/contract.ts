// What a surface does when its model fails or stays silent: the names its facets share.
import { arr, bool, int, lit, method, nul, nullable, obj, oneOf, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "../plugin.ts";

/** Why a turn went on: its model `failed`; a person had enough of a `silent` one; or a change of the Pi's models was under way, and it went on with the same (`changing`), which nobody is told. */
export const Why = oneOf("failed", "silent", "changing");
export type Why = Static<typeof Why>;
/** A line about the surface's model or this Pi's settings, for everyone on the surface until someone hides it. `from` and `to`: the models' ids; the same: it was tried again. */
export const Line = obj({ id: str(), do: lit("wentOn"), why: Why, from: str(), to: str() });
export type Line = Static<typeof Line>;

/** A turn that ended without an answer at the request `task`. `why`: the surface's model was not there (`none`), the request failed (`error`), or it was ended. */
export const Failure = obj({ task: int(), round: int(), why: oneOf("none", "error", "ended"), detail: str() });

/** The model of a surface, on the server. */
export const SurfaceModel = surfacesPlugin.remote("surface-model", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    lines: arr(Line),
    /** The surface's model has sent nothing for `SILENT_MS`: `task` names the request, `to` what a press goes on with, null when nothing is known. */
    silent: nullable(obj({ task: int(), from: str(), to: nullable(str()) })),
  },
  methods: {
    /** Hides a line for everyone, by a person who may write there. */
    hide: method(obj({ id: str() }), nul()),
    /** Ends the silent request `task` and goes on with the start model, by the press of a person who may write there. Again, or once the model answers, it changes nothing. */
    goOn: method(obj({ task: int() }), obj({ went: bool() })),
    /** A turn ended without an answer, told by the session's worker. `goesOn`: it does by itself, and nobody is to be told that it broke. */
    failed: method(Failure, obj({ goesOn: bool() })),
    /** Whether the model has sent nothing for the request `task` for too long, told by the session's worker. */
    silence: method(obj({ round: int(), task: int(), is: bool() }), nul()),
  },
});
