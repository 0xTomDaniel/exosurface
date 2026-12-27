// THE ONE FILE that leans on what Pi Roam 1.11.0 does and its documentation does not promise, accepted for #425 with Pi Roam
// pinned at exactly 1.11.0. Every such use, with where Pi Roam does it (dist/src/) and the test that fails when an update
// changes it. After an update all of them are checked again; none is worked around here.
// 1. A text's own name in the thing's place. A source is told its thing, never the text's key, so a block's text goes by a
//    name of ours (`nameOf`) and no key; our store takes the texts away, Pi Roam cannot.
//    things/thing-text.js (makeOwner); test/roam-contract.test.ts, "a source is told ..."
// 2. The text on a log of ours. A source must hand over a live log, which only an object can make: the text's own does, by
//    its `self` (use 9); without one the text refuses to start. It never falls back to Pi Roam's own store, which would save
//    words without asking Keep. things/text-source.js (documentSource); the same test.
// 3. An edit of nothing first, then the words as the text's next single step, under one hold of the text: the first makes the
//    author a client, so the second is one step, run once, in our save. things/thing-text.js (serverEdit); the same test.
//    All edits an author has waiting share the first one's call for it (ownClient): when that caller leaves, the others
//    fail as if they had, and we try again. test/save.test.ts, "of one author's two edits ..."
// 4. A kind nobody can make (`SurfaceTextsKind`). Only `thingServer` serves a text's owner, for a kind of the plugin's.
//    things/thing-server.js:36; test/roam-contract.test.ts, "a text is served only ...", and test/texts-kind.test.ts
// 5. SessionRemoved, by which Pi Roam's sessions plugin says that a session was deleted for good; its name and status are not
//    settled. A step that fails, or that the server's end cut off, is run again, and archiving calls none (`whenRemoved`).
//    plugins/sessions/contract.server.js, store.js; test/roam-contract.test.ts, "a session deleted for good ..."
// 6. What a step did is read from the row it added to the log. A checkpoint in the same step takes that row out again when it
//    weighs more than what the log keeps, 16 KiB, and every other row with it; a join, a leave and a fold weigh a few bytes
//    and stay (`runStep`). things/text-source.js (checkpointed); test/roam-contract.test.ts, "what a step did ...".
// 7. The words a step leaves are read from the state it answers, before Pi Roam writes its row: so they are saved in the same
//    save. No public call gives them there: each reads the text in a save of its own, and a server killed in between would
//    keep the two apart. If it changes, the line someone typed is safe, but every page that opens, the search and Exo get
//    older or other words of it. things/text-source.js (commit), things/thing-text.js; test/roam-contract.test.ts, "what a
//    step did ...", and test/plain-words.test.ts
// 8. An anchor is looked up in a step of its own, which throws for ids or a lineage the text does not have. In our save that
//    is no failure but "no place"; for the ids it is told only by its sentence (`isForgottenMark`). things/thing-text.js (quoted); test/roam-contract.test.ts, "an anchor ...".
//    Were it another error, a person who splits at a letter that is gone would see a failure in place of "changed since".
//
// 9. A text's own `self`, for its log. A source is not told it, and an object of ours cannot stand in: when the plugin is
//    applied again, Chord makes each object in an order that only what they ask of their own `self` decides. `thingServer`
//    serves the text on the host it is given, and the text asks its source while it is made: `lending` lends the `self`
//    of what is being made. things/thing-text.js (serveThingText, serveOwner); the same test, test/roam-contract.test.ts,
//    "what lends a self ...", and test/applied-again.test.ts
//    Tried without it (#496): with the logs in a map written as `Pin` opens, Pi Roam refused every update while a line was
//    open, because its check of the new code makes the text before any `Pin` has opened and the map is still empty.
//
// Words are Pi Roam's work: its merge, its ids, its folds. This file only decides which save each of its steps joins.
import {
  arr,
  type Caller,
  int,
  invalid,
  isChordError,
  lit,
  obj,
  str,
  SessionId,
  type TextAnchor,
  type TextQuote,
  tuple,
  until,
  type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, documentSource, type TextStoreHandle, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { SurfaceTextsKind, Words } from "./document-contract.ts";
import type { Author } from "./editor/exo-on-surface.ts";
import { ActEnded, JointAct } from "./joint-act.ts";
import { type Access, isUnanswered } from "./access.ts";
import { messages } from "./messages.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerCtx, ServerFacet, ServerHost, ServerSelf } from "./server-host.ts";
import type { PageOf } from "./surface-store.ts";

/** One text: a block's main words (`slot` ""), or another of its texts. */
export interface TextPlace {
  readonly session: SessionId;
  readonly ref: string;
  readonly slot: string;
}
type Change = TextStoreHandle["change"];
type StepFn = Parameters<Change>[0];
type StoredLog = Parameters<StepFn>[0];

/** One step Pi Roam wants saved on a text. It is run exactly once, inside the save. */
export interface TextStep {
  readonly place: TextPlace;
  readonly run: StepFn;
}
/** Who types, as our own page object authenticated them, and whether they may: the save asks what it says then. */
export interface Typist {
  readonly author: Author | undefined;
  /** The page they type on, null for Exo: only one that still has the surface is saved. */
  readonly page: PageOf | null;
  readonly mayWrite: Watchable<Access>;
}
/** The store under the texts. */
export interface TextStore {
  /** The live log of a text, held by `self` for as long as it lives. */
  logOf(self: ServerSelf, name: string): Watchable<StoredLog>;
  /** Saves one step of typing, opening, leaving or folding. */
  saveStep(step: TextStep, typist: Typist | undefined, ctx: ServerCtx): Promise<unknown>;
}

/** What Pi Roam keeps of a text (`StoredSnapshot`): its form is Pi Roam's. */
export const LogSchema = Words.state.words;
export const WordsSchema = obj({
  lineage: str(),
  counter: int(),
  clients: int(),
  text: str(),
  ids: obj({
    bunchIds: arr(str()),
    signedCounts: arr(int()),
    startCounterDeltas: arr(int()),
    startCounterValues: arr(int()),
  }),
  members: arr(tuple([int(), str(), int(), int()])),
});

/** Use 1: the name a text goes by inside Pi Roam. Every part is escaped, so two texts never share one. */
export const nameOf = ({ session, ref, slot }: TextPlace): string => [session, ref, slot].map(encodeURIComponent).join("/");
/** Whether a text of that name is one of `session`'s. */
export const isTextOf = (session: SessionId, name: string): boolean => name.startsWith(`${encodeURIComponent(session)}/`);
const placeOf = (name: string): TextPlace => {
  const [session = "", ref = "", slot = ""] = name.split("/").map(decodeURIComponent);
  return { session: session as SessionId, ref, slot };
};
const asThing = (place: TextPlace) => nameOf(place) as Parameters<typeof Texts.start>[0];

/** Holds one text's log, for those who must wait for it. */
const Pin = surfacesPlugin.local("text-pin", {
  version: 1,
  params: { session: SessionId, ref: str(), slot: str() },
  members: { log: LogSchema, loaded: lit(true) },
});
/** Use 9: the `self` of the object being made right now, if one is. */
const making: { self?: ServerSelf | undefined } = {};
let store: TextStore | undefined;

/** What a call carries down to our store through Pi Roam: the joint act it is part of, or who types. */
interface Carried {
  readonly act?: { readonly joint: JointAct<TextStep>; readonly as: Part };
  readonly typist?: Typist;
}
const CARRIED = { token: Symbol("exosurface.surfaces.carried") } as unknown as Parameters<ServerCtx["value"]>[0];
const carried = (ctx: ServerCtx) => ctx.value(CARRIED) as Carried | undefined;
function carrying(ctx: ServerCtx, what: Carried): ServerCtx {
  return {
    principal: ctx.principal,
    incarnation: ctx.incarnation,
    admittedOrigin: ctx.admittedOrigin,
    abortSignal: ctx.abortSignal,
    telemetry: ctx.telemetry,
    get: (Type, params, options) => ctx.get(Type, params, options),
    trace: (name, attributes, fn) => ctx.trace(name, attributes, fn),
    value: (key) => (key.token === CARRIED.token ? what : ctx.value(key)) as never,
  };
}

type Part = "read" | "find" | "write";
/** Names a text's part in an act: it may have each of them in the same one. */
const partOf = (as: Part, name: string) => `${as} ${name}`;

/** Use 7: what a step answers, on its way through our save, with the words its text then has. */
class Left {
  readonly answer: unknown;
  /** Read only when they are saved: it copies the whole text. */
  readonly words: () => string;
  constructor(answer: unknown, words: () => string) {
    this.answer = answer;
    this.words = words;
  }
}
/** Use 7: `source`, whose steps tell the save they run in which words they leave: `wordsAfter`. */
export function tellingWords(source: ReturnType<typeof documentSource>): ReturnType<typeof documentSource> {
  return {
    ...source,
    commit: async (step, ctx) => {
      const left = await source.commit((current) => {
        const { state, row, result } = step(current);
        return { state, row, result: new Left(result, () => state.text.text.toString()) };
      }, ctx);
      return left.answer as ReturnType<typeof step>["result"];
    },
  };
}
/** The words of a text after the step that answered `result`. */
export function wordsAfter(result: unknown): string {
  if (!(result instanceof Left)) throw notSaved("a step did not say which words it left");
  return result.words();
}

const notSaved = (why: string) => invalid("args", `exosurface.surfaces: ${why}`, { message: messages.message("notSaved") });

/** Every block's text: Pi Roam's collaborative text on our store. */
const Texts = surfacesPlugin.textServer(SurfaceTextsKind, Words, {
  source: ({ thing: name }: { readonly thing: string }) => {
    if (making.self === undefined || store === undefined) throw notSaved(`the text ${name} has no log of ours, so it cannot be saved under Keep`);
    const place = placeOf(name);
    const log = store.logOf(making.self, name);
    const change = (run: StepFn, ctx: ServerCtx) => {
      if (store === undefined) throw notSaved("the surface store is not running");
      const { act, typist } = carried(ctx) ?? {};
      const step = { place, run };
      const part = act === undefined ? "" : partOf(act.as, name);
      return act?.joint.takes(part) === true ? act.joint.hold(part, step) : store.saveStep(step, typist, ctx);
    };
    return tellingWords(documentSource({ log, change: change as Change }));
  },
});

/** Use 9: `host`, which lends the `self` of each object it serves for as long as that object is being made. */
export function lending(host: ServerHost, making: { self?: ServerSelf | undefined }): ServerHost {
  type Make = (...given: readonly unknown[]) => unknown;
  const serve = (Type: unknown, make: Make, ...options: unknown[]) => {
    // Pi Roam gives a local object's maker two arguments and a remote one's up to four; `self` is the last of them.
    const lent: Make = (...given) => {
      const outer = making.self;
      making.self = given.at(-1) as ServerSelf;
      try {
        return make(...given);
      } finally {
        making.self = outer;
      }
    };
    (host.serve as (...given: unknown[]) => void)(Type, lent, ...options);
  };
  return { ...host, serve: serve as ServerHost["serve"] };
}

/** Serves the texts on `under`, for as long as this plugin runs. */
export function serveTexts(host: ServerHost, under: TextStore): void {
  store = under;
  thingServer(lending(host, making), SurfaceTextsKind, { texts: [Texts], implement: () => ({}) });
  host.serve(Pin, (place, self) => {
    const log = under.logOf(self, nameOf(place));
    return { log, loaded: self.derive([log], () => true as const) };
  });
}

/** Use 5: has `forget` run for each session deleted for good, until it succeeds. It may run more than once for one. */
export function whenRemoved(facet: ServerFacet, forget: (session: SessionId, ctx: ServerCtx) => Promise<void>): void {
  facet.contribute(SessionRemoved, (session, ctx) => forget(session, ctx));
}

/** Has a value once a text's log is loaded and held: what the text must wait for. */
export const logLoaded = (self: Pick<ServerSelf, "get">, place: TextPlace) => self.get(Pin, place).loaded;

/** One text for one caller's page: Pi Roam's own members, each batch saved with who typed it. */
export function textFor(self: ServerSelf, place: TextPlace, caller: Caller, typist: Typist) {
  self.get(Pin, place);
  const { members } = Texts.at(self, asThing(place), caller);
  return {
    // A served object's state and events are themselves; a thing's are functions.
    words: members.words(),
    wordsCursors: members.wordsCursors(),
    wordsOpen: members.wordsOpen,
    wordsSelect: members.wordsSelect,
    // While Pi Roam does not say whether they may write, the batch waits here, for as long as the page holds the call. An
    // error would keep the words too, but a page sends them again only on the text's next row or a new link, and there may
    // be neither (things/text-session.js, #send). A batch sent twice is taken once.
    wordsEdit: async (args: Parameters<typeof members.wordsEdit>[0], ctx: ServerCtx) => {
      for (;;) {
        await until(typist.mayWrite, (may) => may !== "no answer", ctx);
        try {
          return await members.wordsEdit(args, carrying(ctx, { typist }));
        } catch (error) {
          if (!isUnanswered(error)) throw error;
        }
      }
    },
  };
}

/** What one operation writes in one text: the first words of one never stored, the whole of one that is, or exact replacements in the order given. */
export type TextWrite = { readonly place: TextPlace } & (
  | { readonly start: string }
  | { readonly set: string }
  | { readonly replace: readonly { readonly old: string; readonly new: string }[] }
);
/** A character of a text, by Pi Roam's own anchor. */
interface TextMark {
  readonly place: TextPlace;
  readonly at: TextAnchor;
}
/**
 * The act needs another try: a held step was not the edit after all (Pi Roam folded the text in between), the save sets
 * other texts than those in hand, `sets`, or words were asked for that nobody read, those at `place`.
 */
export class StepMissed extends Error {
  readonly place: TextPlace | undefined;
  readonly sets: readonly TextWrite[] | undefined;
  constructor(why: string, needs: { readonly place?: TextPlace; readonly sets?: readonly TextWrite[] } = {}) {
    super(why);
    this.place = needs.place;
    this.sets = needs.sets;
  }
}
/** How long an act waits for its texts. */
const READY_WITHIN_MS = 10_000;

/** What a step did to its text. */
export interface Ran {
  /** Pi Roam's own. */
  readonly result: unknown;
  /** The text is stored from this step on. */
  readonly isNew: boolean;
  /** It was an edit, also one that changed nothing, or a first start. */
  readonly edited: boolean;
  /** It wrote or took away words, or started the text. */
  readonly wrote: boolean;
}
/** Use 6: runs a step on its text's stored form and says what it did. */
export function runStep(run: StepFn, log: StoredLog, snapshot: Parameters<StepFn>[1]): Ran {
  const rows = log.first + log.rows.length;
  const absent = log.lineage === "";
  const result = run(log, snapshot);
  const isNew = absent && log.lineage !== "";
  if (log.first + log.rows.length === rows) return { result, isNew, edited: isNew, wrote: isNew };
  // A row that was added and is not there went into the snapshot at once: only words are that long.
  const row = log.rows.at(-1);
  return { result, isNew, edited: row === undefined || row[0] === 0, wrote: row === undefined || (row[0] === 0 && row[4].length > 0) };
}
type Run = (step: TextStep) => Promise<Ran>;
export interface TextWords {
  readonly place: TextPlace;
  readonly words: string;
}
interface TextsRead {
  /** Throws `StepMissed` for a text not asked for. */
  readonly words: (place: TextPlace) => string;
  /** Where the character marked in that text is; null when it has no place there any more. */
  readonly marked: (place: TextPlace) => number | null;
}
/** The texts of one act, every step in hand and none run yet. Both run their steps in the save that calls them. */
export interface TextsInHand {
  /** Every text to be read, as this save finds it. */
  read(run: Run): Promise<TextsRead>;
  /** Writes every text, each once, and answers the words each then has. Throws `StepMissed` when a step was no edit. One that finds its words there already is. */
  write(run: Run): Promise<readonly TextWords[]>;
}

/**
 * Reads and writes several texts and finds `marks`, one a text, in one save, which `save` makes with every text's steps in hand.
 *
 * A server edit first makes its author a client of the text, then writes the words. The first is done ahead, by an edit of
 * nothing, so the next step of each text is the one with the words; it is held before it runs and runs once, in the save.
 */
export async function together<R>(
  { asked, marks = [], writes = [] }: { readonly asked: readonly TextPlace[]; readonly marks?: readonly TextMark[]; readonly writes?: readonly TextWrite[] },
  ctx: ServerCtx,
  save: (texts: TextsInHand) => Promise<R>,
): Promise<R> {
  if (ctx.principal === undefined) throw notSaved("nobody is asking");
  const caller = callerOfPrincipal(ctx.principal);
  const reads = [...new Map(asked.map((place) => [nameOf(place), place])).values()];
  const writing = <T>(place: TextPlace, by: ServerCtx, use: (text: Writer) => Promise<T>) => Texts.writing(asThing(place), "", caller, by, use);
  const parts = [...reads.map((place) => partOf("read", nameOf(place))), ...marks.map(({ place }) => partOf("find", nameOf(place))), ...writes.map(({ place }) => partOf("write", nameOf(place)))];
  const joint = new JointAct<TextStep>(parts, READY_WITHIN_MS, ctx.abortSignal);
  const as = (what: Part) => carrying(ctx, { act: { joint, as: what } });
  const ending = (call: Promise<unknown>) => {
    call.catch((error: unknown) => {
      joint.end(error);
    });
  };
  const pins = [...reads, ...[...marks, ...writes].map(({ place }) => place)].map((place) => ctx.get(Pin, place));
  try {
    // The act's own end counts here too: a log that never comes would hold it, and its caller, for ever.
    await Promise.race([Promise.all(pins), joint.steps]);
    const reading = reads.map(async (place) => {
      const { text } = await writing(place, as("read"), (words) => words.read(as("read")));
      return [nameOf(place), text] as const;
    });
    reading.forEach(ending);
    const finding = marks.map(async ({ place, at }) => {
      const [quote] = await writing(place, as("find"), (words) => words.quote([at], as("find")));
      return [nameOf(place), quote?.kind === "text" ? quote.from : null] as const;
    });
    finding.forEach(ending);
    for (const write of writes)
      ending(
        "start" in write
          ? Texts.start(asThing(write.place), write.start, as("write"))
          : writing(write.place, ctx, async (text) => {
              // Under one hold of the text: whoever lets it go is no longer its client.
              await text.replace([], ctx).catch((error: unknown) => {
                throw isChordError(error, "aborted") && ctx.abortSignal?.aborted !== true ? new StepMissed("another caller of this author left") : error;
              });
              return "set" in write ? text.setText(write.set, as("write")) : text.replace([...write.replace], as("write"));
            }),
      );
    const steps = await joint.steps;
    const read = steps.slice(0, reads.length);
    const find = steps.slice(reads.length, reads.length + marks.length);
    const written: { readonly text: string; readonly result: unknown }[] = [];
    const answer = await save({
      read: async (run) => {
        // A read is answered at once: Pi Roam then says what the words are, while this save holds everything still.
        for (const { text, step } of read) joint.answer(text, (await run(step)).result);
        for (const { text, step } of find) joint.answer(text, await run(step).then(({ result }) => result, nowhere));
        const [words, marked] = [new Map(await Promise.all(reading)), new Map(await Promise.all(finding))];
        return {
          words: (place) => {
            const found = words.get(nameOf(place));
            if (found === undefined) throw new StepMissed(`the words of ${place.ref} were not read`, { place });
            return found;
          },
          marked: (place) => marked.get(nameOf(place)) ?? null,
        };
      },
      write: async (run) => {
        const words: TextWords[] = [];
        for (const [n, { text, step }] of steps.slice(reads.length + marks.length).entries()) {
          const { result, edited } = await run(step);
          if (!edited) throw new StepMissed(`the step of ${step.place.ref} was not its edit`);
          written.push({ text, result });
          const write = writes[n];
          words.push({ place: step.place, words: write !== undefined && "start" in write ? write.start : wordsAfter(result) });
        }
        return words;
      },
    });
    for (const { text, result } of written) joint.answer(text, result);
    return answer;
  } catch (error) {
    joint.end(error);
    throw error;
  } finally {
    for (const pin of pins) void pin.then((held) => { held.release(); }, () => undefined);
  }
}
/**
 * Use 8: whether `error` says of a mark that the text does not know it: ids it never had, or a lineage it left at a fold.
 * For the ids Pi Roam gives no key, only this sentence; the other has a key.
 */
export const isForgottenMark = (error: unknown): boolean =>
  isTextRefusal(error) && (error.message.endsWith(": an anchor names ids the text doesn't have") || messageOf(error)?.key === "textMoved");
/** The message a Chord error has for people, by its plugin and its key. */
const messageOf = (error: Error) =>
  isChordError(error) ? (error.details as { readonly message?: { readonly namespace?: unknown; readonly key?: unknown } } | undefined)?.message : undefined;
/** Use 8: a mark the text does not know is answered that its character is gone. Any other refusal of a mark is an error. */
function nowhere(error: unknown): Left {
  if (!isForgottenMark(error)) throw error;
  return new Left([{ kind: "deleted" }] satisfies TextQuote[], () => "");
}
type Writer = Parameters<Parameters<typeof Texts.writing>[4]>[0];

/** Runs `use` again from its start while a step was missed, `tries` times at most, told what the tries before missed: the texts nobody had read, and the texts the save sets. A text it is told of now is no lost try. */
export async function untilTaken<R>(tries: number, use: (missed: { readonly places: readonly TextPlace[]; readonly sets?: readonly TextWrite[] | undefined }) => Promise<R>): Promise<R> {
  const places: TextPlace[] = [];
  let sets: readonly TextWrite[] | undefined;
  for (let left = tries; ; left--) {
    try {
      return await use({ places, sets });
    } catch (error) {
      if (!(error instanceof StepMissed)) throw error;
      sets = error.sets ?? sets;
      if (error.place !== undefined) {
        places.push(error.place);
        left++;
      } else if (left <= 1) throw new ActEnded(`${error.message}, ${String(tries)} times`);
    }
  }
}

const isTextRefusal = (error: unknown): error is Error => error instanceof Error && isChordError(error, "invalid");
/**
 * What a text's refusal in an operation means for its author: `changed`, the old words are not in it, or not once; `gone`,
 * its block went since the operation was first ruled on. Null for any other error: that is no answer, but a failure.
 */
export function refusedAs(error: unknown): "changed" | "gone" | null {
  if (!isTextRefusal(error)) return null;
  const message = messageOf(error);
  if (message?.key === "textNotFound" || message?.key === "textNotUnique") return "changed";
  return message?.key === "gone" && message.namespace === messages.message("gone").namespace ? "gone" : null;
}
