// The Exo surface of a session, as every host sees it. The session's id is the surface's id. Data only.
import {
  arr,
  bool,
  int,
  lit,
  method,
  nullable,
  obj,
  oneOf,
  opt,
  Server,
  Session,
  type RequestId, SessionId,
  type Static,
  str,
  union,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice, switchSchemas, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import type { CauseId, CauseState, Undelivered } from "./editor/exo-on-surface.ts";
import { Change, Comment, Found, Insert, Look, Mark, Move, Reading, Remove, Replied, Reply, Resolve, Revised, Search, Value, Write } from "./exo-form.ts";
import { surfacesPlugin } from "./plugin.ts";

/** The view that shows a session's surface. */
export const SurfaceView = surfacesPlugin.view("surface");

/** A person's act as the session's transcript keeps it: `cause` is its dispatch row's. */
export const ActEntry = surfacesPlugin.entry<Static<typeof ActData>>("act");
/** What it keeps. Pi Roam has no version and no step for it, and older turns are read back by it: it stays as it is, and what is new gets an entry of its own. */
export const ActData = obj({ cause: str<CauseId>() });

/** A failed act that its person asks again. `changes`: what they had finished before it, as Exo read it; "" with none. */
export const Repeated = obj({ cause: str<CauseId>(), changes: str() });
export type Repeated = Static<typeof Repeated>;
/** Exo's conversation, on the session's worker, for the server alone. */
const Standing = oneOf("running", "failed", "wentOn", "over");
export type Standing = Static<typeof Standing>;
export const ExoConversation = surfacesPlugin.remote("exo-conversation", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    /**
     * Takes these acts' words out of what the model is given from its next turn on: they come again with an act under `cause`.
     * All else stays, and the session's transcript keeps the words. Again under the same cause, or for an act Exo never got, it changes nothing.
     */
    askedAgain: method(obj({ cause: str<CauseId>(), acts: arr(Repeated) }), obj({})),
    /** Tells the server once more how the last turn ended, if it was stopped or broke. Not `kept`: to be asked again. `broke`: it broke, and nobody stopped it. */
    tellBroken: method(obj({}), obj({ kept: bool(), broke: bool() })),
    /**
     * Has Exo go on with what waits behind a turn that is over; `next`: the first act that does, asked for once. `busy`: a turn is
     * under way, and `nothing`: none waits, so nothing is said to Exo.
     */
    goOn: method(obj({ next: str<CauseId>() }), obj({ did: oneOf("asked", "busy", "nothing") })),
    /** Answers once nothing of before a Delete can go on (home/trash/worker.ts): what is sent after it is no part of what is stopped. */
    free: method(obj({}), obj({})),
    /** Takes out of Pi Roam's queue every look that is to be called back (looks-back.ts), and answers once the server has that saved. */
    looksBack: method(obj({}), obj({})),
    /** The acts that the turn under way answers: none without one, or when someone's own words are in it too. It only reads. */
    underWay: method(obj({}), obj({ causes: arr(str<CauseId>()) })),
    /**
     * Has the last turn go on where its model failed, or where `endSilent` ended it, as the same round and with what it did
     * standing, once the conversation has `model`. `task`: the request it ended at. Once for each, also after a worker or a server starts again. `went`: it goes on by this call.
     * Not when the conversation does not have `model` within half a minute.
     */
    wentOn: method(obj({ task: int(), model: ModelChoice }), obj({ went: bool() })),
    /** How the request `task` stands, before anything is done about it. */
    standing: method(obj({ task: int() }), obj({ is: Standing })),
    /** Ends the request `task`, which its model has sent nothing for. False, and nothing ended, when the model sends or has answered, or a tool is at work. */
    endSilent: method(obj({ task: int() }), obj({ ended: bool() })),
  },
});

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

const by = union([obj({ kind: lit("person"), person: str(), name: str() }), obj({ kind: lit("exo"), session: SessionId })]);
const Failure = obj({ failed: oneOf("notStarted", "broke", "undelivered"), say: str() });
/** The kinds of what Exo is at that the live line has words for (editor/doing-line.tsx). `works`: any other. */
const ACTIVITIES = ["shortens", "retries", "thinks", "answers", "reads", "searches", "changes", "moves", "removes", "inserts", "comments", "replies", "resolves", "reopens", "readsFile", "writesFile", "runs", "issue", "pull", "helper", "sets", "works"] as const;
/** `says`: plain words that go with it, checked where they were read: Exo's own headline, the words sought, a file's name, a number. `ref`: the block it is about, whose words the page has. */
export const Activity = obj({ kind: oneOf(...ACTIVITIES), says: opt(str()), ref: opt(str()) });
export type Activity = Static<typeof Activity>;
/**
 * What Exo is at now, read on the session's worker from Pi Roam's own state of the turn (exo-activity.ts), and saved nowhere. null:
 * neither a turn nor a compaction goes on. To hold it starts a worker that sleeps: only while Exo listens to the reader, works or has something waiting.
 */
export const ExoActivity = surfacesPlugin.remote("exo-activity", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: { now: nullable(Activity) },
  ticks: { read: { gives: ["now"] } },
  // Pi Roam's page would hold it for 30 s more, and the worker awake with it.
}, { linger: false });

/** Exo's helpers at work, and those that failed, with why in `failed`. `name`: null when Exo gave one that may not stand on a page. */
export const Helpers = arr(obj({ name: nullable(str()), failed: opt(str()) }));
export type Helpers = Readonly<Static<typeof Helpers>>;

/** What Exo is doing on a surface: `ExoOnSurface` of editor/exo-on-surface.ts, which says what each part means. */
const Report = obj({
  working: bool(),
  paused: bool(),
  helpers: opt(Helpers),
  at: nullable(obj({ ref: str(), doing: oneOf("reading", "writing"), since: str() })),
  causes: arr(obj({
    cause: str<CauseState["cause"]>(),
    kind: oneOf("edit", "comment", "request", "choice", "press"),
    author: by,
    ref: nullable(str()),
    thread: opt(str()),
    saved: str(),
    ended: opt(str()),
    state: union([oneOf("saved", "taken", "done", "answered", "nothingToAdd", "stopped"), Failure]),
  })),
  undelivered: arr(obj({ cause: str<Undelivered["cause"]>(), text: str() })),
});
export type Report = Static<typeof Report>;
/** The report, live, for whoever may read the surface. */
export const SurfaceReport = surfacesPlugin.remote("exo-on-surface", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { exo: Report },
  methods: {},
});

/** How a round of Exo's was over: it came to its end, a person stopped it, or it broke. */
export const Over = obj({ round: int(), causes: arr(str<CauseId>()), how: oneOf("ended", "stopped", "broke") });
export type Over = Static<typeof Over>;

/**
 * What a change of Exo's comes with: its own id, the same when it is sent again, the round it was made in, and the act it
 * answers: the round's first, none when no person's act on the surface began the round. `causes`: every act of the round so
 * far, one of which a change may name instead (`answers`). `late`: acts whose turns are over, for each report in the round those
 * of the turn that sent its helper (asked-for.ts): one of them may be named too, and one answer settles that report for all of them.
 */
const byExo = { id: str({ min: 1 }), round: int({ min: 0 }), cause: opt(str<CauseId>({ min: 1 })), causes: opt(arr(str<CauseId>())), late: opt(arr(arr(str<CauseId>()))) };
/**
 * How a person's act comes. `cause`: the act's own id, the same when it is delivered again. `page`: the page it is made on
 * (`SurfacePlace`); one that lost the surface fails with `elsewhere`, as its typing does.
 */
const byPerson = { cause: str({ min: 1, max: 200 }), page: str({ min: 1, max: 200 }) };
/** What a person's act is answered. `again`: it could not be saved now, and the same act may be sent again. `say`: why not, for the person. */
const NotActed = obj({ ok: lit(false), again: bool(), say: str() });
const Acted = union([obj({ ok: lit(true) }), NotActed]);
/**
 * What a person finished before an act, by the page that saw them finish it: the `finished` blocks by their refs, in reading order,
 * and `at`, the revision the page had saved when it asked.
 */
const at = int({ min: 0 });
const finished = arr(str());
/** `finished` and `at` as in `look`: what was finished just before an act goes along, in the act's one turn. */
const before = { at: opt(at), finished: opt(finished) };
/**
 * One version in the list: who made it and when, and in which act, `act`, the id of the operation or finish. `cause`: the act of a person's that
 * Exo made it for, and `for` what that was, with the words of the block it was about. `did`: what it changed since the version before it,
 * `many` blocks, or one by its `words`; null when that cannot be told plainly, or is nothing a version holds, as a priority.
 * `unreadable`: what is stored of it says neither who made it nor when.
 */
const VersionLine = union([obj({ id: str(), revision: int(), unreadable: lit(true) }), obj({
  id: str(), revision: int(), author: by, time: str(), act: nullable(str()), cause: nullable(str()),
  did: nullable(obj({ did: oneOf("added", "changed", "removed", "moved", "ticked", "unticked"), many: int({ min: 1 }), words: nullable(str()) })),
  for: nullable(obj({ kind: oneOf("edit", "comment", "request", "choice", "press"), name: str(), words: nullable(str()) })),
})]);
/** `typed`: where a person typed last, `ago` milliseconds, or types now; no `by` where it is not sure who. */
export const Viewed = obj({ view: str(), typed: opt(obj({ ref: str(), by: opt(str()), ago: int(), isNow: bool() })) });
export type Viewed = Static<typeof Viewed>;
/** Which of Exo's comments: those from before the time `before` that have at least `held` of `words`. */
export const SaidAsked = obj({ words: str(), held: int({ min: 1 }), before: opt(int()) });
export type SaidAsked = Static<typeof SaidAsked>;
/** Those that have the most of the words, `held`, the newest first. `at`: the time in milliseconds. `blockGone`: the block it is on is no longer on the surface. */
export const SaidByExo = obj({ revision: int(), held: int(), found: arr(obj({ thread: str(), at: int(), words: str(), blockGone: opt(lit(true)) })) });
export type SaidByExo = Static<typeof SaidByExo>;
/** Who answered a question of Exo's in its sheet, and when, in milliseconds. No `who`: Pi Roam no longer has the name. */
export const Answerer = obj({ who: opt(str()), at: int() });
/** What is done on a session's live document beside editing it in place: a person's acts for Exo, and Exo's reading and changes. */
export const SurfaceActs = surfacesPlugin.remote("surface-acts", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    /**
     * Pauses Exo on the surface, or resumes it, for whoever may edit. A look that Exo has not begun by then is called back, and
     * neither that nor what was changed meanwhile is sent on resuming. `page` as in every act. Which it is, `SurfaceReport` says.
     */
    pause: method(obj({ page: byPerson.page, paused: bool() }), Acted),
    /** Keeps the press of button `ref`, with the values it offers as saved. */
    press: method(obj({ ...byPerson, ...before, ref: str() }), Acted),
    /**
     * Makes `picked` all that is picked in the choice `ref`, options by their refs, and keeps that as an act for Exo, in one save
     * or not at all. The change is the person's operation `cause`, saved in `revision`.
     */
    pick: method(obj({ ...byPerson, ...before, ref: str(), picked: arr(str()) }), union([obj({ ok: lit(true), revision: int() }), NotActed])),
    /**
     * Keeps a person's request in their own words, about block `ref` or the whole surface. With `line`, for one about the whole
     * surface, its words stand there too: a new plain line `line.ref` under `parent`, before its child `before` (null: last),
     * in the same save, or neither is kept. With `about`, the words are about these blocks, in reading order, and stand nowhere on
     * the surface: `ref` is null and there is no `line`. While one of them is gone it is refused.
     */
    request: method(obj({ ...byPerson, ...before, text: str(), ref: nullable(str()), about: opt(arr(str(), { min: 1 })), line: opt(obj({ ref: str({ min: 1, max: 200 }), parent: nullable(str()), before: nullable(str()) })) }), Acted),
    /**
     * Keeps a person's comment in its thread, and the act for Exo with it: a new thread on `block`, its id made by the page, or
     * a reply in one that is there. `message`: the message's own id, made by the page. Under a new cause, a reply that is there
     * already, the same person's with the same words, is asked again: it stays once in its thread.
     */
    comment: method(obj({ ...byPerson, ...before, message: str({ min: 1, max: 200 }), text: str(), on: union([obj({ block: str(), thread: str({ min: 1, max: 200 }) }), obj({ thread: str() })]) }), Acted),
    /**
     * Has Exo look at what its person finished, in one version and one turn. A block that
     * is as Exo last knew it is not told. With none left, or while Exo is paused, it is ok and nothing is kept.
     */
    look: method(obj({ ...byPerson, at, finished }), Acted),
    /** The versions of the surface, the newest first, a part at a time: `next` goes in `after`, null when there are no more; `day`: from the last one of that day or before it on. Reading them, and one of them by `read`, changes nothing. */
    versions: method(obj({ after: opt(str()), day: opt(str()) }), obj({ versions: arr(VersionLine), next: nullable(str()) })),
    /**
     * Brings the version `version` back, or with `ref` that block of it alone, as the person's one operation `cause`, which `undo` takes back
     * whole. The surface as it was has a version of its own first, and it has one after. A block added since goes to Removed, unless it is kept.
     * `refs`: every block it changed, for the page to have Exo look at; none when all was so already.
     */
    bringBack: method(obj({ ...byPerson, version: str({ min: 1 }), ref: opt(str({ min: 1 })) }), union([obj({ ok: lit(true), revision: int(), refs: arr(str()) }), NotActed])),
    read: method(Look, Reading),
    search: method(Search, Found),
    /** What stands on the surface now, as JSON, for the turn `round` of these acts (`starting` of exo-form.ts): the section Exo works in, else those the acts are about, whole, all of them while it works in one of several, and the index of all, with who else changed what after `since`, when Exo last answered in the turn before. It says nothing of where Exo reads. */
    view: method(obj({ round: int(), since: opt(int()), causes: arr(str<CauseId>()) }), Viewed),
    /** What Exo wrote in comments and replies with these words and is not taken back, for the rest of its search (said.ts). It says nothing of where Exo reads. */
    said: method(SaidAsked, SaidByExo),
    /** Who answered each of these requests of this session's Exo, in their order; null for one that is not its own, has no answer or is gone. */
    whoAnswered: method(obj({ requests: arr(str<RequestId>()) }), arr(nullable(Answerer))),
    insert: method(obj({ ...byExo, asked: Insert }), Revised),
    change: method(obj({ ...byExo, asked: Change }), Revised),
    remove: method(obj({ ...byExo, asked: Remove }), Revised),
    move: method(obj({ ...byExo, asked: Move }), Revised),
    value: method(obj({ ...byExo, asked: Value }), Revised),
    /** Exo's sections written back as a whole: what is different, as one change. Nothing is saved when nothing is. */
    write: method(obj({ ...byExo, asked: Write }), Revised),
    /** Keeps blocks, stops keeping them, and sets their priority. */
    mark: method(obj({ ...byExo, asked: Mark }), Revised),
    /** Puts a reply of Exo's in a thread: the answer to the comments there. */
    reply: method(obj({ ...byExo, asked: Reply }), Replied),
    /** Begins a thread of Exo's on a block, named by the change's id. It answers an act that is no comment. */
    commentByExo: method(obj({ ...byExo, asked: Comment }), Replied),
    /** Resolves a thread or opens it again. One that a person has written in: only in a turn with a person's comment or request. */
    resolve: method(obj({ ...byExo, asked: Resolve }), Replied),
    /** Keeps the words a round ended with, until Exo answers on the surface. Not `kept`: it could not be saved now, and is to be sent again. `open`: the acts of the round that have no answer yet; `unasked` when only finished edits are in it, which ask for none; null when it has answered and the words are nothing to keep. */
    ended: method(Ended, obj({ kept: bool(), open: nullable(union([arr(OpenAct), lit("unasked")])) })),
    /** The acts that the words a round ends with are for, in the order given: each that is in the round, and of those that a report goes back to one, the first without an answer of its own, else the first that asked. One of a finished edit asks nothing beside others. */
    owed: method(obj({ asked: arr(union([str<CauseId>(), arr(str<CauseId>())])) }), obj({ causes: arr(str<CauseId>()) })),
    /** Whether one of these acts of a round is not over. `kept` as above. */
    isOpen: method(obj({ causes: arr(str<CauseId>()) }), obj({ kept: bool(), open: bool() })),
    /** Exo began a round that answers these acts. Told again it changes nothing. `kept` as above. */
    began: method(obj({ causes: arr(str<CauseId>()) }), obj({ kept: bool() })),
    /** The looks that Exo is not to begin, or not any more, since it is or was paused, as far as the server knows; mostly none. null: to be asked again in a moment. */
    looksToCallBack: method(obj({}), obj({ looks: nullable(arr(str<CauseId>())) })),
    /** What the worker found of those: `back` never come, Exo is at the `begun`, and the turn of the `over` is over. `kept` as above. */
    looksFound: method(obj({ back: arr(str<CauseId>()), begun: arr(str<CauseId>()), over: arr(str<CauseId>()) }), obj({ kept: bool() })),
    /** That round is over, and so is each of its acts, once: told again it changes nothing. Of acts that were all over before it tells only that the words it left are not on the surface. `kept` as above. */
    over: method(Over, obj({ kept: bool() })),
  },
});

/** Exo's surface tools, each switchable in a place's settings. */
export const SURFACE_TOOLS = ["read", "search", "insert", "change", "remove", "move", "value", "write", "mark", "reply", "comment"] as const;
const V2 = switchSchemas(["read", "search", "insert", "change", "remove", "move", "value", "write", "reply"]);
const V3 = switchSchemas(SURFACE_TOOLS);
const SurfaceToolsV1 = surfacesPlugin.thing("tools", toolSwitches(["read", "search", "insert", "change", "remove", "move", "value", "reply"], "Exosurface"));
/** Version 2 has the switch of `write`. */
const SurfaceToolsV2 = SurfaceToolsV1.evolve(
  (kind) => kind.state("disabled", V2.Disabled).method("switchTool", obj({ tool: V2.Tool, on: bool() }), V2.Disabled),
  { input: obj({ disabled: V2.Disabled }) },
);
/** Version 3 has those of `mark` and `comment`. */
export const SurfaceToolsKind = SurfaceToolsV2.evolve(
  (kind) => kind.state("disabled", V3.Disabled).method("switchTool", obj({ tool: V3.Tool, on: bool() }), V3.Disabled),
  { input: obj({ disabled: V3.Disabled }) },
);
