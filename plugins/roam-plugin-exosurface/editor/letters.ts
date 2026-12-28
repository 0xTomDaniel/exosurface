// What a page has typed on one surface and Pi Roam has not saved yet, as the device keeps it: one record per page, written
// in the turn of each letter. Every letter has a number, counted by its page. A page writes its own record only; it takes
// over what a gone page left by copying it into its own, with "taken up to n" in the same write.
import { arr, checkValue, int, lit, map, nul, nullable, num, obj, oneOf, opt, type Static, str, tuple, union } from "@earendil-works/pi-roam/v1";
import type { SlotHandle } from "@earendil-works/pi-roam/v1/web";

const Counted = int({ min: 0 });
/** A letter's id in a text: the text's lineage, and Pi Roam's own name of the letter in it. */
const Id = tuple([str(), str(), Counted]);
export type Id = Static<typeof Id>;
/** Letters typed in one go. `after`: the letter they stand after, null at the start; `near`: the words before them. */
const Put = obj({ n: Counted, after: nullable(Id), near: str(), id: Id, text: str() });
type Put = Static<typeof Put>;
/** Letters taken out: the first, the last, and what they were. */
const Cut = obj({ n: Counted, from: Id, to: Id, near: str(), cut: str() });
type Cut = Static<typeof Cut>;
const Act = union([Put, Cut]);
export type Act = Static<typeof Act>;
/** What Pi Roam's typing call was sent, exactly (`Sent`). */
const SENT = { lineage: str(), client: Counted, seq: Counted, mutations: arr(arr(union([str(), num(), nul()]))) };
/** `uncertain`: a call with it failed, so it may be saved already. */
const Batch = obj({ ...SENT, acts: arr(Act), uncertain: opt(lit(true)) });
export type Batch = Static<typeof Batch>;
export type Sent = Omit<Batch, "acts" | "uncertain">;
/**
 * One opening of one text. `acts` are in no batch yet. `left`: its page or its text session is gone, and someone else must
 * bring the rest home. `early`: the act `until` has not made or changed the line yet, so nobody can. `until` without it: the
 * name under which a page that went kept them for the next one (`goesOn`).
 */
const Sitting = obj({ key: Counted, ref: str(), slot: str(), left: opt(lit(true)), early: opt(lit(true)), until: opt(str()), batches: arr(Batch), acts: arr(Act) });
type Sitting = Static<typeof Sitting>;
/**
 * Why words did not go in: the person may not write here, the line is gone, their place cannot be found, Pi Roam refused
 * them for another reason, or nobody can tell whether they are saved already (`unknown`).
 */
const Why = oneOf("mayNotWrite", "gone", "place", "refused", "unknown");
export type Why = Static<typeof Why>;
/** Words for the person to copy. `id` is this page's name for them. */
const Offered = obj({ id: Counted, ref: str(), slot: str(), words: str(), why: Why });
export type Offered = Static<typeof Offered>;
/**
 * The stored form, version 1: fields are only added, each `opt`. `last`: the number last given. `taken`: per older page, up to
 * which of its numbers this page took over.
 */
export const Kept = obj({ last: Counted, taken: map(Counted), sittings: arr(Sitting), offered: arr(Offered) });
export type Kept = Static<typeof Kept>;
export const NOTHING: Kept = { last: 0, taken: {}, sittings: [], offered: [] };

const NEAR = 24;
export const nearOf = (before: string) => before.slice(-NEAR);
const sizeOf = (act: Act) => ("text" in act ? act.text.length : 1);
/** The most letters Pi Roam puts in one batch (BATCH_TEXT_MAX in its text-client.ts). */
const BATCH_LETTERS = 256 * 1024;

/** What of `act` has a number above `n`. */
function above(act: Act, n: number): Act[] {
  if (act.n > n) return [act];
  if (!("text" in act) || act.n + act.text.length - 1 <= n) return [];
  const [taken, [lineage, bunch, counter]] = [n + 1 - act.n, act.id];
  const text = act.text.slice(taken);
  return [{ n: n + 1, after: [lineage, bunch, counter + taken - 1], near: nearOf(act.near + act.text.slice(0, taken)), id: [lineage, bunch, counter + taken], text }];
}

/** `acts` cut in two before letter `count`: Pi Roam starts a new batch only at an insert. */
function parted(acts: readonly Act[], count: number): [Act[], Act[]] {
  const [first, rest]: [Act[], Act[]] = [[], []];
  let room = count;
  for (const act of acts) {
    if (rest.length > 0) rest.push(act);
    else if (!("text" in act) || act.text.length <= room) {
      first.push(act);
      if ("text" in act) room -= act.text.length;
    } else {
      const later = above(act, act.n + room - 1);
      if (room > 0) first.push({ ...act, text: act.text.slice(0, room) });
      rest.push(...later);
    }
  }
  return [first, rest];
}
const lettersIn = (acts: readonly Act[]) => acts.reduce((sum, act) => sum + ("text" in act ? act.text.length : 0), 0);

/** Pi Roam's own form of `mutations`: letters that go on after one, letters in a new run after one or at the start, and letters taken out. */
const Mutations = arr(union([
  tuple([union([lit(0), lit(1)]), str(), Counted, str()]),
  tuple([union([lit(2), lit(3)]), nullable(str()), Counted, str(), Counted, str()]),
  tuple([lit(4), str(), Counted, str(), Counted, Counted]),
]));
const areMutations = (value: unknown): value is Static<typeof Mutations> => checkValue(Mutations, value) === undefined;
/**
 * What a batch does, by the names its letters have in it: made anew, a batch gives them others than they were typed under.
 * In a form that is not known here, by the names they were typed under.
 */
export function sentActs({ lineage, mutations, acts }: Batch): readonly Act[] {
  if (!areMutations(mutations)) return acts;
  return mutations.map((one): Act => {
    if (one[0] === 4) return { n: 0, from: [lineage, one[1], one[2]], to: [lineage, one[3], one[4]], near: "", cut: "" };
    if (one.length === 4) return { n: 0, after: [lineage, one[1], one[2]], near: "", id: [lineage, one[1], one[2] + 1], text: one[3] };
    return { n: 0, after: one[1] === null ? null : [lineage, one[1], one[2]], near: "", id: [lineage, one[3], one[4]], text: one[5] };
  });
}

/** The words `acts` leave, as far as they typed them. */
function wordsOf(acts: readonly Act[]): string {
  const letters: { readonly name: string; readonly letter: string }[] = [];
  const nameOf = ([lineage, bunch, counter]: Id, on = 0) => `${lineage} ${bunch} ${String(counter + on)}`;
  const find = (id: Id) => letters.findIndex(({ name }) => name === nameOf(id));
  for (const act of acts) {
    if ("text" in act) {
      const after = act.after === null ? -1 : find(act.after);
      // One by one: a paste can hold more letters than a call takes arguments.
      const made = act.text.split("").map((letter, on) => ({ name: nameOf(act.id, on), letter }));
      const tail = letters.splice(after < 0 && act.after !== null ? letters.length : after + 1);
      for (const one of [...made, ...tail]) letters.push(one);
      continue;
    }
    const [from, to] = [find(act.from), find(act.to)];
    if (from >= 0 && to >= from) letters.splice(from, to - from + 1);
  }
  return letters.map(({ letter }) => letter).join("");
}

/** What the module tells its caller. */
export interface LettersState {
  /** Something typed is not saved yet. */
  readonly unsaved: boolean;
  /** The device keeps what is typed. False: typing goes on, but a letter not saved is lost with the page. */
  readonly kept: boolean;
  /** Words that could not go in, for the person to copy. */
  readonly offered: readonly Offered[];
  /** Another page has the surface: this one sends nothing any more, and the page that has it next takes over what is not saved. */
  readonly elsewhere: boolean;
}
interface Inside extends LettersState {
  readonly left: readonly Sitting[];
  /** Something typed is not saved yet, in lines that no act has yet to make or change. */
  readonly unsent: boolean;
}

/** One page's letters on one surface. */
export class Letters {
  readonly #slotOf: (page: string) => SlotHandle<Kept>;
  readonly #page: string;
  #now: Kept = NOTHING;
  #state: Inside = { unsaved: false, kept: true, offered: [], elsewhere: false, left: [], unsent: false };
  /** Set while several changes are to be one write. */
  #holding = false;
  readonly #followers = new Set<() => void>();
  /** The sittings at lines that an act of this page makes or changes, until their text has it. */
  readonly #early = new Map<string, number>();
  /**
   * The batches Pi Roam has, by name. It may have left letters out of them, unsaid: those whose left neighbour someone took away
   * meanwhile. So they stay until the text shows which. Not stored: sent again by a later page, they are answered again and
   * change nothing.
   */
  readonly #answered = new Set<string>();
  /** The acts the document took. */
  readonly #landed = new Set<string>();
  /** Up to which number each older page's letters are in this page's record or another's. */
  readonly #seen = new Map<string, number>();
  /** What older pages left is in this page's record. */
  #hasOlder = false;
  /** This page itself puts in what was typed under this name (`goesOn`). */
  #handed: string | undefined;

  constructor(slotOf: (page: string) => SlotHandle<Kept>, page: string) {
    this.#slotOf = slotOf;
    this.#page = page;
  }
  get state(): Inside {
    return this.#state;
  }
  readonly follow = (changed: () => void): (() => void) => {
    this.#followers.add(changed);
    return () => void this.#followers.delete(changed);
  };
  /** Resolves when all that is typed is saved, or offered; what stands in lines an act has yet to make or change is not waited for. */
  allSaved(): Promise<void> {
    return new Promise((done) => {
      const look = () => {
        if (this.#state.unsent) return;
        stop();
        done();
      };
      const stop = this.follow(look);
      look();
    });
  }
  dismiss(id: number): void {
    this.#write({ ...this.#now, offered: this.#now.offered.filter((one) => one.id !== id) });
  }

  /**
   * Copies what the pages `older` left into this page's record, in one write; theirs stay as they are, since one may be
   * alive and write once more. Pi Roam's page slot reads a record once: a letter written after this goes to the next page
   * that opens, which finds its number above the noted one. Again when this page's surface went and came back: then what was
   * typed early in the lines that went is left too, as nobody there brings it home any more. `handed`: what `goesOn` kept under
   * that name is not brought home, as the page asks for it itself.
   */
  takeOver(older: readonly string[], handed?: string): void {
    const gone = new Set(this.#early.values());
    this.#early.clear();
    this.#hasOlder = true;
    this.#handed = handed;
    this.#copy(older, (one) => (gone.has(one.key) ? { ...one, left: true } : one));
  }
  #copy(older: readonly string[], ownAs: (own: Sitting) => Sitting = (own) => own): void {
    const seen = this.#seen;
    for (const [page, n] of Object.entries(this.#now.taken)) seen.set(page, Math.max(n, seen.get(page) ?? 0));
    const taken: Record<string, number> = { ...this.#now.taken };
    const found: Kept[] = [];
    // Newest first: a newer page's note says what of an older one's went into the newer one's record.
    for (const page of [...older].reverse()) {
      const kept = this.#slotOf(page).read();
      const from = seen.get(page) ?? 0;
      if (kept.last > from && kept.sittings.length + kept.offered.length > 0) {
        found.unshift(rest(kept, from));
        taken[page] = kept.last;
      }
      for (const [one, n] of Object.entries(kept.taken)) seen.set(one, Math.max(n, seen.get(one) ?? 0));
    }
    let { last } = this.#now;
    const numbered = <T extends Act>(act: T): T => {
      const n = last + 1;
      last += sizeOf(act);
      return { ...act, n };
    };
    const sittings = found.flatMap(({ sittings: theirs }) =>
      theirs.map((one): Sitting => ({
        ...one,
        key: ++last,
        left: true,
        batches: one.batches.map((batch) => ({ ...batch, acts: batch.acts.map(numbered) })),
        acts: one.acts.map(numbered),
      })),
    );
    const offered = found.flatMap((kept) => kept.offered.map((one) => ({ ...one, id: ++last })));
    this.#write({ last, taken, sittings: [...sittings, ...this.#now.sittings.map(ownAs)], offered: [...offered, ...this.#now.offered] });
  }
  /**
   * This page goes while the person types on in a line, behind its words `before`: gives what keeps their letters, under the name
   * `until`. The next page of the tab asks for them by it (`handed`); any other brings them home as all that a gone page left.
   */
  goesOn(ref: string, until: string, before: string): { readonly page: string; readonly type: (letters: string) => void } {
    const key = this.sit(ref, "");
    this.#change(key, (sitting) => ({ ...sitting, until }));
    let typed = "";
    return { page: this.#page, type: (text) => {
      const near = nearOf(before + typed);
      this.typed(key, { after: typed !== "" ? ["", ref, typed.length - 1] : near === "" ? null : ["", "", 0], near, id: ["", ref, typed.length], text });
      typed += text;
    } };
  }
  /** What `page` kept under the name `until` and no other page took; undefined while this one does not know what older ones left. */
  handed(page: string, until: string): string | undefined {
    if (!this.#hasOlder) return undefined;
    // Letters may have come since.
    if (page !== this.#page) this.#copy([page]);
    return wordsOf(this.#now.sittings.filter((one) => one.until === until).flatMap(({ acts }) => acts));
  }
  /** They are in this page now. */
  handedIn(until: string): void {
    this.#write({ ...this.#now, sittings: this.#now.sittings.filter((one) => one.until !== until) });
  }

  /** Makes every change of `use` one write. */
  together(use: () => void): void {
    this.#holding = true;
    try {
      use();
    } finally {
      this.#holding = false;
      this.#write(this.#now);
    }
  }
  /** All that was typed in a line that the act `until` makes or changes, before the line's text has what the act does; without an act, before the text was open. */
  typedEarly(ref: string, until: string | undefined, steps: readonly { readonly near: string; readonly cut: string; readonly words: string }[]): void {
    this.together(() => {
      const before = this.#early.get(ref);
      if (before !== undefined) this.end(before);
      this.#early.delete(ref);
      if (steps.length === 0) return;
      const key = this.sit(ref, "");
      this.#early.set(ref, key);
      if (until !== undefined && !this.#landed.has(until)) this.#change(key, (sitting) => ({ ...sitting, early: true, until }));
      // No text gave these letters names yet: whoever brings them home finds their place by the words before it.
      const nowhere: Id = ["", "", 0];
      let count = 0;
      for (const { near, cut, words } of steps) {
        if (cut !== "") this.typed(key, { from: nowhere, to: nowhere, near, cut });
        if (words !== "") this.typed(key, { after: near === "" ? null : nowhere, near, id: ["", ref, count], text: words });
        count += words.length + 1;
      }
    });
  }
  /** The text of the line is open, and `use` types its words there. */
  movedIn(ref: string, use: () => void): void {
    use();
    const key = this.#early.get(ref);
    this.#early.delete(ref);
    if (key !== undefined) this.end(key);
  }
  /** The text of the line will not open: what was typed in it is offered. */
  neverIn(ref: string, why: Why): void {
    const key = this.#early.get(ref);
    this.#early.delete(ref);
    if (key === undefined) return;
    this.together(() => {
      this.offer(key, this.sitting(key)?.acts ?? [], why);
      this.end(key);
    });
  }
  /** The document took the act, and the lines typed in after it can be brought home; without it: no act waits any more. */
  landed(act?: string): void {
    if (act !== undefined) this.#landed.add(act);
    const waits = (one: Sitting) => one.early === true && act !== undefined && one.until !== undefined && one.until !== act;
    if (!this.#now.sittings.some((one) => one.early && !waits(one))) return;
    this.#write({ ...this.#now, sittings: this.#now.sittings.map((one) => {
      const { key, ref, slot, left, batches, acts } = one;
      return !one.early || waits(one) ? one : { key, ref, slot, ...(left && { left }), batches, acts };
    }) });
  }
  /** The document refused the act: the `words` it had for new lines are offered, and what was typed in its lines since. */
  notTaken(act: string, words: string): void {
    this.together(() => {
      if (words !== "") this.#offer({ ref: "", slot: "" }, words, "refused");
      for (const { key, ref, acts } of this.#now.sittings.filter((one) => one.early && one.until === act)) {
        this.offer(key, acts, "refused");
        this.end(key);
        this.#early.delete(ref);
      }
    });
  }
  /** Pi Roam said that another page has the surface. */
  lostSurface(): void {
    if (this.#state.elsewhere) return;
    this.#state = { ...this.#state, elsewhere: true };
    for (const changed of this.#followers) changed();
  }
  /** A new sitting at a text; it is stored with its first letter. */
  sit(ref: string, slot: string): number {
    const key = this.#now.last + 1;
    this.#now = { ...this.#now, last: key, sittings: [...this.#now.sittings, { key, ref, slot, batches: [], acts: [] }] };
    return key;
  }
  sitting(key: number): Sitting | undefined {
    return this.#now.sittings.find((one) => one.key === key);
  }
  /** One act of typing. `n`: its number when it had one before. */
  typed(key: number, act: Omit<Put, "n"> | Omit<Cut, "n">, n?: number): void {
    const number = n ?? this.#now.last + 1;
    const one = { ...act, n: number } as Act;
    if (n === undefined) this.#now = { ...this.#now, last: this.#now.last + sizeOf(one) };
    this.#change(key, (sitting) => {
      const before = sitting.acts.at(-1);
      const joined = before !== undefined && "text" in before && "text" in one && follows(before, one);
      return { ...sitting, acts: joined ? [...sitting.acts.slice(0, -1), { ...before, text: before.text + one.text }] : [...sitting.acts, one] };
    });
  }
  /** `sent` goes out. A batch sent again is stored already; a new one holds what is in none, and on a new lineage every unanswered one. */
  sending(key: number, sent: Sent): void {
    const { lineage, client, seq, mutations } = sent;
    this.#change(key, (sitting) => {
      const same = (batch: Batch) => batch.lineage === lineage && batch.client === client;
      if (sitting.batches.some((batch) => same(batch) && batch.seq === seq)) return sitting;
      // Pi Roam gives up a batch that may be saved when it no longer knows its client; the others it makes anew.
      const open = sitting.batches.filter((batch) => !this.has(batch));
      const givenUp = open.filter((batch) => batch.client !== client && batch.uncertain);
      this.#offer(sitting, wordsOf(givenUp.flatMap(({ acts }) => acts)), "unknown");
      const again = open.filter((batch) => !same(batch) && !givenUp.includes(batch)).flatMap(({ acts }) => acts);
      const all = [...again, ...sitting.acts];
      const inBatch = mutations.reduce((sum, mutation) => sum + (typeof mutation.at(-1) === "string" ? (mutation.at(-1) as string).length : 0), 0);
      const [acts, later] = lettersIn(all) > BATCH_LETTERS ? parted(all, inBatch) : [all, []];
      return { ...sitting, batches: [...sitting.batches.filter((batch) => this.has(batch) || same(batch)), { lineage, client, seq, mutations, acts }], acts: later };
    });
  }
  /** Pi Roam has the batch. */
  answered(sent: Sent): void {
    // Its letters can be in the text before the answer is here: then it is looked at and gone.
    if (this.#now.sittings.some(({ batches }) => batches.some((batch) => isSent(batch, sent)))) this.#answered.add(batchName(sent));
  }
  /** Whether Pi Roam said that it has the batch. */
  has(sent: Sent): boolean {
    return this.#answered.has(batchName(sent));
  }
  /** The text shows what became of `batches`: `lost` of what they did is not in it, and its words are offered. */
  looked(key: number, batches: readonly Batch[], lost: readonly Act[], why: Why): void {
    for (const batch of batches) this.#answered.delete(batchName(batch));
    this.#change(key, (sitting) => {
      this.#offer(sitting, wordsOf(lost), why);
      return { ...sitting, batches: sitting.batches.filter((batch) => !batches.includes(batch)) };
    });
  }
  /** Its call failed: it may be saved. */
  failed(key: number, sent: Sent): void {
    this.#change(key, (sitting) => ({
      ...sitting,
      batches: sitting.batches.map((batch) => (isSent(batch, sent) ? { ...batch, uncertain: true } : batch)),
    }));
  }
  /** `acts` of the sitting can't go in: their words are offered. */
  offer(key: number, acts: readonly Act[], why: Why): void {
    this.#change(key, (sitting) => {
      this.#offer(sitting, wordsOf(acts), why);
      const stay = (one: Act) => !acts.includes(one);
      return {
        ...sitting,
        batches: sitting.batches.flatMap((batch) => (batch.acts.length > 0 && !batch.acts.some(stay) ? [] : [{ ...batch, acts: batch.acts.filter(stay) }])),
        acts: sitting.acts.filter(stay),
      };
    });
  }
  /** What is left of the sitting is now only these letters, in no batch, and the batches Pi Roam has. */
  loosen(key: number, acts: readonly Act[]): void {
    this.#change(key, (sitting) => ({ ...sitting, batches: sitting.batches.filter((batch) => this.has(batch)), acts: [...acts] }));
  }
  /** Its text session ended before all was saved. */
  leave(key: number): void {
    this.#change(key, (sitting) => ({ ...sitting, left: true }));
  }
  /** All of it is saved, offered or typed anew. */
  end(key: number): void {
    if (this.sitting(key) !== undefined) this.#write({ ...this.#now, sittings: this.#now.sittings.filter((one) => one.key !== key) });
  }

  #offer({ ref, slot }: Pick<Sitting, "ref" | "slot">, words: string, why: Why): void {
    if (words === "") return;
    const id = this.#now.last + 1;
    this.#now = { ...this.#now, last: id, offered: [...this.#now.offered, { id, ref, slot, words, why }] };
  }
  #change(key: number, change: (sitting: Sitting) => Sitting): void {
    const before = this.sitting(key);
    if (before === undefined) return;
    const after = change(before);
    if (after !== before) this.#write({ ...this.#now, sittings: this.#now.sittings.map((one) => (one.key === key ? after : one)) });
  }
  #write(next: Kept): void {
    this.#now = next;
    if (this.#holding) return;
    const sittings = next.sittings.filter((one) => one.batches.length + one.acts.length > 0);
    const mine = this.#slotOf(this.#page);
    // Stored first: what is told below is on the device.
    const kept = mine.set({ ...next, sittings });
    if (sittings.length + next.offered.length + Object.keys(next.taken).length === 0) mine.remove();
    const left = next.sittings.filter((one) => one.left && !one.early && (one.until === undefined || one.until !== this.#handed));
    const same = left.length === this.#state.left.length && left.every((one, at) => one.key === this.#state.left[at]?.key);
    const unsaved = sittings.length > 0;
    const unsent = sittings.some((one) => !one.early);
    if (same && unsaved === this.#state.unsaved && unsent === this.#state.unsent && kept === this.#state.kept && next.offered === this.#state.offered) return;
    this.#state = { ...this.#state, unsaved, unsent, kept, offered: next.offered, left: same ? this.#state.left : left };
    for (const changed of this.#followers) changed();
  }
}

const batchName = ({ lineage, client, seq }: Sent) => `${lineage} ${String(client)} ${String(seq)}`;
const isSent = (batch: Batch, sent: Sent) => batch.seq === sent.seq && batch.client === sent.client && batch.lineage === sent.lineage;
/** Whether `next` types on right at the end of `before`, in Pi Roam's names and in our numbers. */
const follows = (before: Put, next: Put) =>
  before.n + before.text.length === next.n &&
  before.id[0] === next.id[0] && before.id[1] === next.id[1] && before.id[2] + before.text.length === next.id[2] &&
  next.after?.[1] === next.id[1] && next.after[2] + 1 === next.id[2];

/** What of an older page's record has a number above `n`. */
function rest(kept: Kept, n: number): Kept {
  if (n === 0) return kept;
  const aboveAll = (acts: readonly Act[]) => acts.flatMap((act) => above(act, n));
  const sittings = kept.sittings.flatMap((sitting) => {
    // A batch that holds a letter taken before can't go as it is: its later letters go alone.
    const whole = sitting.batches.filter(({ acts }) => acts.length > 0 && acts.every((act) => act.n > n));
    const loose = sitting.batches.filter((batch) => !whole.includes(batch)).flatMap(({ acts }) => aboveAll(acts));
    return [{ ...sitting, batches: whole, acts: [...loose, ...aboveAll(sitting.acts)] }];
  });
  return { ...kept, sittings: sittings.filter((one) => one.batches.length + one.acts.length > 0), offered: kept.offered.filter(({ id }) => id > n) };
}
