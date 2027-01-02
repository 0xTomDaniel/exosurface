// What a person types survives a reload, a close and a silent Pi Roam (#459). `KeptLetters` stands around a surface, and each
// field takes its text from `useKeptText` and types through its `edit`, in place of Pi Roam's own typing call. It draws nothing.
//
// Pi Roam takes a client's batches in any order without an error and drops the letters of a late one. So a batch is stored
// before it is sent, and what a gone page left goes strictly by number, the next only after the answer to the one before.
import { ChangeSet } from "@codemirror/state";
import { BACKGROUND_CONTEXT, isChordError, PluginError, type SessionId, sleep } from "@earendil-works/pi-roam/v1";
import { type CollabText, messageOf, plugin as webPlugin, slotOf, useCollabText, useHeld, useHost, useMe } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SurfaceWords, Words } from "../document-contract.ts";
import { LeftSlot } from "./cursor-back.ts";
import { type Act, type Batch, type Id, Kept, Letters, type LettersState, nearOf, NOTHING, type Offered, sentActs, type Why } from "./letters.ts";
import { messages } from "../messages.ts";

export type { LettersState, Offered, Why };

type Host = ReturnType<typeof useHost>;
const LettersSlot = webPlugin("exosurface.surfaces").pageSlot<Kept>("letters", {
  initial: NOTHING,
  stored: { version: 1, schema: Kept, evict: "last" },
});

/** The letters of each page, by its host and record: one for as long as the page lives, as its surface can go and come back meanwhile. */
const pages = new WeakMap<Host, Map<string, Letters>>();
function lettersOf(host: Host, session: SessionId, page: string): Letters {
  const known = pages.get(host) ?? new Map<string, Letters>();
  pages.set(host, known);
  const record = `${session}|${page}`;
  const letters = known.get(record) ?? new Letters((one) => slotOf(host, LettersSlot, `${session}|${one}`), page);
  known.set(record, letters);
  return letters;
}

type Session = Extract<CollabText, { kind: "open" }>["session"];
type Sending = NonNullable<Parameters<typeof useCollabText<"words">>[2]>["wordsEdit"];
type SendArgs = Parameters<Sending>[0];

interface Surface {
  readonly session: SessionId;
  readonly page: string;
  readonly letters: Letters;
  /** Older pages' letters are in this page's record. */
  readonly ready: boolean;
}
const SurfaceLetters = createContext<Surface | null>(null);
function useSurface(): Surface {
  const surface = useContext(SurfaceLetters);
  if (surface === null) throw new Error("no KeptLetters around this field");
  return surface;
}

/**
 * Keeps what is typed on one surface, for the fields inside it.
 *
 * `page` and `older` are `page` and `lost` of the page's place (own-page.tsx). While `older` is undefined nothing is read and
 * nobody types. Under a new `page` all inside starts anew, and what the one before left is taken over as any older page's is.
 */
export function KeptLetters(props: KeptLettersProps) {
  return <OnePage key={`${props.session}|${props.page}`} {...props} />;
}
interface KeptLettersProps {
  readonly session: SessionId;
  readonly page: string;
  readonly older: readonly string[] | undefined;
  readonly children: ReactNode;
}
function OnePage({ session, page, older, children }: KeptLettersProps) {
  const host = useHost();
  const letters = useMemo(() => lettersOf(host, session, page), [host, session, page]);
  // The device's store is one person's: before the page knows whose, it answers nothing.
  const known = useMe() !== undefined;
  const [taken, setTaken] = useState<Letters>();
  useEffect(() => {
    if (!known || older === undefined || taken === letters) return;
    letters.takeOver(older, slotOf(host, LeftSlot, session).read()?.offer);
    setTaken(letters);
  }, [known, older, letters, taken, host, session]);
  const { left } = useSyncExternalStore(letters.follow, () => letters.state);
  const ready = taken === letters;
  const surface = useMemo(() => ({ session, page, letters, ready }), [session, page, letters, ready]);
  // One at a time for each text, in the order they were typed.
  const next = left.filter((one, at) => left.findIndex(({ ref, slot }) => ref === one.ref && slot === one.slot) === at);
  return (
    <SurfaceLetters value={surface}>
      {ready && next.map(({ key, ref, slot }) => <BroughtHome key={key} sitting={key} place={ref} slot={slot} />)}
      {children}
    </SurfaceLetters>
  );
}

type LettersCalls = Pick<Letters, "allSaved" | "dismiss" | "typedEarly" | "putAside" | "movedIn" | "neverIn" | "landed" | "notTaken" | "offerField" | "fieldIn" | "writes" | "sent" | "written">;
/** What is not saved, what is offered for copying and why, and the page's calls (letters.ts), for whoever draws it. */
export function useLetters(): LettersState & LettersCalls {
  const { letters } = useSurface();
  const { unsaved, kept, offered, elsewhere } = useSyncExternalStore(letters.follow, () => letters.state);
  return useMemo(
    (): LettersState & LettersCalls => ({
      unsaved, kept, offered, elsewhere, allSaved: () => letters.allSaved(), dismiss: (id) => { letters.dismiss(id); },
      typedEarly: (ref, until, steps) => { letters.typedEarly(ref, until, steps); }, putAside: (ref, by, how) => { letters.putAside(ref, by, how); }, movedIn: (ref, use) => { letters.movedIn(ref, use); },
      neverIn: (ref, why) => { letters.neverIn(ref, why); },
      landed: (act) => { letters.landed(act); }, notTaken: (act, words) => { letters.notTaken(act, words); },
      offerField: (ref, words, before) => letters.offerField(ref, words, before), fieldIn: (field) => { letters.fieldIn(field); },
      writes: (ref, slot, words) => { letters.writes(ref, slot, words); }, sent: (ref, slot, act, said) => { letters.sent(ref, slot, act, said); }, written: (ref, slot, why) => { letters.written(ref, slot, why); },
    }),
    [letters, unsaved, kept, offered, elsewhere],
  );
}

/** A text as a field types in it. `edit` puts `words` in place of the letters from `from` to `to` of `session.text`. */
export type KeptText =
  | Exclude<CollabText, { kind: "open" }>
  | (Extract<CollabText, { kind: "open" }> & { readonly edit: (from: number, to: number, words: string) => void });

/** One text of a block, `slot` "" its main words. Loading until what an older page left of this text is settled. */
export function useKeptText(ref: string, slot = ""): KeptText {
  const { letters, ready } = useSurface();
  const waiting = useSyncExternalStore(letters.follow, () => letters.state.left.some((one) => one.ref === ref && one.slot === slot));
  const [opened, setOpened] = useState(false);
  const may = opened || (ready && !waiting);
  useEffect(() => {
    if (may) setOpened(true);
  }, [may]);
  const { text, typing } = useTyping(ref, slot, may);
  return useMemo(() => {
    if (text.kind !== "open") return text;
    return { ...text, edit: (from, to, words) => { typing.edit(text.session, from, to, words); } };
  }, [text, typing]);
}

/** Pi Roam's text of a block, open while `may`, with every letter and batch passing through `typing`. */
function useTyping(ref: string, slot: string, may: boolean): { readonly text: CollabText; readonly typing: Typing } {
  const { session, page, letters } = useSurface();
  const hold = useHeld(SurfaceWords, may ? { session, ref, slot, page } : undefined, []);
  const plain = hold.kind === "ready" ? hold.held.plain : undefined;
  // Each opening is a sitting of its own.
  const [opening, setOpening] = useState(0);
  const typing = useMemo(() => new Typing(letters, ref, slot), [letters, ref, slot, opening]);
  const writing = useMemo(() => plain && { wordsEdit: typing.around(plain.wordsEdit) }, [plain, typing]);
  // Pi Roam opens a text once: when the link breaks in that moment, or the store ends with a save that the disk refused, it stays
  // failed, and what is to be typed anew with it.
  const [pausing, setPausing] = useState(false);
  const collab = useCollabText(Words, pausing ? undefined : plain, writing);
  const dropped = collab.kind === "failed" && (isChordError(collab.error, "unavailable") || isChordError(collab.error, "released"));
  useEffect(() => {
    if (!dropped && !pausing) return;
    const timer = setTimeout(() => { setPausing(dropped); }, dropped ? 500 : 0);
    return () => { clearTimeout(timer); };
  }, [dropped, pausing]);
  const open = collab.kind === "open" ? collab.session : undefined;
  useLayoutEffect(() => {
    if (open === undefined) return;
    const stop = typing.on(open);
    return () => {
      setOpening((n) => n + 1);
      void typing.close(open).finally(stop);
    };
  }, [open, typing]);
  const text = useMemo((): CollabText => {
    if (hold.kind === "failed") return { kind: "failed", error: hold.error };
    return !may || hold.kind === "loading" || dropped || pausing ? { kind: "loading" } : collab;
  }, [hold, may, collab, dropped, pausing]);
  return { text, typing };
}

/** One sitting at one text: every letter and every batch passes here. */
class Typing {
  readonly #letters: Letters;
  readonly #ref: string;
  readonly #slot: string;
  #sitting: number | undefined;
  /** Pi Roam is about to take refused words out of the text. */
  #refused = false;
  constructor(letters: Letters, ref: string, slot: string) {
    this.#letters = letters;
    this.#ref = ref;
    this.#slot = slot;
  }
  get #key(): number {
    return (this.#sitting ??= this.#letters.sit(this.#ref, this.#slot));
  }
  /** Pi Roam's typing call, with each batch stored before it goes, until the text shows what became of it (`#look`). */
  around(send: Sending): Sending {
    return async (args, ctx) => {
      // Pi Roam's text keeps the batch and asks again when the line changes.
      if (this.#letters.state.elsewhere) throw new PluginError("elsewhere", "This surface is open in another tab.");
      this.#letters.sending(this.#key, args);
      try {
        const answer = await send(args, ctx);
        if (answer.kind === "applied") this.#letters.answered(args);
        return answer;
      } catch (error) {
        if (isElsewhere(error)) {
          this.#letters.lostSurface();
          throw error;
        }
        const why = refusalOf(error);
        this.#refused ||= why !== undefined;
        if (why === undefined) this.#letters.failed(this.#key, args);
        else this.#letters.offer(this.#key, this.#letters.sitting(this.#key)?.batches.find(({ seq }) => seq === args.seq)?.acts ?? [], why);
        throw error;
      }
    };
  }
  /** Types on `session`, and has it on the device before this returns. */
  edit(session: Session, from: number, to: number, words: string, n?: number): void {
    const { text } = session;
    const near = nearOf(text.sliceString(Math.max(0, from - 100), from));
    const cut = to > from ? { from: idAt(session, from), to: idAt(session, to - 1), near, cut: text.sliceString(from, to) } : undefined;
    const after = from > 0 ? idAt(session, from - 1) : null;
    session.edit(ChangeSet.of({ from, to, insert: words }, text.length));
    this.#letters.together(() => {
      if (cut !== undefined) this.#letters.typed(this.#key, cut, n);
      // Pi Roam leaves out half a character: what it did not take was not typed.
      if (words !== "" && session.text.sliceString(from, from + words.length) === words)
        this.#letters.typed(this.#key, { after, near, id: idAt(session, from), text: words }, n);
    });
  }
  /** Follows what becomes of the letters on `session`. */
  on(session: Session): () => void {
    return session.follow(() => {
      this.#look(session);
    });
  }
  #look(session: Session): void {
    const sitting = this.#letters.sitting(this.#key);
    // Whether a letter went in is now for the page that has the surface next to find out.
    if (sitting === undefined || this.#letters.state.elsewhere) return;
    const gone = (act: Act) => "text" in act && session.rangeOf(anchorOf(act.id, act.id)).kind === "lost";
    // After a refusal Pi Roam drops, unsaid, letters typed next to the refused ones; and it gives up a batch that may be saved
    // when it no longer knows its client. Neither is in the text any more.
    if (this.#refused) this.#letters.offer(this.#key, sitting.acts.filter(gone), "refused");
    this.#refused = false;
    // Read after the offer, which makes each of them anew: `looked` finds them as they are now.
    const batches = this.#letters.sitting(this.#key)?.batches ?? [];
    if (session.pending) {
      // What Pi Roam has and the text shows is done. What it does not show may be on its way still.
      const seen = batches.filter((batch) => this.#letters.has(batch) && !sentActs(batch).some((act) => "text" in act && session.committedRangeOf(anchorOf(act.id, act.id)).kind === "lost"));
      if (seen.length > 0) this.#letters.looked(this.#key, seen, [], "place");
      return;
    }
    // Nothing is on its way any more, answered or not: what is not in the text now never comes, and that its letters' names tell for sure.
    const [lost, why] = leftOut(session, batches);
    this.#letters.together(() => {
      if (batches.length > 0) this.#letters.looked(this.#key, batches, lost, why);
      if (sitting.acts.length > 0) this.#letters.loosen(this.#key, []);
    });
  }
  /** The field is gone. Pi Roam goes on sending for ten seconds; what is left then is brought home as an older page's is. */
  async close(session: Session): Promise<void> {
    if (this.#sitting === undefined) return;
    // Asked anew each time: it changes while the letters go out.
    const elsewhere = () => this.#letters.state.elsewhere;
    while (session.pending) {
      if (elsewhere()) return;
      try {
        await session.flush();
      } catch (error) {
        if (refusalOf(error) !== undefined) continue;
        if (!elsewhere()) this.#letters.leave(this.#key);
        return;
      }
    }
    this.#look(session);
    this.#letters.end(this.#key);
  }
}

/** The name of the letter at `at`. */
const idAt = (session: Session, at: number): Id => {
  const { lineage, start } = session.anchor(at, at + 1);
  return [lineage, ...start];
};
const anchorOf = ([lineage, ...start]: Id, [, ...end]: Id) => ({ lineage, start, end });

/**
 * What of `batches` Pi Roam left out of the text of `session`, which has all it took, and why. Letters someone took out later
 * were in; those of a batch that holds none any more were offered already.
 */
function leftOut(session: Session, batches: readonly Batch[]): readonly [Act[], Why] {
  const acts = batches.filter((batch) => batch.acts.length > 0).flatMap(sentActs).filter((act) => !("text" in act) || session.rangeOf(anchorOf(act.id, act.id)).kind === "lost");
  // Pi Roam gave all letters new names since: the old ones say nothing, so nobody can tell.
  const now = session.text.length > 0 ? idAt(session, 0)[0] : undefined;
  return [acts, acts.some((act) => "text" in act && act.id[0] !== now) ? "unknown" : "place"];
}

const isElsewhere = (error: unknown) => error instanceof PluginError && error.code === "elsewhere";
/** Why Pi Roam or our server refused words for good; undefined when nothing was decided. */
function refusalOf(error: unknown): Why | undefined {
  if (!isChordError(error) || !["invalid", "forbidden", "gone", "too_large"].includes(error.code)) return undefined;
  const said = messageOf(error)?.key;
  if (error.code === "forbidden" || said === messages.message("mayNotWrite").key) return "mayNotWrite";
  return error.code === "gone" || said === messages.message("gone").key ? "gone" : "refused";
}

/** Brings home what a gone page, or a text session that gave up, left of one text. */
function BroughtHome({ sitting: key, place: ref, slot }: { readonly sitting: number; readonly place: string; readonly slot: string }) {
  const { session, page, letters } = useSurface();
  const hold = useHeld(SurfaceWords, { session, ref, slot, page }, []);
  const words = hold.kind === "ready" ? hold.held.plain : undefined;
  const [sent, setSent] = useState(false);
  const refused = hold.kind === "unavailable" ? "mayNotWrite" : hold.kind === "failed" ? "refused" : undefined;
  useEffect(() => {
    if (refused !== undefined) offerAll(letters, key, refused);
  }, [refused, letters, key]);
  const calls = useRef(words);
  useLayoutEffect(() => {
    calls.current = words;
  });
  const can = words !== undefined;
  useEffect(() => {
    if (!can) return;
    let stopped = false;
    const now = () => (stopped ? undefined : calls.current);
    void sendAgain(letters, key, now).then((left) => {
      if (!stopped && left) setSent(true);
    });
    return () => {
      stopped = true;
    };
  }, [can, letters, key]);
  return sent ? <TypedAnew sitting={key} place={ref} slot={slot} /> : null;
}

/** Offers all of a sitting, for `why`; of what Pi Roam has nobody can tell what became. */
const offerAll = (letters: Letters, key: number, why: Why) => {
  const all = letters.sitting(key);
  letters.together(() => {
    if (all !== undefined) {
      const [had, others] = [true, false].map((has) => all.batches.filter((batch) => letters.has(batch) === has).flatMap(({ acts }) => acts));
      letters.offer(key, had ?? [], "unknown");
      letters.offer(key, [...(others ?? []), ...all.acts], why);
    }
    letters.end(key);
  });
};

type Calls = NonNullable<Parameters<typeof useCollabText<"words">>[1]> & NonNullable<Parameters<typeof useCollabText<"words">>[2]>;
/** Sends a sitting's batches again, exactly as they were. True when the text has to be looked at: for what Pi Roam left out, and to type the letters left. */
async function sendAgain(letters: Letters, key: number, calls: () => Calls | undefined): Promise<boolean> {
  /** The same call until it is answered, never the next one before. */
  const answerOf = async <T,>(call: (on: Calls) => Promise<T>): Promise<T | undefined> => {
    // Longer each time: on a disk that stays full each try is a store started for nothing.
    for (let wait = 500; ; wait = Math.min(2 * wait, 8_000)) {
      const on = calls();
      if (on === undefined || letters.state.elsewhere) return undefined;
      try {
        return await call(on);
      } catch (error) {
        if (isElsewhere(error)) letters.lostSurface();
        const why = refusalOf(error);
        if (why !== undefined) {
          // The later ones stand on its letters: Pi Roam would drop them without a word.
          offerAll(letters, key, why);
          return undefined;
        }
        // Not for a broken link, which Pi Roam tells by these words alone: 0.5 s, and then the call waits for the next one.
        if (isChordError(error, "unavailable") && (error.reason === "park_timeout" || error.message === "the link closed")) wait = 500;
      }
      await sleep(wait, BACKGROUND_CONTEXT); // Then the call itself waits for the connection.
    }
  };
  const batches = [...(letters.sitting(key)?.batches ?? [])].sort((one, two) => one.seq - two.seq);
  // Its client is never signed off: the page may be open in another tab, and asks Pi Roam under it what was taken.
  for (const batch of batches) {
    const { lineage, client, seq, mutations } = batch;
    const answer = await answerOf((on) => on.wordsEdit({ lineage, client, seq, mutations } as unknown as SendArgs, BACKGROUND_CONTEXT));
    if (answer === undefined) return false;
    if (answer.kind === "applied") {
      letters.answered(batch);
      continue;
    }
    // Pi Roam made the text's ids anew, or forgot this client: only now it is asked what it had taken before.
    const now = await answerOf((on) => on.wordsOpen({ client }, BACKGROUND_CONTEXT));
    if (now === undefined) return false;
    letters.together(() => {
      if (now.client === client) for (const one of batches) if (one.seq <= now.taken) letters.answered(one);
      const rest = [...batches.filter((one) => !letters.has(one)).flatMap(({ acts }) => acts), ...(letters.sitting(key)?.acts ?? [])];
      if (now.client !== client) letters.offer(key, rest, "unknown");
      letters.loosen(key, now.client === client ? rest : []);
    });
    break;
  }
  const left = letters.sitting(key);
  if (left !== undefined && left.batches.length + left.acts.length > 0) return true;
  letters.end(key);
  return false;
}

/** Offers what Pi Roam left out of the batches it has, and types letters that were in no batch, each beside the letter it stood next to, as this page's own typing. */
function TypedAnew({ sitting: key, place, slot }: { readonly sitting: number; readonly place: string; readonly slot: string }) {
  const { letters } = useSurface();
  const { text, typing } = useTyping(place, slot, true);
  const session = text.kind === "open" ? text.session : undefined;
  useEffect(() => {
    const sitting = letters.sitting(key);
    if (session === undefined || sitting === undefined) return;
    letters.together(() => {
      const [lost, why] = leftOut(session, sitting.batches);
      letters.looked(key, sitting.batches, [...lost, ...placed(session, sitting.acts, typing)], why);
      letters.end(key);
    });
  }, [session, letters, key, typing]);
  // Done, it goes, and its closing sends what it typed.
  return null;
}

/** Does `acts` again on `session`; what finds no place is given back. */
function placed(session: Session, acts: readonly Act[], typing: Typing): Act[] {
  const lost: Act[] = [];
  /** Letters done again have new names. `now` undefined: they found no place, so nothing can stand beside them. */
  const again: { readonly was: Id; readonly length: number; readonly now: Id | undefined }[] = [];
  /** Where a letter is: a number, or "nowhere", or "made anew" when its name says nothing any more. */
  const where = ([lineage, bunch, counter]: Id): number | "nowhere" | "made anew" => {
    const mine = again.find(({ was, length }) => was[0] === lineage && was[1] === bunch && counter >= was[2] && counter < was[2] + length);
    if (mine !== undefined && mine.now === undefined) return "nowhere";
    const now: Id = mine?.now === undefined ? [lineage, bunch, counter] : [mine.now[0], mine.now[1], mine.now[2] + counter - mine.was[2]];
    const range = session.rangeOf(anchorOf(now, now));
    return range.kind === "range" ? range.from : range.kind === "deleted" ? "nowhere" : "made anew";
  };
  /** Where `words` end, when they stand in the text exactly once. */
  const endOf = (words: string): number | undefined => {
    const text = session.text.toString();
    const at = words === "" ? -1 : text.indexOf(words);
    return at >= 0 && !text.includes(words, at + 1) ? at + words.length : undefined;
  };
  for (const act of acts) {
    if ("text" in act) {
      const beside = act.after === null ? -1 : where(act.after);
      const at = typeof beside === "number" ? beside + 1 : beside === "made anew" ? endOf(act.near) : undefined;
      if (at === undefined) lost.push(act);
      else typing.edit(session, at, at, act.text, act.n);
      again.push({ was: act.id, length: act.text.length, now: at === undefined ? undefined : idAt(session, at) });
      continue;
    }
    const [first, last] = [where(act.from), where(act.to)];
    const end = typeof last === "number" ? last + 1 : first === "made anew" ? endOf(act.near + act.cut) : undefined;
    // Only the letters the person took out, never one another person put between them.
    if (end !== undefined && session.text.sliceString(end - act.cut.length, end) === act.cut) typing.edit(session, end - act.cut.length, end, "", act.n);
  }
  return lost;
}
