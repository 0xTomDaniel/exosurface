// One surface on the page: what the page holds of it, its drawing, and the texts a person types in. It knows no React and no
// connection: its host asks the server for it, and opens the texts it names in `wanted`.
import { Ahead, EarlyLine } from "./ahead.ts";
import type { BlockBody, Ref } from "./blocks.ts";
import type { CommentPlaces } from "./comment-places.ts";
import type { Change, Lines } from "./finished-changes.ts";
import { saidOf } from "./looking.ts";
import { steady } from "./steady.ts";
import { type Live, type News, SurfaceCopy } from "./surface-copy.ts";
import { type DrawingOptions, openDrawing, type SurfaceDrawing } from "./surface-drawing.tsx";
import type { SurfaceBlock } from "./surface-page.ts";
import { fieldAt, lineAt, type SharedText, typeIn, type Typing, writeField } from "./typed.ts";
import { followControls, type NotRead, type ValueEdit, valueEdits } from "./values.ts";
import { type Act, type Edit, type Selection, write } from "./writing.ts";

/** A block whose texts are to be open, all of them. */
export interface Wanted {
  readonly ref: Ref;
  readonly slots: readonly string[];
}
export interface LivePageOptions {
  readonly box: HTMLElement;
  /** The person pressed the button. */
  readonly pressed: (button: Ref) => void;
  readonly diagram: NonNullable<DrawingOptions["diagram"]>;
  /** The blocks near the screen, and the one the person is in. */
  readonly wanted: (blocks: readonly Wanted[]) => void;
  /** The person changed something. */
  readonly changed: (change: Omit<Change, "at">) => void;
  /** What changed after `since`; from 0 the whole surface. Undefined: not to be had now. */
  readonly ask: (since: number) => Promise<News | undefined>;
  readonly comments: CommentPlaces;
  /**
   * Sends the edits of one act, made on revision `seen`, once the letters before it are saved. Answers the revision it is saved
   * in, null when it is refused, which the host tells the person, and undefined when this page will not hear. Undefined at
   * once: it cannot be sent now.
   */
  readonly act: (edits: readonly (Edit | ValueEdit)[], seen: number) => Promise<number | null | undefined> | undefined;
  /** What the person wrote is no time, or no number: their line shows its value again. */
  readonly notRead: (what: NotRead) => void;
  /** Keeps on the device the words of a line made here, all of them each time, until its text is open. */
  readonly typedEarly: (ref: Ref, words: string) => void;
  /** That text is open: `use` types the words there. */
  readonly movedIn: (ref: Ref, use: () => void) => void;
  /** A ref never used. */
  readonly newRef: () => Ref;
}
export interface LivePage {
  /** The surface as the page holds it now. */
  readonly lines: Lines;
  /** What the server tells now. */
  follow(live: Live): void;
  /** Whether this person may type on this page. */
  allow(typing: boolean): void;
  /** One of the wanted texts is open. The caller says when it `changed`, and that it is `closed` while its words can be read. */
  opened(ref: Ref, slot: string, text: SharedText): { changed(): void; closed(): void };
  /** The page has the surface under a new id: what it did under the last is that one's, and comes back as saved. */
  renewed(): void;
  close(): void;
}

const PLAIN: BlockBody = { type: "text", text: true, value: { as: "plain" } };
const keyOf = (ref: Ref, slot: string) => `${ref} ${slot}`;

export function openLivePage({ box, pressed, diagram, wanted, changed, ask, act, notRead, typedEarly, movedIn, newRef, comments }: LivePageOptions): LivePage {
  const copy = new SurfaceCopy();
  const texts = new Map<string, SharedText>();
  const typings = new Map<string, Typing>();
  const fields = new Map<Ref, HTMLTextAreaElement>();
  const near = new Set<Ref>();
  const ahead = new Ahead();
  /** The lines made here whose text is not open yet. */
  const early = new Map<Ref, EarlyLine>();
  /** The line that is there to be typed in and in no document: its first letter makes it. */
  let draft: Ref | undefined;
  /** The blocks as drawn, without the draft. */
  let shown: readonly SurfaceBlock[] = [];
  /** The page holds the surface, an empty one too. */
  let known = false;
  let live: Live | undefined;
  let mayType = false;
  let asking = false;
  const life = new AbortController();
  const closed = () => life.signal.aborted;
  let told = "";

  const words = (ref: Ref, slot: string) => typings.get(keyOf(ref, slot))?.words() ?? texts.get(keyOf(ref, slot))?.now() ?? copy.words(ref, slot);
  // Not `words`: while a word is composed that gives what stands in the line, before its text has it.
  const lines: Lines = {
    said: (ref) => {
      const block = shown.find((one) => one.ref === ref);
      if (block === undefined) return null;
      const slots = copy.block(ref)?.slots ?? (block.text ? [""] : []);
      return saidOf({ ...block, value: { ...block.value }, slots }, (slot) => texts.get(keyOf(ref, slot))?.now() ?? (slot === "" ? early.get(ref)?.now() : undefined) ?? copy.words(ref, slot));
    },
    order: () => shown.map(({ ref }) => ref),
  };
  /** Does what the person did to these blocks, and tells it as a change of theirs. */
  const byPerson = <T>(refs: readonly Ref[], does: () => T, typing = false): T => {
    const [before, order] = [new Map(refs.map((ref) => [ref, lines.said(ref)])), lines.order()];
    const result = does();
    changed({ refs, before: { said: (ref) => before.get(ref) ?? null, order: () => order }, after: lines, typing });
    return result;
  };
  const refsOf = (edits: readonly (Edit | ValueEdit)[]) => edits.map((edit) => (edit.do === "insert" ? edit.block.ref : edit.ref));
  const drawField = (ref: Ref) => {
    const field = fields.get(ref);
    if (!field) return;
    writeField(field, words(ref, "value"));
    field.setAttribute("aria-label", words(ref, ""));
  };
  /** Lines and fields take letters once their text is open. */
  const allow = () => {
    drawing.allow({ line: (ref) => mayType && typings.has(keyOf(ref, "")), values: mayType });
    for (const [ref, field] of fields) {
      // No caret before its text is open: letters typed then would go nowhere.
      field.disabled = !typings.has(keyOf(ref, "value"));
      field.readOnly = !mayType;
    }
  };
  /** Joins an open text to what it is typed in, once both are there. */
  const join = (ref: Ref, slot: string) => {
    const key = keyOf(ref, slot);
    const text = texts.get(key) ?? (slot === "" ? early.get(ref) : undefined);
    const line = slot === "" ? drawing.frames.get(ref)?.p?.t : undefined;
    const field = slot === "value" ? fields.get(ref) : undefined;
    const place = line ? lineAt(line) : field ? fieldAt(field) : undefined;
    if (!text || !place || typings.has(key)) return;
    // What stands there may be older than the text.
    if (line) drawing.reworded(ref, "");
    else drawField(ref);
    const own: SharedText = {
      now: () => text.now(),
      edit: (from, to, typed) => { byPerson([ref], () => { text.edit(from, to, typed); }, true); },
    };
    typings.set(key, typeIn(place, own, () => { redraw(ref, slot); }, copy.block(ref)?.value["long"] === true));
  };
  const part = (key: string) => {
    typings.get(key)?.stop();
    typings.delete(key);
  };
  const redraw = (ref: Ref, slot: string) => {
    if (slot !== "value") drawing.reworded(ref, slot);
    drawField(ref);
  };
  const drawing: SurfaceDrawing = openDrawing({
    box,
    words,
    pressed,
    diagram,
    picked: (choice, option) => { set(choice, option); },
    framed: (ref, frame) => {
      sight.observe(frame);
      comments.framed(ref, frame);
      if (frame.p) followControls(frame.p, { set: (said) => { set(ref, said); }, redraw: () => { show(); }, done: () => { putCaret(ref, Infinity); } });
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
      allow();
    },
  });
  const scroller = scrollerOf(box);
  // The page scrolls inside the host's own scroller, and a margin counts only from there.
  const sight = new IntersectionObserver((seen) => {
    for (const { target, isIntersecting } of seen) {
      const ref = (target as HTMLElement).dataset["id"] ?? "";
      if (isIntersecting) near.add(ref);
      else near.delete(ref);
    }
    tellWanted();
  }, { root: scroller, rootMargin: "100% 0px" });
  const tellWanted = () => {
    const inIt = lineIn();
    const now = copy.blocks.flatMap(({ ref }): Wanted[] => {
      const slots = copy.block(ref)?.slots ?? [];
      // Words typed before its text was open go in, wherever the line is now.
      return slots.length > 0 && (early.has(ref) || (drawing.frames.has(ref) && (near.has(ref) || ref === inIt))) ? [{ ref, slots }] : [];
    });
    const say = JSON.stringify(now);
    if (say === told || closed()) return;
    told = say;
    wanted(now);
  };
  box.addEventListener("focusout", tellWanted, { signal: life.signal });
  /** A block's texts give its words once all of them are open. */
  const settle = (ref: Ref) => {
    if (copy.block(ref)?.slots.every((slot) => texts.has(keyOf(ref, slot))) === true) copy.open(ref, (slot) => texts.get(keyOf(ref, slot))?.now());
    else copy.close(ref);
  };
  const lineIn = () => document.activeElement?.closest<HTMLElement>(".b")?.dataset["id"];
  /** The blocks to draw. A surface with none has a draft, and so has one where the person `asks` for a line, while they are in it. */
  const blocksNow = (asks: boolean): readonly SurfaceBlock[] => {
    shown = ahead.over(copy.blocks, copy.revision);
    const stays = draft !== undefined && (lineIn() === draft || early.get(draft)?.now() !== "");
    if (!known || !mayType || !(shown.length === 0 || stays || asks)) {
      if (draft !== undefined) early.delete(draft);
      draft = undefined;
      return shown;
    }
    if (draft === undefined) {
      const ref = newRef();
      draft = ref;
      early.set(ref, earlyLine(ref));
    }
    return [...shown, { ...PLAIN, ref: draft, parent: null }];
  };
  const earlyLine = (ref: Ref) =>
    new EarlyLine((words) => {
      if (ref === draft) {
        draft = undefined;
        if (!did([{ do: "insert", block: { ...PLAIN, ref }, words: { "": "" }, parent: null, before: null }])) draft = ref;
        show();
      }
      typedEarly(ref, words);
    });
  /** Shows the edits of one act at once and sends them. False: they cannot be sent now. */
  const did = (edits: readonly (Edit | ValueEdit)[]): boolean => {
    const answer = act(edits, copy.revision);
    if (answer === undefined) return false;
    const done = ahead.add(edits);
    const made = edits.flatMap((edit) => (edit.do === "insert" && edit.block.text ? [edit.block.ref] : []));
    for (const ref of made) if (!early.has(ref)) early.set(ref, earlyLine(ref));
    void answer.then((revision) => {
      if (revision === undefined || closed()) return;
      if (revision !== null) done.saved(revision);
      else {
        done.refused();
        for (const ref of made) early.delete(ref);
      }
      show();
    });
    return true;
  };
  /** Gives a block the value the person set, one act; what cannot be done shows the block's value again. */
  const set = (ref: Ref, said: boolean | string) => {
    const block = shown.find((one) => one.ref === ref);
    if (block === undefined || closed()) return;
    const edits = valueEdits(block, said);
    if (typeof edits === "string") notRead(edits);
    else if (edits.length > 0) {
      byPerson([ref], () => {
        did(edits);
        show();
      });
      return;
    }
    show();
  };
  const putCaret = (ref: Ref, at: number) => {
    const line = drawing.frames.get(ref)?.p?.t;
    if (!line) return;
    line.focus({ preventScroll: true });
    getSelection()?.collapse(line.firstChild ?? line, Math.min(at, line.textContent.length));
    line.scrollIntoView({ block: "nearest" });
  };
  /** Does what the rules (writing.ts) say of a key. */
  const press = (what: Act, selection: Selection) => {
    const done = write({ blocks: shown, words }, selection, what, newRef);
    if (done === null || done.edits.some((edit) => edit.do !== "insert" && edit.do !== "remove")) return;
    const isDone = byPerson(refsOf(done.edits), () => {
      if (done.edits.length > 0 && !did(done.edits)) return false;
      show();
      return true;
    });
    if (!isDone) return;
    putCaret(done.caret.ref, done.caret.part === "words" ? done.caret.at : 0);
  };
  box.addEventListener("keydown", (event) => {
    const line = event.target instanceof HTMLElement && event.target.isContentEditable ? event.target.closest<HTMLElement>(".txt") : null;
    const ref = line?.closest<HTMLElement>(".b")?.dataset["id"];
    if (!line || ref === undefined || event.isComposing || event.key !== "Enter") return;
    event.preventDefault();
    if (ref === draft) return;
    const at = lineAt(line).caret();
    press({ do: "enter" }, { ref, at, to: at + (getSelection()?.toString().length ?? 0) });
  }, { signal: life.signal });
  /** A press on the empty part of the page: below the last line it is there to write on. */
  box.addEventListener("click", (event) => {
    if (event.target !== box || !mayType || !known) return;
    const last = box.lastElementChild;
    if (last instanceof HTMLElement && event.clientY < last.getBoundingClientRect().bottom) return;
    const end = shown.at(-1);
    if (end?.parent === null && end.type === "text" && end.value.as === "plain" && words(end.ref, "") === "") putCaret(end.ref, 0);
    else {
      show(true);
      if (draft !== undefined) putCaret(draft, 0);
    }
  }, { signal: life.signal });
  box.addEventListener("focusout", (event) => {
    const left = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(".b")?.dataset["id"] : undefined;
    if (left !== undefined && left === draft && shown.length > 0) queueMicrotask(() => { if (!closed()) show(); });
  }, { signal: life.signal });
  const show = (asks = false) => {
    const before = draft;
    const now = blocksNow(asks);
    const there = new Set(now.map(({ ref }) => ref));
    for (const key of typings.keys()) if (!there.has(key.slice(0, key.indexOf(" ")))) part(key);
    drawing.show(now, comments.beside(now));
    for (const ref of early.keys()) {
      drawing.frames.get(ref)?.classList.toggle("blank", ref === draft);
      join(ref, "");
    }
    for (const ref of near) if (!drawing.frames.has(ref)) near.delete(ref);
    for (const ref of fields.keys()) drawField(ref);
    for (const key of texts.keys()) {
      const at = key.indexOf(" ");
      settle(key.slice(0, at));
      join(key.slice(0, at), key.slice(at + 1));
    }
    allow();
    tellWanted();
    box.dataset["revision"] = String(copy.revision);
    // On a surface with nothing on it the cursor is there, unless the person is elsewhere.
    if (draft !== undefined && draft !== before && document.activeElement?.contains(box) !== false) putCaret(draft, 0);
  };
  comments.drawnBy(() => { show(); });
  const catchUp = async () => {
    if (asking) return;
    asking = true;
    try {
      while (!closed() && live !== undefined) {
        const since = copy.missing(live);
        box.dataset["revision"] = String(copy.revision);
        if (since === undefined) {
          if (!known) {
            known = true;
            show();
          }
          return;
        }
        const news = await ask(since);
        if (news === undefined || closed()) return;
        copy.take(news, since === 0 ? undefined : since);
        known = true;
        steady(box, scroller, show);
      }
    } finally {
      asking = false;
    }
  };

  return {
    lines,
    follow(now) {
      live = now;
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
      const line = slot === "" ? early.get(ref) : undefined;
      if (line) {
        early.delete(ref);
        movedIn(ref, () => { line.goesOnIn(text); });
      }
      texts.set(key, text);
      settle(ref);
      join(ref, slot);
      if (slot !== "" && slot !== "value") drawing.reworded(ref, slot);
      allow();
      return {
        changed: () => { redraw(ref, slot); },
        closed: () => {
          copy.close(ref); // While its last words can still be read.
          part(key);
          texts.delete(key);
          if (closed()) return;
          allow();
          void catchUp();
        },
      };
    },
    renewed() {
      ahead.clear();
      early.clear();
      draft = undefined;
      if (known) show();
    },
    close() {
      life.abort();
      sight.disconnect();
      for (const key of [...typings.keys()]) part(key);
      drawing.close();
    },
  };
}

/** What scrolls around the page; null: the window. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let one = element.parentElement; one !== null; one = one.parentElement)
    if (["auto", "scroll"].includes(getComputedStyle(one).overflowY)) return one;
  return null;
}
