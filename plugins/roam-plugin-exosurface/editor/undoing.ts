// What Ctrl+Z takes back and Shift+Ctrl+Z does again: this person's own acts on one open page, in one order, the newest first.
// Typed words are no act of the document: they go back as typing, letter by letter, wherever each letter stands by then, so
// that nobody else's go with them. An act goes back as an act of the document; the undo of that undo does it again.
// It knows no page and no connection: its host gives it the texts and sends its acts.
import type { TextAnchor } from "@earendil-works/pi-roam/v1";
import type { Ref } from "./blocks.ts";
import { editOf, isInWord, placeAgain, type SharedText } from "./typed.ts";

/** One text of the surface. */
export interface TextPlace {
  readonly ref: Ref;
  readonly slot: string;
}
/** An open shared text names its letters; words typed before it is open have no names yet. */
export interface NamedText extends SharedText {
  /** The name of the letter at `at`. */
  readonly mark: (at: number) => TextAnchor;
  /** Where that letter stands now, and its name now: Pi Roam names a text's letters anew at times. */
  readonly rangeOf: (mark: TextAnchor) => { readonly kind: "range"; readonly from: number; readonly anchor: TextAnchor } | { readonly kind: "deleted" | "lost" };
}
/** An act on its way: `saved` is the revision that has it, null when it is refused, undefined when this page will not hear. */
export interface Sent {
  readonly id: string;
  readonly saved: Promise<number | null | undefined>;
}
export interface Did extends Sent {
  /** The blocks it touches, with all they hold. */
  readonly refs: readonly Ref[];
  /** Those among them that it makes. */
  readonly made?: readonly Ref[];
  /** Those whose words it writes or takes away: only there can taking it back make letters anew. */
  readonly writes?: readonly Ref[];
  /** The blocks the person moved, as one. */
  readonly moved?: readonly Ref[] | undefined;
  readonly cleared?: boolean | undefined;
  /** Called each time it is taken back, or done again. */
  readonly turned?: () => void;
}
export interface UndoingHost {
  /** The text as the person types in it now; undefined: none is open. */
  readonly text: (place: TextPlace) => SharedText | NamedText | undefined;
  /** Opens the text wherever its line is, until letters go into it itself. "none": its block has no such text now; "later": it did not open in time. */
  readonly open: (place: TextPlace) => Promise<"open" | "gone" | "none" | "later">;
  /** Waits until the page holds the open text as `holds` wants it; false: it did not come. */
  readonly comes: (place: TextPlace, holds: (words: string) => boolean) => Promise<boolean>;
  /** Changes the words of a text by `change`, as one change of the person's; it gives the place for the cursor. */
  readonly retype: (place: TextPlace, change: () => number | undefined) => void;
  /** Takes back the act `did`, once every act before it is decided. Undefined: nothing can be sent now. It ends when the page holds what came of it. */
  readonly takeBack: (did: Did) => (Sent & { /** The server decided it soon: what others did before that is not much. */ readonly inTime: Promise<boolean> }) | undefined;
  /** From what the page holds now on: whether anyone but the person changed one of the blocks since, or it cannot be told. */
  readonly othersSince: () => (refs: readonly Ref[]) => Promise<boolean>;
  /** The line of the words to change is gone: the person is told. */
  readonly gone: () => void;
}

/**
 * One letter for as long as the page lives, whatever it is called in its text. Only its name says whose it is: an equal letter
 * at its place may be another's, who took hers out. Letters are known by their place alone where nobody else can have put them:
 * see `#look`.
 */
interface Letter {
  readonly char: string;
  mark?: TextAnchor;
}
/** What is known of a text that this person typed in. */
interface Known {
  /** Whose letters `letters` are. */
  text: SharedText | undefined;
  lineage: string | undefined;
  letters: Letter[];
  names: Map<string, Letter>;
  /** The text is closed: others may have changed it since. */
  isShut: boolean;
  /** The letters of a line that was typed in before its text was open, while what was typed goes into the text. */
  early?: readonly Letter[] | undefined;
}
/** The letters of a text before some typing in it and after; what others typed since is in neither. */
interface TypedPart {
  readonly place: TextPlace;
  was: readonly Letter[];
  is: readonly Letter[];
}
interface ActPart extends Did {
  /** Its id when it was first done: each turn gives it another. */
  readonly first: string;
  /** The letters its blocks had before it: when it is taken back, these stand there again under new names. */
  before: ReadonlyMap<string, readonly Letter[]>;
  /** Asked of what was done since `before` was read. */
  others: ReturnType<UndoingHost["othersSince"]>;
}
type Part = TypedPart | ActPart;
interface Step {
  parts: Part[];
  at: number;
}

/** What an act gives back when it is refused. */
interface Tried {
  readonly refs: readonly Ref[];
  /** The letters its lines had before it. */
  readonly was: Map<string, readonly Letter[]>;
  redo: Step[];
  /** The steps from before it. */
  readonly stood: ReadonlySet<Step>;
}

/** Typing in one line without a pause this long is one step. */
const PAUSE_MS = 4000;
const MOST = 100;
const keyOf = ({ ref, slot }: TextPlace) => `${ref} ${slot}`;
const placeOf = (key: string): TextPlace => ({ ref: key.slice(0, key.indexOf(" ")), slot: key.slice(key.indexOf(" ") + 1) });
const wordsOf = (letters: readonly Letter[]) => letters.map(({ char }) => char).join("");
const isNamed = (text: SharedText): text is NamedText => "mark" in text;
const nameOf = ({ start: [bunch, counter] }: TextAnchor) => `${bunch} ${String(counter)}`;
const isTyped = (part: Part): part is TypedPart => "place" in part;

export class Undoing {
  readonly #host: UndoingHost;
  #undo: Step[] = [];
  #redo: Step[] = [];
  /** What the person does now, of several parts. */
  #now: Part[] | undefined;
  /** The newest step takes more typing. */
  #goesOn = false;
  /** What is typed next in this text belongs to this act. */
  #takes: { readonly step: Step; readonly key: string } | undefined;
  readonly #known = new Map<string, Known>();
  /** The acts of `trying` on their way, the oldest first; each goes from here once it is taken or refused. */
  readonly #tried: Tried[] = [];
  readonly #asked: ("undo" | "redo")[] = [];
  #busy = false;

  constructor(host: UndoingHost) {
    this.#host = host;
  }

  /** All that `does` does is one step. */
  together<T>(does: () => T): T {
    if (this.#now !== undefined) return does();
    const parts: Part[] = (this.#now = []);
    try {
      return does();
    } finally {
      this.#now = undefined;
      // What was typed in a line that an act made comes after the act, and all other typing before it.
      const made = new Set(parts.flatMap((part) => (isTyped(part) ? [] : (part.made ?? []))));
      const turn = (part: Part) => (isTyped(part) ? (made.has(part.place.ref) ? 2 : 0) : 1);
      if (parts.length > 0) this.#add({ parts: parts.toSorted((one, other) => turn(one) - turn(other)), at: Date.now() });
    }
  }
  /**
   * `does` is one step, as with `together`, with an act in it that writes or takes the lines `refs`. `refused` is to be called when
   * that act is refused and the page has the lines `back` as they were before: nothing of the step counts then, and in any
   * other line what `does` typed is taken back. What the person typed in `refs` since is no step either; in other lines it is one.
   */
  trying<T>(refs: readonly Ref[], does: () => T): { readonly result: T; readonly refused: (back: ReadonlySet<Ref>) => void } {
    const before = this.#undo.at(-1);
    // The steps by themselves: any of them may be refused, or done again, before this one is decided.
    const tried: Tried = { refs, was: new Map(this.#lettersIn(refs)), redo: this.#redo, stood: new Set([...this.#undo, ...this.#redo]) };
    const result = this.together(does);
    const step = this.#undo.at(-1);
    if (step === undefined || step === before) return { result, refused: () => undefined };
    const own = [...step.parts];
    /** Takes it from the list; those after it. */
    const decided = () => {
      const at = this.#tried.indexOf(tried);
      return at < 0 ? [] : (this.#tried.splice(at, 1), this.#tried.slice(at));
    };
    const act = own.find((part): part is ActPart => !isTyped(part));
    if (act) {
      this.#tried.push(tried);
      void act.saved.then((revision) => { if (revision !== null) decided(); });
    }
    const refused = (back: ReadonlySet<Ref>) => {
      const later = decided();
      for (const [key, letters] of tried.was) {
        const { ref } = placeOf(key);
        const known = this.#known.get(key);
        // A later act has the line: is that refused too, the line is as it was before this one.
        if (!back.has(ref)) later.find((one) => one.refs.includes(ref))?.was.set(key, letters);
        else if (known) known.letters = [...letters];
      }
      for (const part of own.toReversed()) if (isTyped(part) && !refs.includes(part.place.ref)) this.#change(part.place, part.is, part.was);
      const since = () => [...this.#undo, ...this.#redo].filter((one) => !tried.stood.has(one));
      // The step itself too: an undo of it may be under way, and has taken it out.
      for (const one of new Set([step, ...since()])) one.parts = one.parts.filter((part) => !own.includes(part) && !(isTyped(part) && refs.includes(part.place.ref)));
      this.#undo = this.#undo.filter(({ parts }) => parts.length > 0);
      this.#redo = this.#redo.filter(({ parts }) => parts.length > 0);
      this.#goesOn = false;
      const [next] = later;
      if (since().length === 0) this.#redo = tried.redo;
      // Nothing that still counts was done between the two.
      else if (next && [...next.stood].every((one) => tried.stood.has(one) || one.parts.length === 0)) next.redo = tried.redo;
    };
    return { result, refused };
  }
  #add(step: Step): void {
    this.#undo.push(step);
    if (this.#undo.length > MOST) this.#undo.shift();
    this.#redo = [];
    this.#asked.length = 0;
    this.#goesOn = true;
  }

  /** The person puts `words` in place of the letters from `from` to `to`; `edit` does it. */
  typed(place: TextPlace, from: number, to: number, words: string, edit: () => void): void {
    const last = this.#undo.at(-1);
    const part = last?.parts.at(-1);
    const goesOn = this.#now === undefined && this.#goesOn && last && part && isTyped(part) && keyOf(part.place) === keyOf(place) && Date.now() - last.at < PAUSE_MS;
    if (goesOn) {
      this.#type(part, from, to, words, edit);
      last.at = Date.now();
      return;
    }
    const begin = (parts: Part[]) => {
      const all = this.#look(place, true)?.letters ?? [];
      const typed: TypedPart = { place, was: [...all], is: [...all] };
      parts.push(typed);
      this.#type(typed, from, to, words, edit);
    };
    if (this.#now === undefined && this.#goesOn && last && this.#takes?.step === last && this.#takes.key === keyOf(place) && Date.now() - last.at < PAUSE_MS) {
      begin(last.parts);
      last.at = Date.now();
    } else this.together(() => { begin(this.#now ?? []); });
  }
  /** What the person types next in that text is one step with what they did last. */
  goesOnIn(place: TextPlace): void {
    const step = this.#undo.at(-1);
    this.#takes = step && { step, key: keyOf(place) };
  }
  #type(part: TypedPart, from: number, to: number, words: string, edit: () => void): void {
    const known = this.#look(part.place);
    const text = this.#host.text(part.place);
    if (known === undefined || text === undefined) {
      edit();
      return;
    }
    const at = (n: number) => this.#letterAt(known, text, n);
    const cut = Array.from({ length: to - from }, (_, n) => at(from + n));
    /** Behind the nearest letter to the left that is one of `letters`. */
    const placeIn = (letters: readonly Letter[]) => {
      for (let left = from - 1; left >= 0; left--) {
        const n = letters.indexOf(at(left));
        if (n >= 0) return n + 1;
      }
      return 0;
    };
    // Letters that others typed since the step began, and that go now.
    const theirs = cut.filter((letter) => !part.is.includes(letter));
    if (theirs.length > 0) part.was = part.was.toSpliced(placeIn(part.was), 0, ...theirs);
    const start = placeIn(part.is);
    edit();
    // Pi Roam leaves out half a character: what it did not take was not typed.
    const put = text.now().slice(from, from + words.length) === words ? words : "";
    const letters = this.#put(known, text, from, put, cut.length);
    part.is = part.is.filter((letter) => !cut.includes(letter)).toSpliced(start, 0, ...letters);
  }

  /** The person's act goes out. Told before the page shows it. */
  did(act: Did): void {
    const part: ActPart = { ...act, first: act.id, before: this.#lettersIn(act.refs), others: this.#host.othersSince() };
    this.together(() => { this.#now?.push(part); });
    void act.saved.then((revision) => { if (revision === null) this.#drop(part); });
  }
  /** Takes back that act now, whatever was done since. Whether it is. */
  async takeBack(act: Did): Promise<boolean> {
    // Undone and done again since, it stands under another id.
    const stands = this.#undo.flatMap(({ parts }) => parts).find((one): one is ActPart => !isTyped(one) && one.first === act.id);
    const part = stands ?? { ...act, first: act.id, before: new Map(), others: this.#host.othersSince() };
    if ((await this.#turnAct(part)) !== "done") return false;
    this.#drop(part);
    return true;
  }
  #drop(part: Part): void {
    const without = (steps: readonly Step[]) => steps.filter((step) => {
      step.parts = step.parts.filter((one) => one !== part);
      return step.parts.length > 0;
    });
    [this.#undo, this.#redo] = [without(this.#undo), without(this.#redo)];
  }
  /** There is nothing to take back any more. */
  forget(): void {
    [this.#undo, this.#redo] = [[], []];
    this.#asked.length = 0;
    this.#tried.length = 0;
    this.#known.clear();
  }

  /** The text opens, and what was typed before goes into it right after this; or it was opened, or something changed in it, or it closes right after this. */
  heard(place: TextPlace, what: "opens" | "opened" | "changed" | "closes"): void {
    const known = this.#known.get(keyOf(place));
    const text = this.#host.text(place);
    if (known === undefined || text === undefined) return;
    if (what === "opens") {
      const early = known.text && !isNamed(known.text) ? known.letters : undefined;
      this.#look(place, true);
      known.early = early;
    } else if (what === "opened" && known.early) {
      const early = known.early;
      known.early = undefined;
      // Every letter that stood in the text has its name by now: one without was put in by this page.
      this.#look(place, true, { letters: lettersOf(early, text.now()), stood: new Set(known.letters) });
    } else if (known.early) return;
    else if (what !== "changed" || text !== known.text || (isNamed(text) && lineageOf(text) !== known.lineage)) this.#look(place, true);
    if (what === "closes" && isNamed(text)) known.isShut = true;
  }

  undo(): void {
    this.#ask("undo");
  }
  redo(): void {
    this.#ask("redo");
  }
  /** One after another: the next finds its words where the one before left them. */
  #ask(what: "undo" | "redo"): void {
    this.#asked.push(what);
    if (!this.#busy) void this.#run();
  }
  async #run(): Promise<void> {
    this.#busy = true;
    try {
      for (let what = this.#asked.shift(); what !== undefined; what = this.#asked.shift()) await this.#turn(what);
    } finally {
      this.#busy = false;
    }
  }
  async #turn(what: "undo" | "redo"): Promise<void> {
    const isUndo = what === "undo";
    const step = (isUndo ? this.#undo : this.#redo).pop();
    if (step === undefined) return;
    this.#goesOn = false;
    const [place, redo] = [this.#undo.length, this.#redo];
    const turned: Part[] = [];
    for (const part of isUndo ? step.parts.toReversed() : [...step.parts]) {
      const end = isTyped(part) ? await this.#turnTyped(part, isUndo) : await this.#turnAct(part);
      if (end === "done") {
        turned.push(part);
        continue;
      }
      // Typing with none of its letters there any more is over: done again it would put them in twice.
      if (end === "nothing") {
        step.parts = step.parts.filter((one) => one !== part);
        continue;
      }
      // All of a step or none of it.
      for (const one of turned.reverse()) if (step.parts.includes(one)) await (isTyped(one) ? this.#turnTyped(one, !isUndo) : this.#turnAct(one));
      if (end === "later") (isUndo ? this.#undo : this.#redo).push(step);
      return;
    }
    if (step.parts.length === 0) return;
    if (!isUndo) this.#undo.splice(place, 0, step);
    // A new act meanwhile ended what could be done again.
    else if (this.#redo === redo) redo.push(step);
  }

  async #turnAct(part: ActPart): Promise<"done" | "refused" | "later"> {
    if (typeof (await part.saved) !== "number") return "refused";
    const { writes = [], others } = part;
    const back = [...part.before].map(([key, letters]) => ({ key, place: placeOf(key), letters })).filter(({ place }) => writes.includes(place.ref));
    // Equal words do not say who typed them. Asked before it goes too: a block may go with it.
    const isHers = back.length > 0 && !(await others(writes));
    const [before, since] = [this.#lettersIn(part.refs), this.#host.othersSince()];
    const sent = this.#host.takeBack(part);
    if (sent === undefined) return "later";
    if (typeof (await sent.saved) !== "number") return "refused";
    Object.assign(part, { id: sent.id, before, others: since });
    part.turned?.();
    // A line that went with it is in no answer: what another did there while the act waited is not known.
    if (!isHers || !(await sent.inTime)) return "done";
    const anew: (typeof back[number] & { readonly there: readonly Letter[] })[] = [];
    for (const one of back) {
      const words = wordsOf(one.letters);
      if (await this.#host.comes(one.place, (now) => now === words)) anew.push({ ...one, there: this.#look(one.place, true)?.letters ?? [] });
    }
    if (anew.length === 0 || (await others(writes))) return "done";
    for (const { key, place, letters, there } of anew) {
      // What came while it was asked is not in the answer.
      const now = this.#look(place, true)?.letters ?? [];
      if (now.length === there.length && now.every((letter, n) => letter === there[n])) this.#look(place, true, { letters, stood: new Set(before.get(key)) });
    }
    return "done";
  }
  async #turnTyped({ place, was, is }: TypedPart, isUndo: boolean): Promise<"done" | "nothing" | "refused" | "later"> {
    const [from, to] = isUndo ? [is, was] : [was, is];
    if (!this.#mayChange(place, from, to)) {
      const end = await this.#host.open(place);
      if (end === "later") return "later";
      if (end !== "open") {
        if (end === "gone") this.#host.gone();
        return "refused";
      }
    }
    let at: number | undefined;
    this.#host.retype(place, () => (at = this.#change(place, from, to)));
    // What was typed and taken out again at once is a step all the same.
    const isEmpty = from.length === to.length && from.every((letter, n) => letter === to[n]);
    return at === undefined && !isEmpty ? "nothing" : "done";
  }
  /** A line whose text is not open yet knows only the letters typed in it itself: for any other its text must say where it is. */
  #mayChange(place: TextPlace, from: readonly Letter[], to: readonly Letter[]): boolean {
    const text = this.#host.text(place);
    if (text === undefined || isNamed(text)) return text !== undefined;
    const stands = new Set(this.#look(place, true)?.letters);
    return from.every((letter) => stands.has(letter) && (letter.mark === undefined || to.includes(letter)));
  }
  /** Takes out the letters of `from` that `to` has not, and puts in those of `to` that `from` has not. Where the last change ends. */
  #change(place: TextPlace, from: readonly Letter[], to: readonly Letter[]): number | undefined {
    const known = this.#look(place, true);
    const text = this.#host.text(place);
    if (known === undefined || text === undefined) return undefined;
    const [had, stays] = [new Set(from), new Set(to)];
    const goes = (letter: Letter | undefined) => letter !== undefined && had.has(letter) && !stays.has(letter);
    let caret: number | undefined;
    for (let end = known.letters.length; end > 0; end--) {
      if (!goes(known.letters[end - 1])) continue;
      let start = end - 1;
      while (start > 0 && goes(known.letters[start - 1])) start--;
      text.edit(start, end, "");
      known.letters.splice(start, end - start);
      caret = start;
      end = start + 1;
    }
    const stands = new Set(known.letters);
    const comes = (letter: Letter | undefined) => letter !== undefined && !had.has(letter) && !stands.has(letter);
    for (let first = 0; first < to.length; first++) {
      if (!comes(to[first])) continue;
      let last = first + 1;
      while (last < to.length && comes(to[last])) last++;
      const run = to.slice(first, last);
      // Beside the letter next to it, if that stands and nobody wrote on at its word; one further away says little. Else by the words: putting in takes nothing from anybody.
      const [before, after] = [to[first - 1], to[last]];
      const others = (letters: readonly Letter[]) => letters.filter((letter) => !comes(letter));
      const [left, was, now] = [others(to.slice(0, first)).length, wordsOf(others(to)), text.now()];
      const beside = before && stands.has(before) ? known.letters.indexOf(before) + 1 : after && stands.has(after) ? known.letters.indexOf(after) : undefined;
      const at = beside === undefined || (isInWord(now, beside) && !isInWord(was, left)) ? placeAgain(left, was, now) : beside;
      const words = wordsOf(run);
      text.edit(at, at, words);
      known.letters.splice(at, 0, ...run);
      for (const [n, letter] of run.entries()) {
        stands.add(letter);
        this.#name(known, text, at + n, letter);
      }
      caret = at + words.length;
      first = last - 1;
    }
    return caret;
  }

  /** The letters of every text in these blocks that the person typed in, but of none that is closed: they may be others by now. */
  #lettersIn(refs: readonly Ref[]): ReadonlyMap<string, readonly Letter[]> {
    const known = [...this.#known.keys()].filter((key) => refs.includes(placeOf(key).ref)).map((key) => [key, this.#look(placeOf(key), true)] as const);
    return new Map(known.flatMap(([key, one]) => (one === undefined || one.isShut ? [] : [[key, [...one.letters]]])));
  }
  /**
   * What is known of a text, brought up to the text the person types in now, and with `all` its letters as they stand now.
   * `anew`: its letters, one by one, where some were just put in anew; those that `stood` there before are none of these.
   */
  #look(place: TextPlace, all = false, anew?: { readonly letters: readonly Letter[]; readonly stood: ReadonlySet<Letter> }): Known | undefined {
    const text = this.#host.text(place);
    const known = this.#known.get(keyOf(place)) ?? { text: undefined, lineage: undefined, letters: [], names: new Map<string, Letter>(), isShut: false };
    this.#known.set(keyOf(place), known);
    if (text === undefined) return known;
    const isOther = text !== known.text;
    const wasShut = known.isShut;
    known.isShut = false;
    if (!isNamed(text)) {
      // Its letters are followed one by one from here on.
      if (isOther) known.letters = lettersOf(wasShut ? [] : known.letters, text.now());
      known.text = text;
      return known;
    }
    const lineage = lineageOf(text);
    const isRenamed = lineage !== undefined && lineage !== known.lineage;
    if (!all && !isOther && !isRenamed) return known;
    if (isRenamed) this.#rename(known, text);
    const words = text.now();
    const named = words.split("").map((_, n) => known.names.get(nameOf(text.mark(n))));
    const stands = new Set(named);
    known.letters = words.split("").map((char, n) => {
      const [is, put] = [named[n], anew?.letters[n]];
      const may = put !== undefined && !stands.has(put) ? put : undefined;
      if (is !== undefined && (may === undefined || anew?.stood.has(is) === true || anew?.letters.includes(is) === true)) return is;
      const letter = may ?? { char };
      this.#name(known, text, n, letter);
      return letter;
    });
    known.text = text;
    known.lineage = lineage ?? known.lineage;
    return known;
  }
  /** Pi Roam named the letters of the text anew: each is found by its last name, if it still knows that. */
  #rename(known: Known, text: NamedText): void {
    const letters = new Set(known.names.values());
    known.names = new Map();
    for (const letter of letters) {
      const now = letter.mark && text.rangeOf(letter.mark);
      if (now?.kind !== "range") continue;
      letter.mark = now.anchor;
      known.names.set(nameOf(now.anchor), letter);
    }
  }
  #name(known: Known, text: SharedText, at: number, letter: Letter): void {
    if (!isNamed(text) || at >= text.now().length) return;
    letter.mark = text.mark(at);
    known.lineage = letter.mark.lineage;
    known.names.set(nameOf(letter.mark), letter);
  }
  #letterAt(known: Known, text: SharedText, at: number): Letter {
    const letter = isNamed(text) ? known.names.get(nameOf(text.mark(at))) : known.letters[at];
    if (letter !== undefined) return letter;
    const made: Letter = { char: text.now().charAt(at) };
    this.#name(known, text, at, made);
    return made;
  }
  /** New letters that stand in the text from `at` on, in place of `cut`. */
  #put(known: Known, text: SharedText, at: number, words: string, cut: number): Letter[] {
    const letters = words.split("").map((char): Letter => ({ char }));
    for (const [n, letter] of letters.entries()) this.#name(known, text, at + n, letter);
    if (!isNamed(text)) known.letters.splice(at, cut, ...letters);
    return letters;
  }
}

const lineageOf = (text: NamedText) => (text.now() === "" ? undefined : text.mark(0).lineage);
/** `letters` as they stand in `now`, by the words around what changed; new ones for what is not theirs. */
function lettersOf(letters: readonly Letter[], now: string): Letter[] {
  const { from, to, words } = editOf(wordsOf(letters), now);
  return [...letters.slice(0, from), ...words.split("").map((char): Letter => ({ char })), ...letters.slice(to)];
}
