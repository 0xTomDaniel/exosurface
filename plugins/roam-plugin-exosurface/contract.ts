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
import type { CauseId, CauseState } from "./editor/exo-on-surface.ts";
import { Change, Found, Insert, Look, Reading, Replied, Reply, Revised, Search } from "./exo-form.ts";
import { surfacesPlugin } from "./plugin.ts";

/** The view that shows a session's surface. */
export const SurfaceView = surfacesPlugin.view("surface");

/** A person's act as the session's transcript keeps it: `cause` is its dispatch row's. */
export const ActEntry = surfacesPlugin.entry<{ cause: CauseId }>("act");

/** A round, one turn of Exo's, that ended with words outside the surface. `round`: its run's first entry; `causes`: the acts it answers. */
export const Ended = obj({ round: int(), causes: arr(str<CauseId>()), text: str() });
export type Ended = Static<typeof Ended>;

/** An act Exo has not answered yet, named as Exo got it. */
export const OpenAct = obj({ kind: str<CauseState["kind"]>(), ref: nullable(str()), thread: opt(str()) });
export type OpenAct = Static<typeof OpenAct>;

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
/** What a person's act is answered. `again`: it could not be saved now, and the same act may be sent again. `say`: why not, for the person. */
const Acted = union([obj({ ok: lit(true) }), obj({ ok: lit(false), again: bool(), say: str() })]);
/**
 * What a person finished before an act, by the page that saw them finish it: the `finished` blocks by their refs, in reading order,
 * and `at`, the revision the page had saved when it asked.
 */
const at = int({ min: 0 });
const finished = arr(str());
/** `finished` and `at` as in `look`: what was finished just before an act goes along, in the act's one turn. */
const before = { at: opt(at), finished: opt(finished) };
/** What is done on a session's live document beside editing it in place: a person's acts for Exo, and Exo's reading and changes. */
export const SurfaceActs = surfacesPlugin.remote("surface-acts", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    /** Whether Exo is paused here, for everybody on the surface: no finished change starts a turn of Exo's. */
    paused: bool(),
  },
  methods: {
    /**
     * Pauses Exo on the surface, or resumes it, for whoever may edit. What was changed meanwhile is not sent on
     * resuming. `page` as in every act.
     */
    pause: method(obj({ page: byPerson.page, paused: bool() }), Acted),
    /** Keeps the press of button `ref`, with the values it offers as saved. */
    press: method(obj({ ...byPerson, ...before, ref: str() }), Acted),
    /** Keeps a person's request in their own words, about block `ref` or the whole surface. */
    request: method(obj({ ...byPerson, ...before, text: str(), ref: nullable(str()) }), Acted),
    /**
     * Keeps a person's comment in its thread, and the act for Exo with it: a new thread on `block`, its id made by the page, or
     * a reply in one that is there. `message`: the message's own id, made by the page.
     */
    comment: method(obj({ ...byPerson, ...before, message: str({ min: 1, max: 200 }), text: str(), on: union([obj({ block: str(), thread: str({ min: 1, max: 200 }) }), obj({ thread: str() })]) }), Acted),
    /**
     * Has Exo look at what its person finished, in one version and one turn. A block that
     * is as Exo last knew it is not told. With none left, or while Exo is paused, it is ok and nothing is kept.
     */
    look: method(obj({ ...byPerson, at, finished }), Acted),
    read: method(Look, Reading),
    search: method(Search, Found),
    insert: method(obj({ ...byExo, asked: Insert }), Revised),
    change: method(obj({ ...byExo, asked: Change }), Revised),
    /** Puts a reply of Exo's in a thread: the answer to the comments there. */
    reply: method(obj({ ...byExo, asked: Reply }), Replied),
    /** Keeps the words a round ended with, until Exo answers on the surface. Not `kept`: it could not be saved now, and is to be sent again. `open`: the acts of the round that have no answer yet; null when it has answered and the words are nothing to keep. */
    ended: method(Ended, obj({ kept: bool(), open: nullable(arr(OpenAct)) })),
  },
});

/** Exo's surface tools, each switchable in a place's settings. */
export const SURFACE_TOOLS = ["read", "search", "insert", "change", "reply"] as const;
export const SurfaceToolsKind = surfacesPlugin.thing("tools", toolSwitches(SURFACE_TOOLS, "Exosurface"));
