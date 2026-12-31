// The comments on a session's surface, as a person's page holds them. Data only.
import { arr, bool, int, lit, method, nullable, obj, Server, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "./plugin.ts";
import { ThreadMessage, ThreadResolved, ThreadTime } from "./threads-contract.ts";

/** `again`: it could not be saved now, and the same act may be sent again. `code` is "elsewhere" for a page that lost the surface. */
const Answer = union([obj({ ok: lit(true) }), obj({ ok: lit(false), code: str(), again: bool(), say: str() })]);
/** `act`: the act's own id, the same when it is sent again. */
const OnThread = obj({ act: str({ min: 1, max: 200 }), page: str({ min: 1, max: 200 }), thread: str() });

/**
 * The comments on a session's surface, live for whoever may read it. Nobody posts one here: a comment and a reply start a turn
 * of Exo's, so they go with it. editor/live-threads.ts makes of this what the editor's rules take.
 */
export const SurfaceThreads = surfacesPlugin.remote("surface-threads", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    /** Every message, oldest first. */
    messages: arr(ThreadMessage),
    /** The resolved threads, since when, and who resolved each where that is kept. */
    resolved: arr(ThreadResolved),
    /** The lines that are joined to another now, and to which: a comment keeps the line it was written on, and is shown on that one. */
    joined: arr(obj({ ref: str(), into: str() })),
    /** What the caller alone has read: up to `since` nothing is new to them, nor in a thread up to its time. null: not known yet. */
    mine: nullable(obj({ since: int({ min: 0 }), upTo: arr(ThreadTime) })),
  },
  methods: {
    /** Needs the right to write, and the page that has the surface. */
    resolve: method(OnThread, Answer),
    reopen: method(OnThread, Answer),
    /** Everything up to `message` was on the caller's screen. It only ever moves forward, so it may be sent again. */
    read: method(obj({ thread: str(), message: str() }), Answer),
  },
});
