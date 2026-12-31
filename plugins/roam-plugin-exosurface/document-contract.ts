// What the plugin offers a page and Exo: a surface, and the words of each of its blocks. Data only, so every facet can
// import it.
import {
  arr,
  bool,
  int,
  lit,
  map,
  method,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  Server,
  SessionId,
  str,
  TextAnchor,
  union,
  unknown,
} from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "./plugin.ts";

const Author = union([obj({ kind: lit("person"), person: str(), name: str() }), obj({ kind: lit("exo"), session: str() })]);
const about = {
  type: str(),
  value: map(unknown()),
  /** The texts it has: "" its main words. */
  slots: arr(str()),
  priority: nullable(oneOf("high", "medium", "low")),
  /** `group`: kept as one with the other blocks of that name. `open`: a line of it that Exo may write in: always, or until a person does. */
  keep: nullable(obj({ what: oneOf("words", "value"), by: Author, group: opt(str()), open: opt(oneOf("always", "untyped")) })),
  /** Exo put it there and no person has changed its contents since; `why` in Exo's words, when it gave some. */
  added: opt(obj({ why: opt(str()) })),
  author: Author,
  changedBy: Author,
  at: int({ min: 0 }),
  changedBefore: nullable(obj({ at: int({ min: 0 }), by: Author })),
  moves: arr(obj({ at: int({ min: 0 }), by: Author })),
};
const block = {
  ref: str(),
  parent: nullable(str()),
  ...about,
  /** The revision its words last changed in, and the one an operation last changed it in, words included. 0 is never. */
  typed: int({ min: 0 }),
  other: int({ min: 0 }),
};
/** A block with every text it has, by slot. Where a page has a `SurfaceWords` open, that one is right about its words. */
const Shown = obj({ ...block, words: map(str()) });
const Unread = obj({ ok: lit(false), reason: str() });
/** A surface as it stands, in reading order. */
const Surface = union([
  obj({ ok: lit(true), revision: int({ min: 0 }), blocks: arr(Shown) }),
  Unread,
]);
/** What changed after a revision: the order when it did, else null, the blocks, and the refs of those that went. */
const Changes = union([
  obj({ ok: lit(true), revision: int({ min: 0 }), order: nullable(arr(str())), blocks: arr(Shown), gone: arr(str()) }),
  Unread,
]);
/** The blocks someone removed that are not back, newest first: each as it was when it went, with its words then, where it stood and all that went inside it, in reading order. */
const Removed = union([
  obj({
    ok: lit(true),
    revision: int({ min: 0 }),
    blocks: arr(obj({ ref: str(), block: obj(about), words: map(str()), held: arr(obj({ ref: str(), type: str(), parent: nullable(str()), words: map(str()) })), place: obj({ parent: nullable(str()), before: nullable(str()) }), by: Author, when: str(), cause: nullable(str()) })),
  }),
  Unread,
]);

/** `priority`, `keep`: none when it has none; of a Keep, what of it is kept. */
const State = nullable(obj({ type: str(), value: map(unknown()), words: map(str()), parent: nullable(str()), priority: opt(oneOf("high", "medium", "low")), keep: opt(oneOf("words", "value")) }));
const did = {
  rounds: arr(int({ min: 0 })),
  blocks: arr(obj({ ref: str(), before: State, after: State, moved: bool(), why: opt(str()), whyMoved: opt(str()), place: nullable(obj({ parent: nullable(str()), before: nullable(str()) })) })),
  /**
   * What Exo wrote in comments for it, the oldest first. `on`: the line it shows on now, null when that is gone. `answered`:
   * someone wrote after it, so it stays when the rest is taken back. `own`: it is in the thread of the act itself.
   */
  comments: arr(obj({ id: str(), on: nullable(str()), text: str(), answered: bool(), own: bool() })),
};
/**
 * All that Exo did for one act of a person's and that is still its doing, in whichever rounds: `blocks` as in `Round`. `on`
 * is the line the act was about, or the one its words are in now; null when it was about none, or, as `gone` says, that line
 * is gone. `at`: when the act was saved.
 */
const Response = obj({
  cause: str(), kind: oneOf("edit", "comment", "request", "choice", "press"), name: str(),
  on: nullable(str()), gone: bool(), thread: opt(str()), at: int({ min: 0 }), ...did,
});
/**
 * What Exo's latest round, with every round that shares a cause with it, did that is still its doing: each block as it was
 * before the round's first act on it, null for one it made, and as its last one left it, null for one it removed, which
 * would go back to `place`. `why`: Exo's reason for its contents now or for its removal, `whyMoved` for its place, when it gave one, but for one it made: that is in the block's `added`. In reading order, then the removed ones, each with what it held as one. No `rounds`: Exo did nothing yet.
 * `responses`: the same by the acts it was for, when they were several; one that was taken back is not among them.
 */
const Round = union([
  obj({
    ok: lit(true),
    revision: int({ min: 0 }),
    ...did,
    responses: opt(arr(Response)),
  }),
  Unread,
]);
const Responses = union([obj({ ok: lit(true), revision: int({ min: 0 }), responses: arr(Response) }), Unread]);

/** One edit of an operation. Which blocks may stand where and what may change is the document module's to say. */
const Edit = union([
  /** Exact words, once in the text now; empty `old` gives a text without words its first ones, its only edit in the operation. */
  obj({ do: lit("text"), ref: str(), slot: opt(str()), old: str(), new: str() }),
  /**
   * No `value` takes the field away. `words` are the first ones of texts this adds to the block, or to a row (`ref`) of its items.
   * `seen`: the revision a person began to write the value on, before the operation's own; no page keeps it on the device.
   */
  obj({ do: lit("value"), ref: str(), field: str(), value: opt(unknown()), seen: opt(int({ min: 0 })), words: opt(arr(obj({ ref: opt(str()), slot: str(), text: str() }))) }),
  /**
   * Turns a line, any text or input, into another, or a plain one without words into a divider; its ref, place, Keep,
   * priority and main words stay. `words` are the first ones of the texts the new kind adds.
   */
  obj({ do: lit("turn"), ref: str(), block: obj({ type: str(), text: bool(), value: map(unknown()) }), words: opt(map(str())) }),
  /** `block` is a `BlockBody` (editor/blocks.ts) with its ref. `words` names each text it has, with its first words: "" is its main one. */
  obj({
    do: lit("insert"),
    block: obj({ ref: str(), type: str(), text: bool(), value: map(unknown()) }),
    words: map(str()),
    parent: nullable(str()),
    before: nullable(str()),
  }),
  /** Moves the block with all it holds, and a heading with its section. */
  obj({ do: lit("move"), ref: str(), parent: nullable(str()), before: nullable(str()) }),
  /** Takes back the operation of that id: the caller's own, or for a person else Exo's. The only edit of its operation. */
  obj({ do: lit("undo"), operation: str({ min: 1 }) }),
  /** Takes back what Exo did to those blocks in those rounds, for a person: all of them, or none when one is refused. What someone changed again on a block stays theirs and the rest of it goes back; one where nothing else of Exo's is left is refused. With `cause`, only what it did for that act. `comments`: with them what it wrote there, but for each that someone answered; there may be nothing else to take back. The only edit of its operation. */
  obj({ do: lit("undo"), rounds: arr(int({ min: 0 })), refs: arr(str()), cause: opt(str()), comments: opt(arr(str(), { min: 1 })) }),
  obj({ do: lit("remove"), ref: str() }),
  /** Puts back a removed block with what went with it, as near as it can to where it stood. The only edit of its operation. */
  obj({ do: lit("putBack"), ref: str() }),
  /**
   * Splits a line at a character of its main words, the first of the new block `made`; null is the end. A mark that has no
   * place in the text any more is `changed`. The only edit of its operation, as `join` is.
   */
  obj({ do: lit("split"), ref: str(), at: nullable(TextAnchor), made: str() }),
  /** Puts the words of `ref` at the end of `into`; `ref` goes. `without`: the words left out at the end of `into` and at the start of `ref`, as they stand there now. `between`: blocks between the two that are removed with it. */
  obj({ do: lit("join"), ref: str(), into: str(), without: opt(obj({ into: str(), ref: str() })), between: opt(arr(str(), { min: 1 })) }),
  /** `seen`: the revision a person began to choose it on, as for a value. */
  obj({ do: lit("priority"), ref: str(), priority: nullable(oneOf("high", "medium", "low")), seen: opt(int({ min: 0 })) }),
  /** `with`: the blocks beside it that are kept as one group with it. Null on any block of a group ends all of it. */
  obj({ do: lit("keep"), ref: str(), keep: nullable(oneOf("words", "value")), with: opt(arr(str(), { min: 1 })) }),
]);
/** A time, an amount with its unit, or the words in the place of one: a `FieldValue` (editor/blocks.ts) but a state. Or a line's priority, null for none. */
const Said = union([obj({ priority: nullable(oneOf("high", "medium", "low")) }), obj({ time: str() }), obj({ number: num(), unit: str(), as: opt(str()) }), obj({ words: str() })]);
/** Exo's value beside a person's, which stands. `field`: "value", a cell of a step or a row, `cell:<field>`, or "priority". `at`: the revision it was ruled on. */
export const Suggested = obj({ ref: str(), field: str(), value: Said, at: int({ min: 0 }) });
const Refusal = obj({
  ok: lit(false),
  code: oneOf("kept", "gone", "place", "moved", "invalid", "changed", "busy", "unreadable", "denied", "elsewhere"),
  say: str(),
  revision: int({ min: 0 }),
});
/** One page of a person's, by an id of the page's own. */
const Page = str({ min: 1, max: 200 });
const Taken = { ok: lit(true), revision: int({ min: 0 }), repeated: bool() };

/** The live document of a session's surface, which has no other id than the session's. Reading it, and writing it, asks who may. */
export const SurfaceDocument = surfacesPlugin.remote("surface-document", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  /** Who may read the session may hold it (surfaces.ts). */
  admission: obj({}),
  state: {
    /** What a page that follows needs to know whether to ask for `changes`. */
    live: obj({
      /** The working revision. */
      revision: int({ min: 0 }),
      /** The newest one that was more than typing. */
      other: int({ min: 0 }),
      /** The blocks changed last, newest first, at most 32. */
      recent: arr(obj({ ref: str(), typed: int({ min: 0 }), other: int({ min: 0 }) })),
      /** `recent` names every block still there that changed after this revision. */
      since: int({ min: 0 }),
      /** Why the saved work cannot be read; null when it can. */
      problem: nullable(str()),
      /** Whether the caller may edit now; null while Pi Roam does not say. */
      mayEdit: nullable(bool()),
      /** Exo's values that stand beside a person's, one a value at most. In no save: a restart of the server ends them. */
      suggestions: arr(Suggested),
    }),
  },
  methods: {
    /**
     * Takes every edit or none, once for each `id`: a retry sends the same one. `round` names Exo's run within the session:
     * every operation of Exo's has one and no person's does; `cause` is what the operation answers. `page` is the page a person sends it from: theirs
     * always, never Exo's. One that is not open any more is told `elsewhere`.
     */
    operate: method(
      obj({ id: str({ min: 1 }), seen: int({ min: 0 }), round: opt(int({ min: 0 })), cause: opt(str()), page: opt(Page), edits: arr(Edit, { min: 1 }) }),
      union([obj(Taken), Refusal]),
    ),
    /** Lets Exo's suggestion go, for everybody, when `value` is still the one that stands there. It changes nothing on the surface. `page` as in `operate`. */
    letGo: method(obj({ ref: str(), field: str(), value: Said, page: opt(Page) }), union([obj({ ok: lit(true) }), Refusal])),
    /** Records the finished change as one immutable version, or names the one its author has at this revision; null only for one sent again from before every block had its form in a version. `page` as in `operate`. */
    finish: method(obj({ id: str({ min: 1 }), page: opt(Page) }), union([obj({ ...Taken, version: nullable(str()) }), Refusal])),
    /**
     * Ends Exo's `round`: records one version when the round changed the surface since its last one, else none, `version`
     * null. Safe to send again; a round that goes on is ended again.
     */
    endRound: method(obj({ round: int({ min: 0 }) }), union([obj({ ...Taken, version: nullable(str()) }), Refusal])),
    /** A recorded version, exactly as it was recorded; null when there is none of that id. */
    version: method(
      obj({ id: str() }),
      nullable(obj({ id: str(), revision: int({ min: 0 }), author: Author, time: str(), messages: arr(unknown()) })),
    ),
    /** The surface now, words and all, from one save. */
    read: method(undefined, Surface),
    /** Everything that changed after `since`, however long ago that was. */
    changes: method(obj({ since: int({ min: 0 }) }), Changes),
    /** What someone removed: one entry for a block with what it held. No joined line, closed column or what an undo took away. */
    removed: method(undefined, Removed),
    /** What Exo did last. */
    round: method(undefined, Round),
    /** What Exo ever did for the acts about the line `ref`, the oldest act first: each comment, request, edit and press that has something left to show. */
    responses: method(obj({ ref: str() }), Responses),
  },
});

/** The members of a block's shared text. */
export const Words = surfacesPlugin.text("words");

/** One text of one block, as an editor on `page` holds it: Roam's own collaborative text, one for all pages, saved by our store. */
export const SurfaceWords = surfacesPlugin.remote("block-words", {
  version: 1,
  params: { session: SessionId, ref: str(), slot: str(), page: Page },
  hostAddress: () => Server(),
  /** Who may read the session may hold its texts (surfaces.ts). */
  admission: obj({}),
  state: { ...Words.state },
  methods: { ...Words.methods },
  events: { ...Words.events },
});

/** Serves the texts and nothing else (surface-text.ts, use 4): no one makes, sees, opens or is granted a thing of it. */
export const SurfaceTextsKind = surfacesPlugin.thing("surface-texts", { version: 1, ticks: {} });
