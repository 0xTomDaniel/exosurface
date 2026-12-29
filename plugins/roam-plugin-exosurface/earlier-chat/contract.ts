// The place of an earlier chat: where a surface came from another program, the first entry of its transcript holds the spot above
// all that is said there later. An entry takes the next number and never moves, so what is not there first can never stand first.
// The chat itself comes into a second conversation of the same session, with everything that was said here since copied below it. Pi
// Roam's `setMain` then makes that one the session's chat, and takes it back: the former one stays as it is.
import { arr, bool, int, lit, map, method, nullable, obj, opt, PersonId, Server, Session, SessionId, type Static, str, union, unknown } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { surfacesPlugin } from "../plugin.ts";

/**
 * Data alone: the model never gets it, and no page draws it. `thread`: BB's id of the conversation, "Home" for the person's own;
 * `imported`: when this was written. Pi Roam keeps no version of an entry, so `version` says which form one has.
 */
export const EarlierChatEntry = surfacesPlugin.entry<{ readonly version: 1; readonly from: "bb"; readonly thread: string; readonly imported: string }>("earlier-chat");

/** Stands first in the second conversation, in the place's stead. `digest`: of all `rows` of the old chat; `former`: the session's chat before. */
export const BroughtEntry = surfacesPlugin.entry<{ readonly version: 1; readonly from: "bb"; readonly thread: string; readonly digest: string; readonly rows: number; readonly former: ConversationKey }>("brought-chat");
/** Stands between the old chat and what was said since: the model's request begins here, with a note that there is more. No page draws it. */
export const CutEntry = surfacesPlugin.entry<{ readonly version: 1 }>("brought-cut");

/** Stands among the old turns: what did not come from BB, or what BB showed there in a way of its own. Its words are in its message. */
export const NoteEntry = surfacesPlugin.entry<{ readonly version: 1 }>("brought-note");

/** The most bytes of rows, as JSON, that go in one step: Pi Roam's link takes a mebibyte, in which some of the letters are written twice. A larger row goes alone, and chats.ts makes none that is much larger. */
export const PART = 400_000;
/** How many conversations of one chat may be left, whole but not as the file has it: the first may be chance, a second says that the next would be the same. */
export const SPOILED = 2;
const said = { text: str(), at: int() };
/** A row of the old chat. `at`: when, in milliseconds. `step`: what came of the call of a tool that `exo` has with the same `id`. */
export const Row = union([
  obj({ who: lit("person"), ...said }),
  obj({ who: lit("exo"), ...said, calls: arr(obj({ id: str(), name: str(), args: map(unknown()) })), failed: opt(str()) }),
  obj({ who: lit("step"), ...said, id: str(), name: str(), failed: bool() }),
  obj({ who: lit("summary"), ...said }),
  obj({ who: lit("note"), ...said }),
]);
export type Row = Static<typeof Row>;
const chat = { thread: str({ min: 1, max: 200 }), digest: str({ min: 1, max: 100 }) };
/** One part of a chat: `rows` from the one numbered `from` on, of `total`. `anew`: one more conversation may be begun, however many are spoiled. */
const Part = { ...chat, anew: opt(bool()), from: int({ min: 0 }), total: int({ min: 1 }), rows: arr(Row) };

/** What stands in the transcript. `thread`: that of its place, null without one. `talked`: a message stands there. */
const Stands = obj({ thread: nullable(str()), talked: bool() });
/**
 * A second conversation, read back. `digest`: of the old chat's rows, worked out from the entries that stand there (rows.ts). `rows`: how
 * many of each kind; `first` and `last`: their dates. `said`: how many entries the former
 * chat has, and `copied`: how many of them stand here just so, from the first on; `more`: how many stand here beyond those.
 * `rest`: whether nothing is under way or waits in the session's chat of now, `shown`, where nobody is asked anything either, and in the
 * `former` one.
 */
export const Checked = obj({ digest: str(), rows: obj({ person: int(), exo: int(), step: int(), summary: int(), note: int() }), first: nullable(int()), last: nullable(int()), said: int(), copied: int(), more: int(), rest: obj({ shown: bool(), former: bool() }) });
export type Checked = Static<typeof Checked>;
const Taken = obj({ rows: int(), spoiled: int() });
const methods = {
  /** Only reads. */
  look: method(obj({}), Stands),
  /** Writes the place, unless there is one already, for whichever thread, or a message. Answers what stands there then. */
  place: method(obj({ thread: chat.thread }), Stands),
  /** Only reads: the session's chat, and the former one when an old chat was brought into it. */
  shown: method(obj({}), obj({ main: ConversationKey, former: nullable(ConversationKey) })),
  /**
   * Copies into the chat that is being brought what was said here and is not in it, one part in one step. `left`: there is more.
   * An old chat must stand there whole.
   */
  follow: method(obj(chat), obj({ conversation: ConversationKey, left: bool() })),
  /** Only reads, once `main` is the session's chat on its worker too. */
  check: method(obj({ conversation: ConversationKey, main: ConversationKey }), Checked),
};

/** `look`, `place` and `shown` are for a person who may write on the surface, the rest for one who may also choose its chat. */
export const EarlierChat = surfacesPlugin.remote("earlier-chat", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    ...methods,
    /**
     * Adds a part of the chat of the place's thread, in one step. One that does not go on where the chat stands changes nothing. The
     * answer is how many rows stand then, and how many conversations were `spoiled`: those rows stand there whole, but do not read back
     * to the digest, so they are left, seen by nobody, and the chat goes into a new one; with `SPOILED` of them no other is begun but `anew`.
     */
    bring: method(obj(Part), Taken),
  },
});
/** The same on the session's worker, which has the transcript, for the server alone. */
export const EarlierChatOnWorker = surfacesPlugin.remote("earlier-chat-on-worker", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: { ...methods, bring: method(obj({ ...Part, by: obj({ person: PersonId, name: str() }) }), Taken) },
});
