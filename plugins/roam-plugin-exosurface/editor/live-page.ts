// One surface on the page: what the page holds of it, its drawing, and the texts a person types in. It knows no React and no
// connection: its host asks the server for it, and opens the texts it names in `wanted`.
import type { TextAnchor } from "@earendil-works/pi-roam/v1";
import { Ahead, EarlyLine, secondPart, type Step } from "./ahead.ts";
import type { BlockBody, Ref } from "./blocks.ts";
import { changedSince } from "../../roam-page-code/built/live-moves.js";
import type { CommentPlaces } from "./comment-places.ts";
import type { ExoMarks } from "./exo-marks-drawing.ts";
import type { Change, Lines } from "./finished-changes.ts";
import { Folds } from "./folds.ts";
import { saidOf } from "./looking.ts";
import { openPlaying } from "./playing.ts";
import { openSight, type Sight } from "./sight.ts";
import { isAtTop, steady } from "./steady.ts";
import { openSuggestions, type Suggested, valueIn } from "./suggestion.ts";
import { type Live, type News, type Shown, SurfaceCopy } from "./surface-copy.ts";
import { type DrawingOptions, openDrawing, type SurfaceDrawing } from "./surface-drawing.tsx";
import { itemsOfSeveral, type MenuBlock, type MenuPage, openBlockMenu } from "./block-menu.ts";
import { allButKept, inGroup, isKept, openKeptLook } from "./keeping.ts";
import { nearOf, type PutAside } from "./letters.ts";
import { openSeveral } from "./keeping-several.ts";
import { letterAt, openMarkedLines } from "./marked-lines.ts";
import { besideMarks, withoutMarks } from "./word-marks.ts";
import { openHandles } from "./moving-handles.ts";
import { deleteSeveral, toldOf } from "./moving-items.ts";
import { headsOf } from "./moving.ts";
import { type Marker, markerBehind, markerIn, markerTyped, openPriorityTags, typedPriority } from "./priority.ts";
import { suggestibleSaid as valueSaid, type SurfaceBlock } from "./surface-page.ts";
import { editOf, fieldAt, lineAt, type SharedText, typeIn, type Typing, writeField } from "./typed.ts";
import { keyInRow } from "./rows.tsx";
import { cellEdits, followControls, followField, type NotDone, type NotRead, suggestedEdits, type ValueEdit, valueEdits } from "./values.ts";
import { openSlashList } from "./slash-list.ts";
import { type Did, type NamedText, type Sent, Undoing } from "./undoing.ts";
import { type Act, type Edit, picksFor, type Selection, takeOut, write } from "./writing.ts";
import { whileSeen } from "./seen.ts";

/** A block whose texts are to be open, all of them. */
export interface Wanted {
  readonly ref: Ref;
  readonly slots: readonly string[];
  /** A new number: its texts are opened anew, to have what an act did to them. */
  readonly again: number;
}
/** An edit as the document takes it: a split at its mark of the letter. */
export type SentEdit = Exclude<Edit, { do: "split" }> | ValueEdit | { readonly do: "split"; readonly ref: Ref; readonly at: TextAnchor; readonly made: Ref };
/** A line that an act here makes or changes, or that was pressed before its text was open. `opens`: the next text opened has it; `saved`: the revision that has it. */
interface Early {
  readonly line: EarlyLine;
  opens: boolean;
  saved?: number;
}
export interface LivePageOptions {
  readonly box: HTMLElement;
  /** The person pressed the button; ends with the server's answer. */
  readonly pressed: (button: Ref) => Promise<void>;
  readonly diagram: NonNullable<DrawingOptions["diagram"]>;
  /** The blocks near the screen, and the one the person is in. */
  readonly wanted: (blocks: readonly Wanted[]) => void;
  /** The person changed something. */
  readonly changed: (change: Omit<Change, "at">) => void;
  /**
   * What changed after `since`; from 0 the whole surface. Undefined: not to be had now, and the page asks again. Null: refused,
   * which the host tells the person, and the page asks no more until the server tells it something. It never fails.
   */
  readonly ask: (since: number) => Promise<News | null | undefined>;
  /** The person at the page, while that is known. */
  readonly me: () => string | undefined;
  /** Whether the last question failed: the page may not show all there is. */
  readonly behind: (is: boolean) => void;
  readonly comments: CommentPlaces;
  readonly marks: ExoMarks;
  /** Letters of Exo's were just drawn as if typed, in that block; null: none are left to draw. */
  readonly inked?: (ref: Ref | null) => void;
  /**
   * Sends the edits of one act under an id of its own, made on revision `seen`, once the letters before it are saved. Answers the revision it is saved
   * in, null when it is refused, which the host tells the person, and undefined when this page will not hear. Undefined at
   * once: it cannot be sent now.
   */
  readonly act: (id: string, edits: readonly SentEdit[], seen: number) => Promise<number | null | undefined> | undefined;
  /** The person lets Exo's suggestion go; ends with the server's answer. It never fails. */
  readonly letGo: (one: Suggested) => Promise<void>;
  /** What the person wrote at that field is no time, or no number, and it shows its value again; undefined: it could be read. */
  readonly read: (at: string, wrong: NotRead | undefined) => void;
  /** What the person did cannot be done. */
  readonly notDone: (what: NotDone) => void;
  /** Keeps on the device all that was typed in a line since the act `until` made or changed it, until its text has the act; without one, until its text is open. */
  readonly typedEarly: (ref: Ref, until: string | undefined, steps: readonly Step[]) => void;
  /** The act takes what was typed early out of the line, or of it only the `cut`: the device keeps it until the act is decided (`Letters.putAside`). Without an act: the line has it again. */
  readonly putAside: (ref: Ref, act: string | undefined, how?: PutAside) => void;
  /** Keeps on the device what stands in the field of a value while the person writes there; "": nothing that would be lost (`Letters.writes`). */
  readonly keepValue: (ref: Ref, field: string, said: string) => void;
  /** What stood in that field is in `act` now, as `said`: offered when that is refused (`Letters.sent`). */
  readonly valueSent: (ref: Ref, field: string, act: string, said: string) => void;
  /** What stood in that field is given back to the person: its line is gone, or it could not be sent. */
  readonly valueLeft: (ref: Ref, field: string, why: "gone" | "refused") => void;
  /** That text is open: `use` types the words there. */
  readonly movedIn: (ref: Ref, use: () => void) => void;
  /** That text will not open: the line was removed, or the server refused it. What was typed early is given back to the person. */
  readonly neverIn: (ref: Ref, why: "gone" | "refused" | "mayNotWrite") => void;
  /** The person wants to ask Exo about the blocks they selected. */
  readonly askExo: () => void;
  /** A ref never used. */
  readonly newRef: () => Ref;
  /** Arrow up in the first line's first row: puts the cursor before that letter of what stands above the lines; false: it takes none. */
  readonly above: (at: number) => boolean;
}
/** The cursor stands before letter `at` of this text. */
export interface CursorPlace {
  readonly ref: Ref;
  readonly slot: string;
  readonly at: number;
}
/** Where the cursor of the page before this one was, in a text that held `words`, and what was `typed` there since that page went. */
export interface LeftCursor extends CursorPlace {
  /** Nothing had begun the line yet. */
  readonly isNew: boolean;
  readonly words: string;
  readonly typed: string;
  /** The person did not go elsewhere. */
  readonly stays: boolean;
  /** All of it is in this page, or with the person. Until then it stays where it was left. */
  readonly taken: () => void;
}
/** What `clear` took away. */
export interface Cleared {
  /** Whether it is saved; the person was told why not. */
  readonly saved: Promise<boolean>;
  /** Puts all of it back where it was, as one act, once it was `saved`. Whether that is. */
  back(): Promise<boolean>;
}
export interface LivePage {
  /** The surface as the page holds it now. */
  readonly lines: Lines;
  /** What the person folded on this page. */
  readonly folds: Folds;
  /** What the server tells now. */
  follow(live: Live): void;
  /** Whether this person may type on this page. */
  allow(typing: boolean): void;
  /** One of the wanted texts is open. The caller says when it `changed`, and that it is `closed` while its words can be read. */
  opened(ref: Ref, slot: string, text: NamedText): { changed(): void; closed(): void };
  /** One of them cannot be opened. */
  refused(ref: Ref, slot: string): void;
  /** Removes all that is not kept, as one act of the person's. Null: there is nothing to remove, or nothing can be sent now. */
  clear(): Cleared | null;
  /**
   * The edits of an act as they are to go: a line it makes may stand elsewhere since an act before it was refused. Of an act that `did` sent and
   * that is not decided, once the page has done what the answers to those before it ask; those are decided by then, as the delivery goes in order.
   * Any other act goes at once, as it is: the page does not know what stands before it, and what stands behind it waits for it.
   */
  toSend(id: string, edits: readonly SentEdit[]): Promise<readonly SentEdit[]>;
  /** An act of the person's that went out beside the page's own, on these blocks: one more they can take back. What it gives takes it back at once; whether it is. */
  acted(act: Did): () => Promise<boolean>;
  /** The surface as it is saved, with the words as they are now. */
  readonly stands: () => Stands;
  /** Calls `reader` each time that may have changed, until what it gives is called. */
  readonly subscribe: (reader: () => void) => () => void;
  /** The page has the surface under a new id: what it did under the last is that one's, and comes back as saved. */
  renewed(): void;
  /** Where the person's cursor is; undefined when it is in no text. */
  cursor(): (CursorPlace & Pick<LeftCursor, "isNew">) | undefined;
  /** The blocks the person selected, in reading order; empty: none. */
  chosen(): readonly Ref[];
  /** Ends that selection. */
  endChoice(): void;
  /** Those of these blocks that are on the surface; all of them while the page does not hold it. */
  left(refs: readonly Ref[]): readonly Ref[];
  /** Brings these blocks into view, and selects them where they still stand beside each other. */
  show(refs: readonly Ref[]): void;
  /** Puts the cursor before letter `at` of the first line that takes it; false: none does. */
  toFirst(at: number): boolean;
  /** Asks for what the page before left as soon as this one can tell what may be typed in: its letters go in their line, or back to the person, and the cursor where it was if it `stays`. */
  putBack(left: () => LeftCursor | undefined): void;
  /** What the person sees of the surface; undefined at its very top. */
  inSight(): Sight | undefined;
  /** Asks for what they saw on the page before as soon as this one has the surface's lines, and brings it in sight again. */
  sees(left: () => Sight | undefined): void;
  /** Puts the cursor there again, after something that stood over the page. False: that text can be typed in no more. */
  returnTo(place: CursorPlace): boolean;
  close(): void;
}

/** The surface at one revision, its blocks in reading order. */
interface Stands {
  readonly revision: number;
  readonly blocks: readonly Shown[];
}

/** The words behind an undone act come right after its answer, if they come. */
const COMES_MS = 3000;
/** How long an undo waits to hear who else changed its lines. */
const ASKED_MS = 1000;
const PLAIN: BlockBody = { type: "text", text: true, value: { as: "plain" } };
/** Between a question that failed and the next, twice as long each time. */
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 30_000;
/** Where a press is never for a line: a control or the comments. */
const NO_LINE = "button, a, input, textarea, select, label, [role=button], .marks, .thread";
/** Whether a press on `one` may be for a line: not in a drawing. Of what stands in a bullet only the room is: its area itself, and the row of a line right in it. */
const isRoom = (one: Element): boolean => {
  if (one.closest(NO_LINE)) return false;
  const area = one.closest(".viz");
  if (area === null) return true;
  const bullet = area.closest<HTMLElement>(".b");
  if (bullet?.dataset["type"] !== "bullet" || !isRoom(bullet)) return false;
  if (one === area || one.matches(".held")) return true;
  const line = one.closest(".b");
  // The element a line's frame is put in, and those around it that only wrap.
  let around = line === bullet ? one : line?.parentElement;
  if (!around?.firstElementChild?.matches(".b")) return false;
  do around = around.parentElement; while (around instanceof HTMLElement && around.style.display === "contents");
  return around?.matches(".held") === true;
};
/** Whether a press there is on empty space, from which a drag selects blocks: beside or between the lines, or around them all, and on no words and no scroll bar. */
const isEmptyAt = (box: HTMLElement, { target, clientX: x, clientY: y }: MouseEvent): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (box.contains(target) && (target.closest(".txt") || !isRoom(target))) return false;
  // Words that are no line's, as what Exo did, are the browser's to select; the dot of a bullet is none.
  if ([...target.childNodes].some((one) => one instanceof Text && one.data.trim() !== "") && !target.matches(".dotb")) return false;
  if (!box.contains(target) && !target.contains(box)) return false;
  const whole = target === document.body || target === document.documentElement;
  const { left, top } = whole ? { left: 0, top: 0 } : target.getBoundingClientRect();
  const { clientLeft, clientTop, clientWidth, clientHeight } = whole ? document.documentElement : target;
  return getComputedStyle(target).display === "inline" || (x < left + clientLeft + clientWidth && y < top + clientTop + clientHeight);
};
/** What an open text says and what the server tells of the change come one after the other, by no more than this. */
const TOGETHER_MS = 50;
/** Before a line the person was about to begin is tried again. */
const AGAIN_MS = 50;
/** Whether a person types there, in a shadow root too. */
const isField = (one: Element | null): boolean =>
  one?.shadowRoot?.activeElement ? isField(one.shadowRoot.activeElement) : one instanceof HTMLElement && (one.isContentEditable || one.matches("input, textarea, select, iframe"));
const keyOf = (ref: Ref, slot: string) => `${ref} ${slot}`;
/** Before which letter of the line the selection starts. */
export const startIn = (line: HTMLElement, { startContainer, startOffset }: Range) => letterAt(line, startContainer, startOffset);
/** Whether the selection is in the first or the last row of the line. */
export const isInEdgeRow = (line: HTMLElement, range: Range, edge: "first" | "last") => {
  const [row, all] = [range.getClientRects()[0], line.getBoundingClientRect()];
  return !row || (edge === "first" ? row.top - all.top : all.bottom - row.bottom) < row.height * 0.8;
};

export function openLivePage({ box, pressed, diagram, wanted, changed, ask, me, behind, act, letGo, read, notDone, typedEarly, putAside, keepValue, valueSent, valueLeft, movedIn, neverIn, askExo, newRef, above, comments, marks, inked = () => undefined }: LivePageOptions): LivePage {
  const copy = new SurfaceCopy();
  const texts = new Map<string, NamedText>();
  const typings = new Map<string, Typing>();
  const fields = new Map<Ref, HTMLTextAreaElement>();
  const near = new Set<Ref>();
  const ahead = new Ahead();
  /** Until their text is open, and has the act. */
  const early = new Map<Ref, Early>();
  /** The marker of a priority that the person typed in a line and that is no tag yet. Any other stays text. */
  const marked = new Map<Ref, Marker>();
  /** The lines whose text the server refused to open: nobody types there until it does. */
  const shut = new Set<Ref>();
  /** How often the texts of a block were opened anew. */
  const again = new Map<Ref, number>();
  /** The line that is there to be typed in and in no document: its first letter makes it. */
  let draft: Ref | undefined;
  /** The column it is in, under a title with nothing below; null: it is the page's last line. */
  let draftIn: Ref | null = null;
  /** The person pressed for it. Else it is there as nothing else was: once something is, it is not seen, and still takes their letters. */
  let asked = false;
  /** The blocks as drawn, without the draft. */
  let shown: readonly SurfaceBlock[] = [];
  /** The page holds the surface, an empty one too. */
  let known = false;
  /** It was not drawn to be typed on yet. */
  let isOpening = true;
  let live: Live | undefined;
  let mayType = false;
  let asking = false;
  /** Exo's values beside a person's, as the server told them last with the revision the page holds. */
  let suggested: Live["suggestions"] = [];
  /** What the person cleared comes back: its lines, then the row over them, until she types or presses among them. The cursor is there by the page's doing, not hers: at the top of the page what comes pushes the lines down, and nothing scrolls. */
  let comingBack: "lines" | "row" | undefined;
  /** The times and amounts the person writes in, each with its block as it was at the first letter, what was held there and the revision that was of, until what they wrote is decided. */
  const writing = new Map<string, { readonly ref: Ref; readonly field: string; readonly block: SurfaceBlock; readonly holds: string | undefined; readonly since: number }>();
  /** The questions that failed since the last answer, and the wait before the next one. */
  let failed = 0;
  let nextQuestion: ReturnType<typeof setTimeout> | undefined;
  const life = new AbortController();
  const closed = () => life.signal.aborted;
  let told = "";
  let back: (() => LeftCursor | undefined) | undefined;
  let seenBefore: (() => Sight | undefined) | undefined;
  let nextBack: ReturnType<typeof setTimeout> | undefined;
  /** It was in a cell or a field, whose text is not open yet. */
  let backIn: CursorPlace | undefined;
  /** It was in a line that this draw gives a new frame. Never kept after the draw, so it takes no cursor from where the person is later. */
  let inOld: CursorPlace | undefined;
  /** Its texts are to be open wherever it is: an undo changes them. */
  let undoes: Ref | undefined;
  /** What the person does now, for the undo of it. */
  let doing: (Pick<Change, "moved" | "cleared"> & { readonly refs: readonly Ref[] }) | undefined;
  /** Each looks whether what it waits for is there. */
  const waits = new Set<() => void>();
  const look = () => { for (const one of [...waits]) one(); };
  const readers = new Set<() => void>();
  const tellReaders = () => { for (const reader of readers) reader(); };
  /** Ends once it `holds`, or after `ms`, or with the page. Whether it holds. */
  const until = (holds: () => boolean, ms?: number) => new Promise<boolean>((done) => {
    const end = () => {
      waits.delete(one);
      clearTimeout(timer);
      done(holds());
    };
    const one = () => { if (closed() || holds()) end(); };
    const timer = ms === undefined ? undefined : setTimeout(end, ms);
    waits.add(one);
    one();
  });

  const words = (ref: Ref, slot: string) => typings.get(keyOf(ref, slot))?.words() ?? (slot === "" ? early.get(ref)?.line.now() : undefined) ?? texts.get(keyOf(ref, slot))?.now() ?? copy.words(ref, slot);
  /** Lines whose open text has new words from elsewhere, with what they show until the page knows whose those are: Exo's are played. */
  const held = new Map<Ref, string>();
  const drawnWords = (ref: Ref, slot: string) => (slot === "" ? held.get(ref) : undefined) ?? words(ref, slot);
  // Not `words`: while a word is composed that gives what stands in the line, before its text has it.
  const lines: Lines = {
    said: (ref) => {
      const block: MenuBlock | undefined = shown.find((one) => one.ref === ref);
      if (block === undefined) return null;
      const slots = copy.block(ref)?.slots ?? (block.text ? [""] : []);
      return saidOf({ ...block, value: { ...block.value }, slots }, (slot) => (slot === "" ? early.get(ref)?.line.now() : undefined) ?? texts.get(keyOf(ref, slot))?.now() ?? copy.words(ref, slot));
    },
    order: () => shown.map(({ ref }) => ref),
  };
  /** Does what the person did to these blocks, and tells it as a change of theirs. */
  const byPerson = <T>(refs: readonly Ref[], does: () => T, how: Pick<Change, "typing" | "moved" | "cleared"> = {}): T => {
    const [before, order] = [new Map(refs.map((ref) => [ref, lines.said(ref)])), lines.order()];
    const outer = doing;
    doing = { refs, moved: how.moved, cleared: how.cleared };
    const result = does();
    doing = outer;
    changed({ refs, before: { said: (ref) => before.get(ref) ?? null, order: () => order }, after: lines, ...how });
    return result;
  };
  const refsOf = (edits: readonly (Edit | ValueEdit)[]) =>
    edits.flatMap((edit) => (edit.do === "undo" ? [] : edit.do === "insert" ? [edit.block.ref] : edit.do === "split" ? [edit.ref, edit.made] : edit.do === "join" ? [edit.ref, edit.into, ...(edit.between ?? [])] : [edit.ref]));
  /** The blocks whose words the edits write or take away. */
  const writtenBy = (edits: readonly (Edit | ValueEdit)[]) =>
    edits.flatMap((edit) => (edit.do === "remove" || edit.do === "join" ? withHeld(refsOf([edit])) : edit.do === "value" ? (edit.words ?? []).map(({ ref = edit.ref }) => ref) : edit.do === "move" || edit.do === "keep" || edit.do === "priority" || (edit.do === "turn" && edit.block.text && edit.words === undefined) ? [] : refsOf([edit])));
  const drawField = (ref: Ref) => {
    const field = fields.get(ref);
    if (!field) return;
    writeField(field, words(ref, "value"));
    field.setAttribute("aria-label", withoutMarks(words(ref, "")));
  };
  /** Lines and fields take letters once their text is open. `only`: nothing changed but the texts of that block; each other whose texts did needs a call of its own, or one without it. */
  const allow = (only?: Ref) => {
    draws(() => { drawing.allow({ line: (ref, slot = "") => mayType && typings.has(keyOf(ref, slot)), values: mayType }, only); });
    for (const ref of only === undefined ? fields.keys() : [only]) {
      const field = fields.get(ref);
      if (!field) continue;
      // No caret before its text is open: letters typed then would go nowhere.
      field.disabled = !typings.has(keyOf(ref, "value"));
      field.readOnly = !mayType;
    }
    comeBack();
    if (backIn === undefined || !mayType || !typings.has(keyOf(backIn.ref, backIn.slot))) return;
    const { ref, slot, at } = backIn;
    backIn = undefined;
    if (document.activeElement?.contains(box) === false) return;
    if (slot !== "value") putCaret(ref, at, slot);
    else {
      fields.get(ref)?.focus();
      fields.get(ref)?.setSelectionRange(at, at);
    }
  };
  /** Takes what the page before left, once it is known which lines there are and whether the person may type. */
  const comeBack = () => {
    if (back === undefined || !known || !(mayType || live?.mayEdit === false)) return;
    const from = back;
    // Drawing asks for it again.
    back = undefined;
    const left = from();
    if (left === undefined) return;
    const { ref, slot, at, words: before, typed, stays, isNew } = left;
    if (mayType && isNew && !begin(left)) {
      back = from;
      clearTimeout(nextBack);
      nextBack = setTimeout(comeBack, AGAIN_MS);
      return;
    }
    left.taken();
    if (mayType && isNew) return;
    if (slot !== "") {
      if (stays) backIn = left;
      return;
    }
    // The line as the person had it, until its text is open and has all that was typed before.
    const line = new EarlyLine(isNew ? "" : before, (steps) => { typedEarly(ref, undefined, steps); });
    const put = () => {
      if (isNew) line.edit(0, 0, wholeOf(left));
      else line.edit(at, at, typed);
    };
    // Nor is a line there that an act still on its way makes: nothing waits for it.
    const isThere = isNew || copy.block(ref)?.slots.includes("") === true;
    if (!mayType || !isThere) {
      if (typed !== "") put();
      neverIn(ref, isThere ? "mayNotWrite" : "gone");
      return;
    }
    if (!stays && typed === "") return;
    early.set(ref, { line, opens: true, saved: 0 });
    if (typed !== "") byPerson([ref], () => { undoing.typed({ ref, slot: "" }, at, at, typed, put); }, { typing: true });
    const text = texts.get(keyOf(ref, ""));
    if (text) {
      moveIn(ref, line, text);
      undoing.heard({ ref, slot: "" }, "opened");
    }
    join(ref, "");
    redraw(ref, "");
    allow(ref);
    if (stays) putCaret(ref, at + typed.length);
  };
  const wholeOf = ({ at, words: before, typed }: LeftCursor) => before.slice(0, at) + typed + before.slice(at);
  /** Begins the line that the person was about to write, with what they typed. False: nothing can be sent yet. */
  const begin = (left: LeftCursor): boolean => {
    const { at, typed, stays } = left, all = wholeOf(left);
    if (all === "") {
      if (!stays) return true;
      show(true);
      if (draft !== undefined) putCaret(draft, 0);
      return true;
    }
    const made = newRef();
    const sent = byPerson([made], () => {
      const act = did([{ do: "insert", block: { ...PLAIN, ref: made }, words: { "": all }, parent: null, before: null }]);
      if (act) show();
      return act;
    });
    if (sent && stays) putCaret(made, at + typed.length);
    return sent !== undefined;
  };
  /** The text of the line is open: what was typed in it before goes in there. */
  const moveIn = (ref: Ref, line: EarlyLine, text: NamedText) => {
    early.delete(ref);
    undoing.heard({ ref, slot: "" }, "opens");
    movedIn(ref, () => { line.goesOnIn(text); });
  };
  /** The title of a column is shown, and nobody types in it. */
  const isTitle = (ref: Ref) => drawing.frames.get(ref)?.head !== undefined;
  /** Where the words of a line, or of a row's cell, are typed. */
  const lineFor = (ref: Ref, slot: string) => {
    const frame = drawing.frames.get(ref);
    return slot === "" ? (isTitle(ref) ? undefined : frame?.p?.t) : frame?.row?.texts.get(slot);
  };
  /** Joins an open text to what it is typed in, once both are there. */
  const join = (ref: Ref, slot: string) => {
    const key = keyOf(ref, slot);
    const text = (slot === "" ? early.get(ref)?.line : undefined) ?? texts.get(key);
    const line = lineFor(ref, slot);
    const field = slot === "value" ? fields.get(ref) : undefined;
    const place = line ? lineAt(line) : field ? fieldAt(field) : undefined;
    if (!text || !place || typings.has(key)) return;
    // What stands there may be older than the text.
    if (line) {
      drawing.reworded(ref, slot);
      if (slot === "") comments.reworded();
    } else drawField(ref);
    const own: SharedText = {
      now: () => text.now(),
      edit: (from, to, typed) => { byPerson([ref], () => { undoing.typed({ ref, slot }, from, to, typed, () => { text.edit(from, to, typed); }); }, { typing: true }); },
    };
    typings.set(key, typeIn(place, own, () => { redraw(ref, slot); }, copy.block(ref)?.value["long"] === true));
  };
  /** Draws in the lines: after the letters that stand there and were not told of yet are taken in. */
  const draws = (draw: () => void) => {
    for (const typing of typings.values()) typing.hear();
    draw();
    playing.drawn();
    for (const typing of typings.values()) typing.drawn();
  };
  const part = (key: string) => {
    typings.get(key)?.hear();
    typings.get(key)?.stop();
    typings.delete(key);
  };
  const redraw = (ref: Ref, slot: string) => {
    draws(() => {
      if (slot !== "value") drawing.reworded(ref, slot);
      drawField(ref);
    });
    marks.reworded(ref);
    if (slot === "") folds.reworded(ref);
    // Not for each letter of her own: that would draw the comments anew each time.
    if (slot === "" && lineFor(ref, "") !== document.activeElement) comments.reworded();
    tellReaders();
  };
  /** Shows the words that are there now, all of them. */
  const showAll = (ref: Ref) => {
    if (held.delete(ref)) redraw(ref, "");
    playing.finish(ref);
  };
  /** Whether the server tells of an operation on that block that the page has not taken in: only then may the words be Exo's. */
  const isTold = (ref: Ref) => live?.recent.some((one) => one.ref === ref && one.other > copy.revision) === true;
  /** What each line shows, before something new is drawn. */
  const shows = () => new Map(copy.blocks.map(({ ref }) => [ref, drawnWords(ref, "")]));
  /** After which revision the last answer told what changed. */
  let heardFrom = 0;
  /** Whether that answer told of a change of Exo's there: what an undo brought back is Exo's too, and nothing new. */
  const isExosNow = (ref: Ref) => {
    const block = copy.block(ref);
    return block?.changedBy.kind === "exo" && block.at > heardFrom;
  };
  /** Plays what is new of Exo's since the lines showed `was`. */
  const arrive = (was: ReadonlyMap<Ref, string>) => {
    playing.arrive(copy.blocks.map(({ ref }) => ({ ref, was: was.get(ref), byExo: isExosNow(ref) })));
  };
  /** Keeps what a line shows when its open text changed elsewhere; false: it shows the change at once. */
  const holds = (ref: Ref): boolean => {
    if (held.has(ref)) return true;
    const line = lineOn(ref);
    if (!playing.may() || early.has(ref) || line === undefined || line === document.activeElement || line.textContent === words(ref, "")) return false;
    held.set(ref, line.textContent);
    if (isExosNow(ref) && copy.block(ref)?.words[""] === words(ref, "")) {
      // The page was told of it before the text came.
      const was = shows();
      held.delete(ref);
      redraw(ref, "");
      arrive(was);
      return true;
    }
    setTimeout(() => { if (!closed() && held.has(ref) && !isTold(ref)) showAll(ref); }, TOGETHER_MS);
    return true;
  };
  const keptLook = openKeptLook(() => shown);
  const tags = openPriorityTags({ menu: openBlockMenu(box, life.signal), blocks: () => shown, mayChange: () => mayType, revision: () => copy.revision, act: (edits) => { menuPage.act(edits); } });
  const drawing: SurfaceDrawing = openDrawing({
    box,
    words: drawnWords,
    pressed,
    diagram,
    picked: (choice, option) => { set(choice, option); },
    moved: (slider, to) => { set(slider, to); },
    framed: (ref, frame) => {
      const on = document.activeElement?.closest<HTMLElement>(".txt");
      const selected = getSelection();
      if (on && selected?.rangeCount && box.contains(on) && !frame.contains(on) && lineIn() === ref) inOld = { ref, slot: on.dataset["slot"] ?? "", at: startIn(on, selected.getRangeAt(0)) };
      // A block that is drawn in another way now, as a row whose drawing has other fields, has a new frame: its texts are joined to that.
      for (const key of [...typings.keys()]) if (frame.row ? key.startsWith(`${ref} `) : key === keyOf(ref, "")) part(key);
      for (const [cell, field] of frame.row?.values ?? []) followField(field, { ...writes(ref, `cell:${cell}`), set: (said) => { set(ref, said, cell); }, done: () => { putCaret(ref, Infinity); } });
      sight.observe(frame);
      keptLook.framed(ref, frame);
      tags.framed(ref, frame);
      comments.framed(ref, frame);
      if (drawing.frames.get(ref) === frame) handles.framed(ref, frame);
      marks.framed(ref, frame);
      folds.framed(ref, frame);
      if (frame.p) followControls(frame.p, { ...writes(ref, "value"), set: (said) => { set(ref, said); }, done: () => { putCaret(ref, Infinity); } });
    },
    field: (ref, place) => {
      if (place === null) {
        part(keyOf(ref, "value"));
        fields.delete(ref);
        return;
      }
      const field = document.createElement("textarea");
      field.rows = copy.block(ref)?.value["long"] === true ? 3 : 1;
      place.replaceChildren(field);
      fields.set(ref, field);
      drawField(ref);
      join(ref, "value");
      allow(ref);
    },
  });
  const folds = new Folds({
    box,
    frames: drawing.frames,
    words: (ref) => words(ref, ""),
    here: () => (comments.host.contains(document.activeElement) ? comments.about ?? undefined : box.contains(document.activeElement) ? lineIn() : undefined),
    redraw: () => { show(); },
  });
  const scroller = scrollerOf(box);
  const person = openSight({ box, scroller, signal: life.signal });
  /** Where a line's words stand, where it shows them itself. */
  const lineOn = (ref: Ref) => {
    const line = drawing.frames.get(ref)?.p?.t;
    return line?.hidden === false ? line : undefined;
  };
  const playing = openPlaying({ lineOf: lineOn, steadily: (draw) => { steady(box, scroller, draw); }, inked });
  // Before the cursor has its place in the line.
  for (const what of ["mousedown", "focusin"] as const)
    box.addEventListener(what, ({ target }) => {
      const ref = target instanceof Element ? target.closest(".txt")?.closest<HTMLElement>(".b")?.dataset["id"] : undefined;
      if (ref !== undefined) showAll(ref);
    }, { capture: true, signal: life.signal });
  // The page scrolls inside the host's own scroller, and a margin counts only from there.
  const sight = new IntersectionObserver((seen) => {
    for (const { target, isIntersecting } of seen) {
      const ref = (target as HTMLElement).dataset["id"] ?? "";
      if (isIntersecting) near.add(ref);
      else near.delete(ref);
    }
    tellWanted();
    leave();
  }, { root: scroller, rootMargin: "100% 0px" });
  const tellWanted = () => {
    const inIt = lineIn();
    const now = copy.blocks.flatMap(({ ref }): Wanted[] => {
      const slots = copy.block(ref)?.slots ?? [];
      // Words typed before its text was open go in, wherever the line is now.
      return slots.length > 0 && (early.get(ref)?.line.typed === true || (drawing.frames.has(ref) && (near.has(ref) || ref === inIt || ref === undoes))) ? [{ ref, slots, again: again.get(ref) ?? 0 }] : [];
    });
    const say = JSON.stringify(now);
    if (say === told || closed()) return;
    told = say;
    wanted(now);
  };
  box.addEventListener("focusout", () => {
    tellWanted();
    leave();
  }, { signal: life.signal });
  /** A block's texts give its words once all of them are open. */
  const settle = (ref: Ref) => {
    if (copy.block(ref)?.slots.every((slot) => texts.has(keyOf(ref, slot))) === true) copy.open(ref, (slot) => texts.get(keyOf(ref, slot))?.now());
    else copy.close(ref);
  };
  const lineIn = () => document.activeElement?.closest<HTMLElement>(".b, .thread")?.dataset["id"];
  const cursor = (): ReturnType<LivePage["cursor"]> => {
    const on = document.activeElement;
    const ref = lineIn();
    if (ref === undefined || !box.contains(on)) return undefined;
    if (on instanceof HTMLTextAreaElement) return on === fields.get(ref) ? { ref, slot: "value", at: on.selectionStart, isNew: false } : undefined;
    const selected = getSelection();
    return on instanceof HTMLElement && on.matches(".txt") && selected?.rangeCount ? { ref, slot: on.dataset["slot"] ?? "", at: startIn(on, selected.getRangeAt(0)), isNew: ref === draft } : undefined;
  };
  /** The cursor, and after how many blocks its line stands. */
  const stood = () => {
    const was = cursor(), at = shown.findIndex(({ ref }) => ref === was?.ref);
    return was?.slot === "" && at >= 0 ? { was, at } : undefined;
  };
  /** The same, of a line that went with the cursor in it while the act `by` on it waited; or, without `by`, of one where a refusal left the cursor: the news that it is gone can come after that, `until` then. */
  let fell: { readonly stood: NonNullable<ReturnType<typeof stood>>; readonly by?: string; readonly until: number } | undefined;
  /** One of a long paste, or that the person was at, now far from the screen and with nothing typed that its text has not: the page holds its words, and opens its text when it comes near. */
  const isLeft = (ref: Ref, { line, saved }: Early) => saved !== undefined && saved <= copy.revision && !line.typed && !near.has(ref) && ref !== lineIn();
  /** Lets go of the lines the person has left. Not at once: the focus goes out of one line before it is in the next, which a press may have just opened. */
  const leave = () => {
    setTimeout(() => { if (!closed() && [...early].some(([ref, one]) => isLeft(ref, one))) show(); });
  };
  /** The blocks to draw. A surface with none has a draft, and so has one where the person `asks` for a line, while they are in it. */
  const blocksNow = (asks: boolean): readonly SurfaceBlock[] => {
    shown = ahead.over(copy.blocks, copy.revision);
    if (!shown.some(({ ref }) => ref === draftIn)) draftIn = null;
    const stays = draft !== undefined && (lineIn() === draft || early.get(draft)?.line.now() !== "");
    if (!known || !mayType || !(shown.length === 0 || stays || asks)) {
      if (draft !== undefined) early.delete(draft);
      draft = undefined;
      draftIn = null;
      return shown;
    }
    if (draft === undefined) {
      const ref = newRef();
      draft = ref;
      asked = false;
      const line: EarlyLine = new EarlyLine("", (steps) => {
        if (ref === draft) {
          draft = undefined;
          if (did([{ do: "insert", block: { ...PLAIN, ref }, words: { "": "" }, parent: draftIn, before: null }], line) === undefined) draft = ref;
          show();
        }
        typedIn(ref, steps);
      });
      early.set(ref, { line, opens: true });
    }
    asked ||= asks;
    return withDraft();
  };
  /** The blocks shown, and the draft where its first letter makes it: below all that its column holds. */
  const withDraft = (): readonly SurfaceBlock[] => {
    if (draft === undefined) return shown;
    const inColumn = new Set(draftIn === null ? [] : withHeld([draftIn]));
    return shown.toSpliced(shown.findLastIndex(({ ref }) => inColumn.has(ref)) + 1 || shown.length, 0, { ...PLAIN, ref: draft, parent: draftIn });
  };
  /** Whether `ref` is a column with a title and nothing under it: there is an empty line to write in, which is in no document. */
  const isBareTitle = (ref: Ref | undefined): ref is Ref => ref !== undefined && mayType && isTitle(ref) && !shown.some(({ parent }) => parent === ref);
  /** Puts the cursor in that line. */
  const writeUnder = (column: Ref) => {
    draftIn = column;
    show(true);
    if (draft !== undefined) putCaret(draft, 0);
  };
  /** The acts of this page that are not decided, in the order they go: when the page has heard how each ended, and its edits as they are now. */
  const onTheirWay = new Map<string, { readonly heard: Promise<void>; readonly now: () => readonly (Edit | ValueEdit)[] }>();
  /** The act that each of those lines waits for. */
  const waitsFor = new Map<Ref, string>();
  const typedIn = (ref: Ref, steps: readonly Step[]) => {
    const until = waitsFor.get(ref);
    if (until !== undefined) typedEarly(ref, until, steps);
  };
  /** The lines the edits make or change, with their words after them; the lines they take away have none. */
  const linesAfter = (id: string, edits: readonly (Edit | ValueEdit)[], made?: EarlyLine) => {
    const lines = new Map<Ref, Early | undefined>();
    const line = (ref: Ref, base: string) => new EarlyLine(base, (steps) => { typedIn(ref, steps); });
    const now = (ref: Ref) => early.get(ref)?.line ?? line(ref, words(ref, ""));
    for (const edit of edits) {
      if (edit.do === "insert" && edit.block.text) lines.set(edit.block.ref, { line: made ?? line(edit.block.ref, edit.words[""] ?? ""), opens: true });
      else if (edit.do === "remove") lines.set(edit.ref, undefined);
      else if (edit.do === "text" && (edit.slot ?? "") !== "") continue; // A cell shows it once its open text has it.
      else if (edit.do === "text") lines.set(edit.ref, { line: line(edit.ref, words(edit.ref, "").replace(edit.old, () => edit.new)), opens: false });
      else if (edit.do === "turn" && !edit.block.text) lines.set(edit.ref, undefined);
      else if (edit.do === "split") {
        const all = words(edit.ref, "");
        lines.set(edit.ref, { line: line(edit.ref, all.slice(0, edit.at)), opens: false });
        lines.set(edit.made, { line: line(edit.made, all.slice(edit.at)), opens: true });
      } else if (edit.do === "join") {
        const [into, joined] = [now(edit.into), now(edit.ref)];
        for (const ref of [edit.ref, ...(edit.between ?? [])]) lines.set(ref, undefined);
        waitsFor.set(edit.into, id);
        lines.set(edit.into, { line: into.with(joined, (steps) => { typedIn(edit.into, steps); }, edit.without), opens: false });
      }
    }
    return lines;
  };
  /** Shows the edits of one act at once and sends them; undefined: they cannot be sent now. `made`: the line that they insert. `touches`: the blocks whose folds open before; Keep changes no line. `began`: where what goes with it began. */
  const did = (edits: readonly (Edit | ValueEdit)[], made?: EarlyLine, touches: readonly Ref[] = refsOf(edits.filter((edit) => edit.do !== "keep")), began?: CursorPlace): Sent | undefined => {
    const sent: SentEdit[] = [];
    for (const edit of edits) {
      const text = edit.do === "split" ? texts.get(keyOf(edit.ref, "")) : undefined;
      if (edit.do !== "split") sent.push(edit);
      else if (text) sent.push({ ...edit, at: text.mark(edit.at) });
      else return undefined;
    }
    const id = newRef();
    const answer = act(id, sent, copy.revision);
    if (answer === undefined) return undefined;
    folds.open(touches);
    // The document has the lines it takes away without the letters no text has yet: an undo brings those in again itself. Not in a line that goes with what holds it: its text gets them before the act.
    const typedGone = new Set(edits.flatMap((edit) => (edit.do === "remove" && typedLine(edit.ref) ? [edit.ref] : [])));
    const tell = () => {
      for (const ref of typedGone) untype(ref);
      undoing.did({ id, saved: answer, moved: doing?.moved, cleared: doing?.cleared, refs: withHeld([...(doing?.refs ?? []), ...refsOf(edits)]), writes: writtenBy(edits), made: edits.flatMap((edit) => (edit.do === "insert" ? [edit.block.ref] : edit.do === "split" ? [edit.made] : [])) });
    };
    if (typedGone.size > 0) {
      const { refused } = undoing.trying([...typedGone], tell);
      void answer.then((revision) => { if (revision === null && !closed()) refused(typedGone); });
      // The undo of an act is no act more to take back.
    } else if (edits[0]?.do !== "undo") tell();
    const lines = linesAfter(id, edits, made);
    const done = ahead.add(edits);
    // And those around where they stand now.
    folds.lead(touches);
    for (const [ref, one] of lines) {
      // What was typed in a line that is joined goes on in the one line; else it went with the act.
      const isTyped = typedGone.has(ref) || early.get(ref)?.line.typed === true;
      const goesOn = isTyped && edits.some((edit) => edit.do === "join" && (edit.ref === ref || edit.into === ref));
      if (!goesOn && early.has(ref)) putAside(ref, id, { givesBack: !isTyped }); // `takeWords` has it, and gives it back.
      if (one === undefined) {
        // What was typed in it is saved by its open text, goes on in the line it is joined to, or is put aside.
        if (early.delete(ref)) typedEarly(ref, id, []);
      } else {
        early.set(ref, one);
        waitsFor.set(ref, id);
      }
      if (one?.line !== made || made === undefined) part(keyOf(ref, ""));
    }
    const heard = answer.then((revision) => {
      onTheirWay.delete(id);
      if (revision === undefined || closed()) return;
      // Once the letters that wait for this answer too are given back (`takeWords`).
      const at = revision === null ? stood() ?? (fell?.by === id ? fell.stood : undefined) : undefined;
      // The person writes in a line that will not be, and its words are offered: the next letters are not for another line.
      const isOffered = at && edits.some((edit) => edit.do === "insert" && edit.block.ref === at.was.ref) && lines.get(at.was.ref)?.line.now() !== "";
      const left = isOffered ? undefined : at;
      if (left) queueMicrotask(() => { putAgain(left, began); });
      if (at || fell?.by === id) fell = left && { stood: left, until: performance.now() + COMES_MS };
      if (revision !== null) done.saved(revision);
      else done.refused();
      for (const [ref, one] of lines) {
        if (one === undefined) continue;
        const isHere = early.get(ref) === one;
        if (revision === null && isHere) {
          early.delete(ref);
          part(keyOf(ref, ""));
        } else {
          // Not here: a later act has the line, and may give it back (`takeWords`).
          one.saved = revision ?? 0;
          if (!one.opens && isHere) again.set(ref, (again.get(ref) ?? 0) + 1);
          one.opens = true;
        }
      }
      show();
    });
    onTheirWay.set(id, { heard, now: () => done.now() });
    return { id, saved: answer };
  };
  /** The edits that give the block, or a row's cell, what the person wrote; none: that changes nothing. */
  const editsOf = (block: SurfaceBlock, field: string, said: boolean | string | number, began?: SurfaceBlock) =>
    field === "value" ? valueEdits(block, said, began) : cellEdits(shown, block.ref, field.slice("cell:".length), String(said), began);
  /** What a block, or a row's cell, holds: a number, a time; undefined: no value is there. */
  const heldAt = (blocks: readonly SurfaceBlock[], ref: Ref, field: string) => {
    const block = blocks.find((one) => one.ref === ref);
    if (field === "value") return block?.type === "input" ? block.value.holds : undefined;
    const drawing = blocks.find((one) => one.ref === block?.parent);
    return drawing?.type === "items" ? drawing.value.fields.find(({ id }) => `cell:${id}` === field)?.holds : undefined;
  };
  /** How the page hears that the person begins to write a value, goes on, and gives it up. */
  const writes = (ref: Ref, field: string) => ({
    begins: () => {
      const block = shown.find((one) => one.ref === ref);
      if (block !== undefined) writing.set(keyOf(ref, field), { ref, field, block, holds: heldAt(shown, ref, field), since: copy.revision });
    },
    wrote: (said: string) => {
      const began = writing.get(keyOf(ref, field)), now = said.trim();
      const block = shown.find((one) => one.ref === ref);
      if (began && block) keepValue(ref, field, now === "" || editsOf(block, field, now, began.block).length === 0 ? "" : said);
    },
    redraw: () => {
      writing.delete(keyOf(ref, field));
      keepValue(ref, field, "");
      show();
    },
  });
  const suggestions = openSuggestions({
    frames: drawing.frames,
    letGo,
    use: (one) => {
      const block = shown.find(({ ref }) => ref === one.ref);
      if (block !== undefined && !closed()) menuPage.act(suggestedEdits(block, one));
    },
  });
  /** Those the server told, and what Exo made of a value while the person still writes it: they see it nowhere else until they are done. */
  const suggestedNow = () => {
    const told = suggested.map((one) => ({ ...one, open: mayType }));
    const meanwhile = [...writing.values()].flatMap(({ ref, field, block }) => {
      const now = copy.blocks.find((one) => one.ref === ref);
      const value = now && valueIn(now, field);
      const was = valueIn(block, field);
      return value === undefined || copy.block(ref)?.changedBy.kind !== "exo" || (was !== undefined && valueSaid(was) === valueSaid(value)) || told.some((one) => one.ref === ref && one.field === field) ? [] : [{ ref, field, value, open: false }];
    });
    return [...told, ...meanwhile].flatMap((one) => {
      const block = shown.find(({ ref }) => ref === one.ref);
      const now = block && valueIn(block, one.field);
      // One that is taken is the value already, before the server tells that it is gone.
      return block === undefined || (one.open && now !== undefined && valueSaid(now) === valueSaid(one.value)) ? [] : [{ ...one, name: words(one.ref, "") || "empty block" }];
    });
  };
  /** These blocks and all that stands in them. */
  const withHeld = (refs: readonly Ref[]): readonly Ref[] => {
    const all = new Set(refs);
    for (const { ref, parent } of shown) if (parent !== null && all.has(parent)) all.add(ref);
    return [...all];
  };
  const stands = (ref: Ref) => shown.some((block) => block.ref === ref);
  const undoing = new Undoing({
    text: ({ ref, slot }) => (slot === "" ? early.get(ref)?.line : undefined) ?? texts.get(keyOf(ref, slot)),
    open: async ({ ref, slot }) => {
      const how = () => {
        if (!stands(ref) || shut.has(ref)) return "gone";
        if (slot === "" && early.has(ref)) return "later";
        if (texts.has(keyOf(ref, slot))) return "open";
        return copy.block(ref)?.slots.includes(slot) === false ? "none" : "later";
      };
      undoes = ref;
      tellWanted();
      await until(() => how() !== "later", COMES_MS);
      undoes = undefined;
      return closed() ? "later" : how();
    },
    comes: async ({ ref, slot }, holds) => {
      if (!stands(ref)) return false;
      undoes = ref;
      tellWanted();
      const text = () => (slot === "" && early.has(ref) ? undefined : texts.get(keyOf(ref, slot)));
      const isThere = await until(() => holds(text()?.now() ?? "") && text() !== undefined, COMES_MS);
      undoes = undefined;
      return isThere;
    },
    retype: ({ ref, slot }, change) => {
      folds.open([ref]);
      const at = byPerson([ref], change);
      redraw(ref, slot);
      const had = slot === "" ? marked.get(ref) : undefined;
      if (had && !markerIn(had, words(ref, ""), at)) marked.delete(ref);
      allow(ref);
      if (at === undefined || isAway()) return;
      if (slot !== "value") putCaret(ref, at, slot);
      else {
        fields.get(ref)?.focus();
        fields.get(ref)?.setSelectionRange(at, at);
      }
    },
    takeBack: ({ id, refs, moved, cleared }) => {
      const [before, order] = [new Map(refs.map((ref) => [ref, lines.said(ref)])), lines.order()];
      const at = shown.findIndex(({ ref }) => refs.includes(ref)), had = refs.filter(stands);
      const sent = did([{ do: "undo", operation: id }], undefined, refs);
      const start = performance.now();
      if (sent && cleared === true) {
        comingBack = "lines";
        void sent.saved.then((revision) => { if (typeof revision !== "number") comingBack = undefined; });
      }
      return sent && {
        id: sent.id,
        inTime: sent.saved.then(() => performance.now() - start <= ASKED_MS),
        saved: sent.saved.then(async (revision) => {
          if (typeof revision !== "number") return revision;
          const isHeld = await until(() => copy.revision >= revision, COMES_MS);
          if (closed()) return undefined;
          if (!isHeld) return revision; // It is taken back; what became of the lines is not known here yet.
          changed({ refs, before: { said: (ref) => before.get(ref) ?? null, order: () => order }, after: lines, moved, cleared });
          folds.open(refs);
          const first = refs.find(takesCursor);
          if (first !== undefined && !isAway()) {
            typeEarly(first);
            putCaret(first, Infinity);
          } else if (first === undefined && had.some((ref) => !stands(ref)) && document.activeElement?.contains(box) !== false) putNear(at); // They went, with the cursor.
          if (comingBack === "lines") comingBack = "row";
          return revision;
        }),
      };
    },
    // Asked of the server: of a line whose text is open the page does not hear who typed in it. Only for this: the page takes its news itself.
    othersSince: () => {
      const since = copy.revision;
      return async (refs) => {
        const news = await Promise.race([ask(since), new Promise<undefined>((done) => { setTimeout(done, ASKED_MS); })]);
        const person = me();
        return !news || person === undefined || news.blocks.some((block) => refs.includes(block.ref) && changedSince(block, since, { kind: "person", person, name: "" }));
      };
    },
    gone: () => { notDone("gone"); },
  });
  /** Something of the surface itself: the comments stand among its lines and are not. */
  const isInLines = (one: EventTarget | null) => one instanceof Element && box.contains(one) && one.closest(".thread") === null;
  /** The person writes elsewhere, as in a comment or the title. */
  const isAway = () => !isInLines(document.activeElement) && isField(document.activeElement);
  /** Gives a block, or a row's `cell`, the value the person set, one act; what cannot be done shows the block's value again. */
  const set = (ref: Ref, said: boolean | string | number, cell?: string) => {
    const block = shown.find((one) => one.ref === ref);
    if (block === undefined || closed()) return;
    const field = cell === undefined ? "value" : `cell:${cell}`, key = keyOf(ref, field);
    const began = writing.get(key);
    const decided = () => { if (writing.get(key) === began) writing.delete(key); };
    const edits = editsOf(block, field, said, began?.block);
    const wrong = typeof edits === "string" ? edits : undefined;
    read(key, wrong);
    if (typeof edits !== "string" && edits.length > 0) {
      byPerson([ref], () => {
        // Exo's change of it that came while they wrote is one they had not seen.
        const sent = did(began === undefined || began.since >= copy.revision ? edits : edits.map((edit) => ({ ...edit, seen: began.since })));
        if (sent === undefined) {
          if (began) valueLeft(ref, field, "refused");
          decided();
        } else {
          if (began) valueSent(ref, field, sent.id, String(said));
          void sent.saved.finally(decided);
        }
        show();
      });
      return;
    }
    if (began) keepValue(ref, field, "");
    decided();
    show();
  };
  const putCaret = (ref: Ref, at: number, slot = "", isSought = true) => {
    folds.open([ref]);
    const line = lineFor(ref, slot);
    if (!line) return;
    several.endWords(); // While they are selected no line takes the cursor.
    line.focus({ preventScroll: true });
    getSelection()?.collapse(line.firstChild ?? line, Math.min(at, line.textContent.length));
    if (isSought) line.scrollIntoView({ block: "nearest" });
  };
  /** Puts the cursor at the end of the nearest line above the place after `at` blocks; is there none, at the start of the one below. */
  const putNear = (at: number, isSought = true) => {
    const refs = shown.map(({ ref }) => ref), above = refs.slice(0, at).findLast(takesCursor), line = above ?? refs.slice(at).find(takesCursor);
    if (line === undefined) return;
    typeEarly(line);
    putCaret(line, above === undefined ? 0 : Infinity, "", isSought);
  };
  /** The cursor as it stood before a refusal: the browser takes it out of a line that is no field for a moment, or goes. Not behind where what comes back `began`. */
  const putAgain = ({ was: { ref, at }, at: after }: NonNullable<ReturnType<typeof stood>>, began?: CursorPlace) => {
    if (closed() || document.activeElement?.contains(box) === false || lineIn() !== undefined) return;
    if (!takesCursor(ref)) {
      putNear(after, false);
      return;
    }
    typeEarly(ref);
    putCaret(ref, began?.ref === ref ? Math.min(at, began.at) : at, "", false);
  };
  /** A finger pressed last, outside a menu, while nothing was being written: a phone's keyboard is closed. */
  let isShut = false;
  /** And an act of the menu leaves it so. */
  let staysShut = false;
  document.addEventListener("pointerdown", ({ target, pointerType }) => {
    if (!(target instanceof Element && target.closest(".menu"))) isShut = pointerType !== "mouse" && !isField(document.activeElement);
  }, { capture: true, signal: life.signal });
  /** The key pressed last, and the one that deleted blocks: still held, it does nothing more anywhere on the page. Where it was let go the page may not hear. */
  let lastKey: string | undefined, spent: string | undefined;
  document.addEventListener("keydown", (event) => {
    isShut = false;
    if (!event.repeat) {
      lastKey = event.key;
      if (spent === lastKey) spent = undefined;
    } else if (event.key === spent) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { capture: true, signal: life.signal });
  /** One act of the handles; `moved`: the blocks it moves, as Exo hears of them. */
  const byHandle = (edits: readonly (Edit | ValueEdit)[], moved: readonly Ref[], caret?: Ref, at = 0) => {
    several.endWords();
    const [first] = edits;
    const gone = edits.every((edit) => edit.do === "remove") ? shown.findIndex(({ ref }) => first?.do === "remove" && ref === first.ref) : -1;
    staysShut = gone >= 0 && isShut;
    const isDone = byPerson(toldOf(shown, edits), () => {
      const sent = did(edits);
      show();
      return sent;
    }, { moved });
    // The menu or the handle that had the focus is gone. The keys work on at once.
    if (isDone && gone >= 0) spent = lastKey;
    if (isDone && gone >= 0 && !staysShut) putNear(gone);
    staysShut = false;
    // What the person chose stands, whatever marker they typed before.
    if (isDone) for (const edit of edits) if (edit.do === "priority") marked.delete(edit.ref);
    if (isDone && caret !== undefined) putCaret(caret, at);
  };
  const menuPage: MenuPage = {
    selectMore: (ref) => { several.start(ref); },
    select: (one, other) => { several.choose(one, other); },
    words, newRef, notDone, blocks: () => shown, revision: () => copy.revision,
    comment: (ref) => { comments.comment(ref); },
    ask: askExo,
    act: (edits, caret, at) => { byHandle(edits, [], caret, at); },
    move: (refs, edits, caret) => { byHandle(edits, headsOf(shown, refs), caret); },
  };
  const several = openSeveral({ box, scroller, frames: drawing.frames, blocks: () => shown, mayChange: () => mayType, offered: (chosen) => {
    // Nothing is offered for what cannot be seen.
    folds.open(chosen.map(({ ref }) => ref));
    return itemsOfSeveral(chosen, menuPage);
  }, takeOut: (how) => takeWords(how), signal: life.signal });
  // What is selected goes with one key while nobody types, by the rule of its menu.
  document.addEventListener("keydown", whileSeen(() => box, (event: KeyboardEvent) => {
    const { target, key } = event;
    if (!["Delete", "Backspace"].includes(key) || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
    if (!(target instanceof Element) || !(box.contains(target) || target.contains(box)) || isField(document.activeElement)) return;
    if (several.hasWords()) return; // The words are selected, not their whole blocks.
    const refs = new Set(several.chosen());
    if (refs.size === 0) return;
    event.preventDefault();
    several.end();
    for (const item of deleteSeveral(shown.filter(({ ref }) => refs.has(ref)), menuPage)) if ("run" in item) item.run();
  }), { signal: life.signal });
  const handles = openHandles({ box, scroller, frames: drawing.frames, chosen: () => several.chosen(), mayChange: () => mayType, signal: life.signal, ...menuPage });
  /** Does what the rules (writing.ts) say of a key, a pick or a paste; false: nothing. */
  const press = (what: Act, selection: Selection): boolean => {
    const blocks = withDraft();
    // Here, not by the document: were it kept no more by then, the words would go.
    if (what.do === "backspace" && isKept(blocks, selection.ref)) {
      notDone("keptStays");
      return true;
    }
    const done = write({ blocks, words }, selection, what, newRef);
    if (done === null) return false;
    const isDone = byPerson(refsOf(done.edits), () => undoing.together(() => {
      // The draft is in no document.
      const edits = done.edits.filter((edit) => edit.do !== "remove" || edit.ref !== draft);
      const [first] = edits;
      const line = first?.do === "split" ? early.get(first.ref)?.line : undefined;
      if (first?.do === "split" && line) {
        // The document has not got all its words yet, and no mark in them: its second part is typed out here and put in a new line.
        const block = blocks.find(({ ref }) => ref === first.ref);
        if (block === undefined) return false;
        const siblings = blocks.filter(({ parent }) => parent === block.parent);
        const before = siblings[siblings.indexOf(block) + 1]?.ref ?? null;
        const all = line.now();
        if (!did(inGroup(block, [{ do: "insert", block: { ...secondPart(block), ref: first.made }, words: { "": all.slice(first.at) }, parent: block.parent, before }]))) return false;
        undoing.typed({ ref: first.ref, slot: "" }, first.at, all.length, "", () => { line.edit(first.at, all.length, ""); });
        redraw(first.ref, "");
      } else if (first?.do === "text" && early.has(first.ref)) {
        // The document has not got all its words yet: this line is typed here, and only the others are the act.
        if (edits.length > 1 && !did(edits.slice(1))) return false;
        const { from, to, words: put } = editOf(first.old, first.new);
        undoing.typed({ ref: first.ref, slot: "" }, from, to, put, () => { early.get(first.ref)?.line.edit(from, to, put); });
        redraw(first.ref, "");
      } else if (edits.length > 0) {
        const last = draft;
        if (edits.length < done.edits.length) draft = undefined;
        if (!did(edits)) {
          draft = last;
          return false;
        }
        if (draft !== last && last !== undefined) {
          early.delete(last);
          part(keyOf(last, ""));
        }
      }
      show();
      return true;
    }));
    if (!isDone) return false;
    const [first] = done.edits;
    const marker = first?.do === "split" ? marked.get(first.ref) : undefined;
    const behind = first?.do === "split" && marker ? markerBehind(marker, words(first.ref, ""), words(first.made, "")) : undefined;
    if (first?.do === "split" && behind) {
      marked.delete(first.ref);
      marked.set(first.made, behind);
    }
    if (done.caret.part === "words") putCaret(done.caret.ref, done.caret.at);
    else drawing.frames.get(done.caret.ref)?.p?.when.focus();
    return true;
  };
  /** The line that was typed in and whose letters no text has yet: no act can name those. */
  const typedLine = (ref: Ref) => {
    const line = early.get(ref)?.line;
    return line?.typed ? line : undefined;
  };
  /** Takes those letters out as typing, so that an undo of what is done to the line next has them again; nothing: it has none. `back` brings them in again. */
  const untype = (ref: Ref) => {
    const line = typedLine(ref);
    if (!line) return undefined;
    const [now, { base }] = [line.now(), line];
    const change = editOf(now, base);
    let back = (): void => undefined;
    undoing.typed({ ref, slot: "" }, change.from, change.to, change.words, () => { back = line.untype(); });
    return { now, base, change, back };
  };
  /**
   * The join without the letters that no text has yet: those are taken out as typing before it, and what stays of them, `put`, is to be typed
   * at letter `at` after it. In this order all of it can be undone: the document takes no join back that was typed in since.
   */
  const joinUntyped = (join: Extract<Edit, { do: "join" }>, at: number, untyped: ReadonlyMap<Ref, ReturnType<typeof untype>>) => {
    const without = { into: "", ref: "", ...join.without };
    let [put, from] = ["", at];
    for (const side of ["into", "ref"] as const) {
      const ref = join[side];
      const typed = untyped.get(ref);
      if (!typed) continue;
      const { now, base, change } = typed;
      if (side === "into") {
        from = Math.min(change.from, at);
        without.into = base.slice(from);
        put += now.slice(from, at);
      } else {
        const start = without.ref.length;
        const same = Math.min(now.length - change.to, now.length - start);
        without.ref = base.slice(0, base.length - same);
        put += now.slice(start, now.length - same);
      }
    }
    const edit: Edit = { do: "join", ref: join.ref, into: join.into, ...(join.between && { between: join.between }), ...(without.into + without.ref !== "" && { without }) };
    return { edit, put, from };
  };
  /** What the page had of a line before a refused act of `takeWords` put this in its place. */
  const insteadOf = new WeakMap<Early, { readonly one: Early | undefined; readonly until: string | undefined }>();
  /** Takes out the words selected over several lines, as one act; false: nothing goes. */
  const takeWords = (how: "delete" | "type"): boolean => {
    if (!mayType) return false;
    for (const typing of typings.values()) typing.hear();
    const parts = several.wordParts().filter(({ ref }) => !isTitle(ref));
    for (const { ref } of parts) showAll(ref);
    const done = takeOut({ blocks: shown, words }, parts);
    if (done === "kept") notDone("keptStays");
    if (done === null || done === "kept") return false;
    const { caret } = done;
    several.end();
    const all = withHeld(refsOf(done.edits));
    // No act can name the words of a line that no text has: where it stays a line, they go as typing.
    const typedHere = new Set(done.edits.flatMap((edit) => (edit.do === "text" && (edit.slot ?? "") === "" && typedLine(edit.ref) ? [edit.ref] : [])));
    // Nor of one that only goes with what holds it, or stays in it: its text gets them before the act.
    const refs = [...new Set(refsOf(done.edits))].filter((ref) => !typedHere.has(ref));
    const were = new Map(refs.map((ref) => [ref, { one: early.get(ref), until: waitsFor.get(ref) }]));
    const isDone = byPerson(all, () => {
      const untyped = new Map<Ref, ReturnType<typeof untype>>();
      const cuts = new Map<Ref, NonNullable<PutAside["cut"]>>();
      let after: ReturnType<typeof joinUntyped> | undefined;
      const { result: sent, refused } = undoing.trying(refs, () => {
        for (const ref of refs) untyped.set(ref, untype(ref));
        const edits = done.edits.flatMap((edit): Edit[] => {
          if (edit.do === "join") return [(after = joinUntyped(edit, caret.at, untyped)).edit];
          if (edit.do !== "text" || !typedHere.has(edit.ref)) return [edit];
          const line = typedLine(edit.ref);
          if (!line) return [];
          const { from, to } = editOf(line.now(), line.now().replace(edit.old, () => edit.new));
          cuts.set(edit.ref, { near: nearOf(line.now().slice(0, from)), cut: line.now().slice(from, to) });
          undoing.typed({ ref: edit.ref, slot: "" }, from, to, "", () => { line.edit(from, to, ""); });
          redraw(edit.ref, "");
          return [];
        });
        return edits.length === 0 ? "typed" : did(edits, undefined, undefined, caret);
      });
      const its = new Map(refs.map((ref) => [ref, early.get(ref)]));
      /** Nothing goes: each line is as it was, with the letters that no text has yet. */
      const giveBack = () => {
        const back = new Set<Ref>();
        for (const [ref, was] of were) {
          untyped.get(ref)?.back();
          const [one, now] = [its.get(ref), early.get(ref)];
          if (one && one !== was.one) insteadOf.set(one, was);
          // A later act has the line: is that refused too, it gives back what is given here.
          if (now !== undefined && now !== one) continue;
          back.add(ref);
          putAside(ref, undefined);
          let { one: line, until } = was;
          const over = one === was.one ? [] : [one];
          for (let next = line && insteadOf.get(line); next; next = line && insteadOf.get(line)) {
            over.unshift(line);
            ({ one: line, until } = next);
          }
          // Typed after an act and taken along by a later one: no line has it any more.
          for (const typed of over.map((gone) => gone?.line.takenOut() ?? [])) {
            if (typed.length === 0) continue;
            typedEarly(ref, undefined, typed);
            neverIn(ref, "refused");
          }
          if (!line) continue;
          // The refusal joined the line to its text if that was open: it is typed in here until its text is opened anew.
          part(keyOf(ref, ""));
          early.set(ref, line);
          if (until === undefined) waitsFor.delete(ref);
          else waitsFor.set(ref, until);
          line.line.tell();
          // Its text may have opened meanwhile.
          if (line.opens) again.set(ref, (again.get(ref) ?? 0) + 1);
        }
        byPerson([...typedHere], () => { refused(back); }, { typing: true });
        for (const ref of typedHere) redraw(ref, "");
        show();
      };
      if (sent === undefined) {
        giveBack();
        return false;
      }
      if (sent !== "typed") for (const [ref, cut] of cuts) putAside(ref, sent.id, { cut });
      if (sent !== "typed") void sent.saved.then((revision) => { if (revision === null && !closed()) giveBack(); });
      show();
      if (after && after.put !== "") {
        const { put, from } = after;
        undoing.goesOnIn(caret);
        undoing.typed(caret, from, from, put, () => { early.get(caret.ref)?.line.edit(from, from, put, true); });
        redraw(caret.ref, "");
      }
      return true;
    });
    if (!isDone) return false;
    if (how === "type") undoing.goesOnIn(caret);
    putCaret(caret.ref, caret.at, caret.slot);
    return true;
  };
  /** Makes the marker that the person typed in the line its tag; `at`: where the cursor stays, without it the line is left. False: there is none, or not yet. */
  const tagTyped = (ref: Ref, at?: number): boolean => {
    const marker = marked.get(ref);
    // The document has not got all the words of an early line yet, and the marker goes only with the tag: once the text is open.
    if (marker === undefined || ref === draft || !mayType || early.has(ref)) return false;
    const typed = typedPriority(ref, words(ref, ""), marker, at);
    if (typed || at === undefined) marked.delete(ref);
    if (typed === undefined) return false;
    const isDone = byPerson([ref], () => {
      if (!did([typed.words, typed.tag])) return false;
      show();
      return true;
    });
    if (isDone && at !== undefined) putCaret(ref, typed.at);
    return isDone;
  };
  /** Whether a line is there for the cursor, its text open or not. */
  const takesCursor = (ref: Ref) => {
    const line = lineFor(ref, "");
    return line?.checkVisibility() === true && !line.closest(".unseen") && (typings.has(keyOf(ref, "")) || copy.block(ref)?.slots.includes("") === true);
  };
  /** Arrow up in the first row of a line and arrow down in its last one go to the line before and after it, to the same letter. */
  const goOn = (event: KeyboardEvent, { line, ref }: { readonly line: HTMLElement; readonly ref: Ref }, range: Range) => {
    if (event.shiftKey || event.ctrlKey || event.metaKey) return;
    const up = event.key === "ArrowUp";
    if (!isInEdgeRow(line, range, up ? "first" : "last")) return;
    const order = withDraft().map((block) => block.ref).filter((one) => one === ref || takesCursor(one) || (one !== draftIn && isBareTitle(one)));
    const next = order[order.indexOf(ref) + (up ? -1 : 1)];
    const at = startIn(line, range);
    if (next === undefined) {
      if (up && above(at)) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (isBareTitle(next)) {
      writeUnder(next);
      return;
    }
    typeEarly(next);
    putCaret(next, besideMarks(words(next, ""), at));
  };
  /** The line that an event is in, when it is typed in. */
  const lineOf = ({ target }: Event) => {
    const line = target instanceof HTMLElement && target.isContentEditable ? target.closest<HTMLElement>(".txt") : null;
    const ref = line?.closest<HTMLElement>(".b")?.dataset["id"];
    return line && ref !== undefined ? { line, ref } : undefined;
  };
  box.addEventListener("keydown", (event) => {
    const on = lineOf(event);
    const selected = getSelection();
    if (slash.key(event)) return;
    if (!on || event.isComposing || !selected?.rangeCount) return;
    if (drawing.frames.get(on.ref)?.row && keyInRow(event, on.line)) return;
    if (["ArrowUp", "ArrowDown"].includes(event.key)) goOn(event, on, selected.getRangeAt(0));
    if (!["Enter", "Backspace"].includes(event.key)) return;
    const { line, ref } = on;
    const at = startIn(line, selected.getRangeAt(0));
    if (event.key === "Enter") {
      event.preventDefault();
      undoing.together(() => {
        if (!selected.isCollapsed) {
          // As typing: what it takes out is saved before the line is made.
          line.dispatchEvent(new InputEvent("beforeinput"));
          lineAt(line).put("");
          line.dispatchEvent(new InputEvent("input", { bubbles: true }));
        }
        if (ref !== draft) press({ do: "enter" }, { ref, at, to: at });
      });
    } else if (at === 0 && selected.isCollapsed) {
      event.preventDefault();
      press({ do: "backspace" }, { ref, at: 0, to: 0 });
    }
  }, { signal: life.signal });
  const slash = openSlashList(box);
  const goBack = (event: Event, again: boolean) => {
    event.preventDefault();
    if (!mayType) return;
    for (const typing of typings.values()) typing.hear();
    slash.close();
    if (again) undoing.redo();
    else undoing.undo();
  };
  /** A time or a number that the person is writing in is theirs until they are done with it: the browser takes back what they wrote. */
  const isWritingValue = (one: EventTarget | null) => (one instanceof HTMLInputElement || one instanceof HTMLTextAreaElement) && (one as (HTMLInputElement | HTMLTextAreaElement) & { dirty?: boolean }).dirty === true;
  document.addEventListener("keydown", whileSeen(() => box, (event: KeyboardEvent) => {
    const { target } = event;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "z" || event.isComposing || event.defaultPrevented) return;
    if (!(target instanceof Element) || isWritingValue(target)) return;
    // Any other field, as the title or a comment, keeps the browser's own undo; and so does a page that shows another surface.
    const isOurs = isInLines(target) || (!isField(target) && (target.contains(box) || box.parentElement?.contains(target) === true));
    if (isOurs) goBack(event, event.shiftKey);
  }), { signal: life.signal });
  // From the browser's menu, and the keys that are only some systems'.
  box.addEventListener("beforeinput", (event) => {
    if (!event.inputType.startsWith("history") || event.target instanceof HTMLInputElement || isWritingValue(event.target) || !isInLines(event.target)) return;
    event.stopPropagation();
    // The browser keeps one order for the whole page: from the title or a comment it would come to a line here.
    if (isInLines(document.activeElement)) goBack(event, event.inputType === "historyRedo");
    else event.preventDefault();
  }, { capture: true, signal: life.signal });
  box.addEventListener("input", (event) => {
    const on = lineOf(event);
    if (!on) return;
    const { line, ref } = on;
    const selected = getSelection();
    const now = line.textContent;
    const had = marked.get(ref);
    // Not what is pasted or dropped there.
    const isTyped = event instanceof InputEvent && event.inputType.startsWith("insert") && !event.inputType.startsWith("insertFrom");
    const caret = selected?.rangeCount ? startIn(line, selected.getRangeAt(0)) : undefined;
    const typed = isTyped && caret !== undefined ? markerTyped(now, caret, event.data ?? "") : undefined;
    const marker = typed ? { ...typed, seen: copy.revision } : had && markerIn(had, now, caret);
    // A row's cell is no line: what is typed there is no marker.
    const isLine = line.dataset["slot"] === undefined;
    if (isLine && marker) marked.set(ref, marker);
    else if (isLine) marked.delete(ref);
    if (event instanceof InputEvent && event.inputType.startsWith("insert") && !event.isComposing && selected?.isCollapsed && selected.rangeCount) {
      const at = startIn(line, selected.getRangeAt(0));
      if (press({ do: "typed" }, { ref, at, to: at })) return;
      if (isLine && /\s$/.test(words(ref, "").slice(0, at)) && tagTyped(ref, at)) return;
    }
    slash.offer(line, picksFor({ blocks: shown, words }, ref), (pick) => { press({ do: "pick", pick }, { ref, at: 0, to: 0 }); });
  }, { signal: life.signal });
  box.addEventListener("focusout", (event) => {
    slash.close();
    const left = lineOf(event);
    // The window losing the focus is no leaving.
    if (left && left.line.dataset["slot"] === undefined) queueMicrotask(() => { if (!closed() && document.activeElement !== left.line) tagTyped(left.ref); });
  }, { signal: life.signal });
  // Before the line itself hears it, which makes one line of what is pasted.
  box.addEventListener("paste", (event) => {
    const on = lineOf(event);
    const text = event.clipboardData?.getData("text/plain") ?? "";
    const selected = getSelection();
    if (!on || !selected?.rangeCount || text.split("\n").filter((one) => one.trim() !== "").length < 2) return;
    const at = startIn(on.line, selected.getRangeAt(0));
    const selection = { ref: on.ref, at, to: at + selected.toString().length };
    if (!press({ do: "paste", text }, selection)) return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal: life.signal });
  /** What was typed in a line whose text will not open goes back to the person. */
  const giveUp = (ref: Ref, why: "gone" | "refused") => {
    part(keyOf(ref, "")); // Its last letters are heard first.
    early.delete(ref);
    neverIn(ref, why);
  };
  /** A line whose text is not open yet is typed in on the page until it is. Unless something is typed, it is as before once the person is gone. */
  const typeEarly = (ref: Ref) => {
    if (!mayType || isTitle(ref) || shut.has(ref) || typings.has(keyOf(ref, "")) || copy.block(ref)?.slots.includes("") !== true) return;
    early.set(ref, { line: new EarlyLine(words(ref, ""), (steps) => { typedEarly(ref, undefined, steps); }), opens: true, saved: 0 });
    join(ref, "");
    allow(ref);
  };
  // Before the browser looks for a place for the cursor.
  box.addEventListener("mousedown", ({ target }) => {
    const ref = target instanceof Element ? target.closest(".txt:not([data-slot])")?.closest<HTMLElement>(".b")?.dataset["id"] : undefined;
    if (ref !== undefined) typeEarly(ref);
  }, { capture: true, signal: life.signal });
  /** The line nearest to a press beside a line's words or between two lines, and where in it. */
  const lineBeside = ({ target, clientX: x, clientY: y }: MouseEvent) => {
    if (!(target instanceof Element) || !box.contains(target) || !isRoom(target) || target.closest(".txt")) return undefined;
    const pressed = target.closest<HTMLElement>(".b")?.dataset["id"];
    let best: { readonly ref: Ref; readonly x: number; readonly y: number; readonly isBefore: boolean; readonly far: number } | undefined;
    for (const [ref, { p }] of drawing.frames) {
      if (!p || !takesCursor(ref)) continue;
      const { left, right, top, bottom } = p.t.getBoundingClientRect();
      // Inside its box, where a letter is found.
      const [nearX, nearY] = [Math.max(left + 1, Math.min(x, right - 1)), Math.max(top + 1, Math.min(y, bottom - 1))];
      // What stands behind the words of the block that is pressed takes them no further away.
      const far = Math.hypot(ref === pressed ? 0 : nearX - x, nearY - y);
      if (best === undefined || far < best.far) best = { ref, x: nearX - left, y: nearY - top, isBefore: x < nearX, far };
    }
    return best;
  };
  /** Puts the cursor at the letter nearest to a press beside the lines, wherever that line is by now: the browser often puts none there. */
  const pressBeside = ({ target }: MouseEvent) => {
    const line = beside && drawing.frames.get(beside.ref)?.p?.t;
    if (!beside || !line || !takesCursor(beside.ref) || !(target instanceof Element) || !box.contains(target) || !isRoom(target) || getSelection()?.isCollapsed === false) return;
    typeEarly(beside.ref);
    const { left, top } = line.getBoundingClientRect();
    const at = "caretPositionFromPoint" in document ? document.caretPositionFromPoint(left + beside.x, top + beside.y) : null;
    const letter = at && line.contains(at.offsetNode) ? letterAt(line, at.offsetNode, at.offset) : undefined;
    line.focus({ preventScroll: true }); // From now on it shows its letters.
    if (letter !== undefined) getSelection()?.collapse(line.firstChild ?? line, letter);
    else getSelection()?.collapse(line, beside.isBefore ? 0 : line.childNodes.length);
  };
  const around = scroller ?? document.body;
  /** The last press began in a line's words: the browser has put the cursor there, wherever the button comes up. */
  let inWords = false;
  /** And where one beside them began: a comment that opens then pushes the lines. */
  let beside: ReturnType<typeof lineBeside>;
  around.addEventListener("mousedown", (event) => {
    inWords = event.target instanceof Element && box.contains(event.target) && event.target.closest(".txt") !== null;
    beside = lineBeside(event);
  }, { capture: true, signal: life.signal });
  // A drag from there selects blocks, and one from a line's words the words; a finger's scrolls, and a pen's is as it was.
  around.addEventListener("pointerdown", whileSeen(() => box, (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.ctrlKey) return;
    if (isEmptyAt(box, event)) several.drag(event);
    else several.dragWords(event);
  }), { capture: true, signal: life.signal });
  /** A press on the empty part of the page and around it: below the last line it is there to write on, on a blank surface anywhere. */
  around.addEventListener("click", whileSeen(() => box, (event: MouseEvent) => {
    if (!(event.target instanceof Node) || !mayType || !known || inWords) return;
    const column = event.target instanceof HTMLElement && event.target.matches(".col") ? event.target.dataset["id"] : undefined;
    if (isBareTitle(column)) {
      writeUnder(column);
      return;
    }
    const last = [...box.children].findLast((one) => one.checkVisibility());
    const below = event.target.contains(box) && !(last && event.clientY < last.getBoundingClientRect().bottom);
    // The title too (title.tsx), but where it is a field itself.
    const isOnName = event.target instanceof HTMLElement && event.target.closest(".surface-name") !== null && !event.target.isContentEditable;
    if (!below && !(shown.length === 0 && (event.target.contains(box) || box.contains(event.target) || isOnName))) {
      pressBeside(event);
      return;
    }
    const end = shown.at(-1);
    if (end?.parent === null && end.type === "text" && end.value.as === "plain" && words(end.ref, "") === "") putCaret(end.ref, 0);
    else {
      show(true);
      if (draft !== undefined) putCaret(draft, 0);
    }
  }), { signal: life.signal });
  box.addEventListener("focusout", (event) => {
    const left = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(".b")?.dataset["id"] : undefined;
    if (left !== undefined && left === draft && shown.length > 0) queueMicrotask(() => { if (!closed()) show(); });
  }, { signal: life.signal });
  /** Puts the cursor in the new frame of its line, if that can be typed in and the person is nowhere else. */
  const toNewFrame = () => {
    const old = inOld;
    inOld = undefined;
    if (old && mayType && typings.has(keyOf(old.ref, old.slot)) && document.activeElement === document.body) putCaret(old.ref, old.at, old.slot);
  };
  const show = (asks = false) => {
    for (const typing of typings.values()) typing.hear();
    inOld = undefined;
    box.classList.toggle("writes", mayType);
    const before = draft, left = stood();
    const now = blocksNow(asks);
    for (const [ref, one] of early)
      if (isLeft(ref, one)) {
        early.delete(ref);
        part(keyOf(ref, ""));
      }
    const there = new Set(now.map(({ ref }) => ref));
    for (const key of typings.keys()) if (!there.has(key.slice(0, key.indexOf(" ")))) part(key);
    if (left && !there.has(left.was.ref)) {
      const { ref } = left.was, line = early.get(ref), by = line && line.saved === undefined ? waitsFor.get(ref) : undefined;
      if (by !== undefined) fell = { stood: left, by, until: Infinity };
      else if (fell?.by === undefined && fell?.stood.was.ref === ref && performance.now() < fell.until) queueMicrotask(() => { putAgain(left); });
    }
    // Removed before its text was open. When it comes back it is a line like any other.
    for (const [ref, { saved }] of early) if (saved !== undefined && saved <= copy.revision && !copy.block(ref)) giveUp(ref, "gone");
    for (const [key, { ref, field, holds }] of writing)
      // Or it is no number or time there any more.
      if (!there.has(ref) || heldAt(now, ref, field) !== holds) {
        writing.delete(key);
        valueLeft(ref, field, there.has(ref) ? "refused" : "gone");
      }
    const beside = [...marks.beside(now, words), ...comments.beside(now), ...handles.beside()];
    const draw = () => {
      draws(() => { drawing.show(now, beside); });
      folds.drawn(beside);
      if (comments.about !== null) comments.host.hidden = folds.hides(comments.about);
    };
    if (folds.prepare(shown, now)) steady(box, scroller, draw);
    else draw();
    keptLook.drawn();
    tags.drawn();
    suggestions.draw(suggestedNow());
    several.drawn();
    for (const ref of early.keys()) {
      join(ref, "");
      const frame = drawing.frames.get(ref);
      const unseen = ref === draft && shown.length > 0 && !asked;
      frame?.classList.toggle("blank", ref === draft && shown.length === 0);
      if (!frame?.p || frame.classList.contains("unseen") === unseen) continue;
      // It holds the cursor alone: named as a place to write, no empty line, and no stop for Tab.
      frame.classList.toggle("unseen", unseen);
      frame.p.t.setAttribute("aria-label", unseen ? "Write a new line" : "Text");
      if (unseen) frame.p.t.tabIndex = -1;
      else frame.p.t.removeAttribute("tabindex");
    }
    queueMicrotask(look);
    for (const ref of near) if (!drawing.frames.has(ref)) near.delete(ref);
    draws(() => { for (const ref of fields.keys()) drawField(ref); });
    for (const key of texts.keys()) {
      const at = key.indexOf(" ");
      settle(key.slice(0, at));
      join(key.slice(0, at), key.slice(at + 1));
    }
    if (known) seeAgain();
    // Then the cursor, which may be elsewhere.
    allow();
    toNewFrame();
    tellWanted();
    // On a surface with nothing on it the cursor is there, unless the person is elsewhere. What opened it, as a row of a sidebar, is not.
    const isElsewhere = isOpening ? isField(document.activeElement) : document.activeElement?.contains(box) === false;
    if (draft !== undefined && draft !== before && !isElsewhere && !staysShut) putCaret(draft, 0);
    if (known && mayType) isOpening = false; // Comments and marks have it drawn before it is known.
    tellReaders();
  };
  const seeAgain = () => {
    const sight = seenBefore?.();
    seenBefore = undefined;
    if (sight) person.again(sight);
  };
  comments.drawnBy(() => { show(); });
  for (const what of ["pointerdown", "keydown", "beforeinput"] as const) box.addEventListener(what, () => { comingBack = undefined; }, { capture: true, signal: life.signal });
  /** From when a button or finger goes down until its click is over; "waits": Exo's rows are to be drawn then. */
  let button: "none" | "down" | "waits" = "none";
  // A tap's mouse events come after its pointer is up.
  for (const what of ["pointerdown", "mousedown"] as const) document.addEventListener(what, () => { if (button === "none") button = "down"; }, { capture: true, signal: life.signal });
  const markedLines = openMarkedLines({ box, isPressed: () => button !== "none", steadily: (draw) => { steady(box, scroller, draw); }, signal: life.signal });
  const pressOver = () => {
    const waited = button === "waits";
    button = "none";
    if (!closed()) markedLines.pressOver();
    if (waited && !closed()) drawMarks();
  };
  // The click comes right after these.
  for (const what of ["pointerup", "pointercancel", "mouseup"] as const) document.addEventListener(what, () => { setTimeout(pressOver); }, { capture: true, signal: life.signal });
  // Let go outside the window, a button is not told of.
  document.addEventListener("pointermove", ({ buttons }) => { if (buttons === 0 && button !== "none") pressOver(); }, { capture: true, passive: true, signal: life.signal });
  // Exo's rows come and go above lines a person reads or types in, and never under a press: its click would fall on another line.
  const drawMarks = () => {
    if (button !== "none") {
      button = "waits";
      return;
    }
    const last = draft === undefined ? undefined : drawing.frames.get(draft);
    const empty = last?.p?.t.textContent === "" ? last : undefined;
    if (isAtTop(scroller, comingBack === undefined ? empty : box)) show();
    else steady(box, scroller, show, empty);
  };
  marks.drawnBy((leadsTo) => {
    if (leadsTo === undefined) {
      drawMarks();
      return;
    }
    // The person asked for these by the press that is going on: at once.
    folds.lead(leadsTo);
    show();
  });
  const widths = new ResizeObserver(() => { marks.sized(box.clientWidth); });
  widths.observe(box);
  const catchUp = async () => {
    if (asking) return;
    clearTimeout(nextQuestion);
    asking = true;
    try {
      while (!closed() && live !== undefined) {
        const asked = live;
        const since = copy.missing(asked);
        if (since === undefined) {
          const isNew = JSON.stringify(asked.suggestions) !== JSON.stringify(suggested);
          suggested = asked.suggestions;
          if (!known || isNew) {
            const first = !known;
            known = true;
            if (first) show();
            else steady(box, scroller, show);
          }
          return;
        }
        const news = await ask(since);
        if (closed()) return;
        if (!news) {
          if (live !== asked) continue; // It was told something meanwhile.
          behind(news === undefined);
          for (const ref of [...held.keys()]) showAll(ref);
          if (news === undefined) nextQuestion = setTimeout(() => { void catchUp(); }, Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** failed++));
          return;
        }
        failed = 0;
        behind(false);
        const was = shows();
        const isFirst = !known;
        copy.take(news, since === 0 ? undefined : since);
        heardFrom = since;
        held.clear();
        known = true;
        if (copy.missing(asked) === undefined) suggested = asked.suggestions;
        const empty = draft === undefined ? undefined : drawing.frames.get(draft);
        const draw = () => {
          show();
          if (!isFirst) arrive(was);
        };
        if (comingBack === "lines" && isAtTop(scroller, box)) draw();
        else steady(box, scroller, draw, empty?.p?.t.textContent === "" ? empty : undefined);
      }
    } finally {
      asking = false;
    }
  };

  return {
    lines, folds,
    follow(now) {
      live = now;
      comeBack();
      void catchUp();
    },
    allow(typing) {
      if (typing === mayType) return;
      mayType = typing;
      if (known) show();
      else allow();
    },
    opened(ref, slot, text) {
      const key = keyOf(ref, slot);
      const one = slot === "" ? early.get(ref) : undefined;
      texts.set(key, text);
      if (slot === "") shut.delete(ref);
      settle(ref);
      if (one?.opens) {
        moveIn(ref, one.line, text);
        redraw(ref, slot);
      }
      undoing.heard({ ref, slot }, "opened");
      join(ref, slot);
      if (slot !== "" && slot !== "value") redraw(ref, slot);
      allow(ref);
      look();
      if (one?.opens) {
        const line = drawing.frames.get(ref)?.p?.t;
        const selected = getSelection();
        tagTyped(ref, line && document.activeElement === line && selected?.rangeCount ? startIn(line, selected.getRangeAt(0)) : undefined);
      }
      return {
        changed: () => {
          undoing.heard({ ref, slot }, "changed");
          if (slot !== "" || !holds(ref)) redraw(ref, slot);
          look();
        },
        closed: () => {
          undoing.heard({ ref, slot }, "closes");
          copy.close(ref); // While its last words can still be read.
          // A line that waits for an act is typed in all the same.
          if (slot !== "" || !early.has(ref)) part(key);
          texts.delete(key);
          // React may be at work, in the middle of a draw of ours: a letter typed just now would be written over by what was drawn before it.
          queueMicrotask(() => {
            if (closed()) return;
            allow(ref);
            void catchUp();
          });
        },
      };
    },
    refused(ref, slot) {
      if (slot !== "" || closed()) return;
      shut.add(ref);
      if (early.get(ref)?.opens !== true) return;
      giveUp(ref, "refused");
      redraw(ref, slot);
      allow(ref);
    },
    clear() {
      const { refs, edits } = allButKept(shown);
      if (!mayType || edits.length === 0) return null;
      const done = byPerson(refs, () => {
        const sent = did(edits);
        show();
        return sent;
      }, { cleared: true });
      return done === undefined ? null : {
        saved: done.saved.then((revision) => typeof revision === "number"),
        back: async () => {
          if (!(await undoing.takeBack({ ...done, refs, cleared: true }))) return false;
          return true;
        },
      };
    },
    async toSend(id, edits) {
      const own = onTheirWay.get(id);
      if (own === undefined) return edits;
      for (const [other, { heard }] of onTheirWay) {
        if (other === id) break;
        await heard.catch(() => undefined);
      }
      const now = own.now();
      return edits.map((edit) => (edit.do === "insert" ? (now.find((one) => one.do === "insert" && one.block.ref === edit.block.ref) as typeof edit | undefined) ?? edit : edit));
    },
    acted(act) {
      const refs = withHeld(act.refs);
      // All that goes this way writes or takes away words: a change of Exo's taken back, a line put back or removed.
      undoing.did({ ...act, refs, writes: refs });
      folds.open(refs);
      folds.await(refs);
      void act.saved.then(async (revision) => { if (typeof revision === "number" && await until(() => copy.revision >= revision, COMES_MS) && !closed()) folds.open(refs); });
      return () => undoing.takeBack({ ...act, refs, writes: refs });
    },
    stands: () => ({
      revision: copy.revision,
      blocks: copy.blocks.flatMap(({ ref }) => {
        const block = copy.block(ref);
        return block === undefined ? [] : [{ ...block, words: Object.fromEntries(block.slots.map((slot) => [slot, words(ref, slot)])) }];
      }),
    }),
    subscribe(reader) {
      readers.add(reader);
      return () => { readers.delete(reader); };
    },
    renewed() {
      undoing.forget();
      shut.clear();
      ahead.clear();
      for (const ref of early.keys()) part(keyOf(ref, ""));
      early.clear();
      draft = undefined;
      if (known) show();
    },
    cursor,
    chosen: () => several.chosen(),
    endChoice: () => { several.end(); },
    left: (refs) => (known ? refs.filter((ref) => shown.some((block) => block.ref === ref)) : refs),
    show(refs) {
      const [first, last] = [refs[0], refs.at(-1)];
      if (first === undefined || last === undefined) return;
      folds.open(refs);
      several.choose(first, last);
      // Moved since, they may have others between them.
      if (several.chosen().join(" ") !== refs.join(" ")) several.end();
      drawing.frames.get(first)?.scrollIntoView({ block: "nearest" });
    },
    toFirst(at) {
      const first = [...shown.map(({ ref }) => ref), ...(draft === undefined ? [] : [draft])].find(takesCursor);
      if (!mayType || first === undefined) return false;
      typeEarly(first);
      putCaret(first, at);
      return true;
    },
    putBack(left) {
      back = left;
      allow();
    },
    inSight: () => person.now(),
    sees(left) {
      seenBefore = left;
      if (known) seeAgain();
    },
    returnTo(place) {
      const { ref, slot, at } = place;
      if (!mayType || copy.block(ref)?.slots.includes(slot) !== true) return false;
      // Its text closed while it was out of sight. A line is typed in before it opens; a cell and a field take the cursor then.
      if (slot === "") {
        typeEarly(ref);
        if (document.activeElement?.contains(box) !== false) putCaret(ref, at);
      } else {
        backIn = place;
        allow(ref);
      }
      return true;
    },
    close() {
      life.abort();
      look();
      slash.close();
      clearTimeout(nextQuestion);
      clearTimeout(nextBack);
      playing.close();
      sight.disconnect();
      widths.disconnect();
      for (const key of [...typings.keys()]) part(key);
      drawing.close();
    },
  };
}

/** What scrolls around the page; null: the window. */
export function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let one = element.parentElement; one !== null; one = one.parentElement)
    if (["auto", "scroll"].includes(getComputedStyle(one).overflowY)) return one;
  return null;
}
