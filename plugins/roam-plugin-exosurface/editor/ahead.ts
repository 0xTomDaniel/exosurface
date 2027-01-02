// What a person did to the lines and the document has not told back yet: shown at once over what the page holds of the surface,
// and taken back when the document refuses it. And the words of a line that such an act makes or changes, until its shared text
// has them.
import type { MenuBlock } from "./block-menu.ts";
import type { BlockBody, Ref } from "./blocks.ts";
import { keptAs } from "./keeping.ts";
import { columnsClosed, isColumns, moved } from "./moving-ahead.ts";
import type { Shown } from "./surface-copy.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import { placed, type SharedText } from "./typed.ts";
import type { ValueEdit } from "./values.ts";
import type { Edit } from "./writing.ts";

interface Done {
  edits: readonly (Edit | ValueEdit)[];
  /** The revision it is saved in. */
  saved?: number;
  /** The block that each line it makes was made right behind. */
  readonly behind: Map<Ref, Ref | undefined>;
  /** An act before it was refused, so what it names may stand elsewhere again. */
  strays?: boolean;
}
type Insert = Extract<Edit, { do: "insert" }>;

export class Ahead {
  readonly #acts = new Set<Done>();

  /** Shows `edits` until the page holds them, which `saved` says the revision of, or until they are `refused`. `now`: with the places they have since an act before them was refused. */
  add(edits: Done["edits"]): { saved(revision: number): void; refused(): void; now(): Done["edits"] } {
    const act: Done = { edits, behind: new Map() };
    this.#acts.add(act);
    return {
      saved: (revision) => { act.saved = revision; },
      refused: () => {
        this.#acts.delete(act);
        // Acts are decided in their order: those still here came after it, or are saved.
        for (const later of this.#acts) later.strays = later.saved === undefined;
      },
      now: () => act.edits,
    };
  }
  clear(): void {
    this.#acts.clear();
  }
  /** The blocks as they are with all of it; `blocks` are those held of `revision`. */
  over(blocks: readonly SurfaceBlock[], revision: number): SurfaceBlock[] {
    const all = [...blocks];
    for (const act of this.#acts) {
      if (act.saved !== undefined && act.saved <= revision) this.#acts.delete(act);
      else {
        // What waits here is a person's: of Exo's acts the document closes no titled column.
        const held = new Set(all.map(({ parent }) => parent));
        act.edits = act.edits.map((edit) => {
          const isLine = edit.do === "insert" && (edit.block.type === "text" || edit.block.type === "input");
          const now = isLine && act.strays ? placedAgain(all, edit, act.behind.get(edit.block.ref)) : edit;
          change(all, now);
          if (isLine && !act.behind.has(edit.block.ref)) act.behind.set(edit.block.ref, beforeIt(all, edit.block.ref));
          return now;
        });
        act.strays = false;
        columnsClosed(all, held);
      }
    }
    return all;
  }
}

/** The block right before this one in what both stand in. */
function beforeIt(all: readonly SurfaceBlock[], ref: Ref): Ref | undefined {
  const at = all.findIndex((block) => block.ref === ref), line = all[at];
  return line && all.slice(0, at).findLast(({ parent }) => parent === line.parent)?.ref;
}
/** A new line where the person made it: right behind the block it was made `behind`, else before the one it names, wherever that stands now. Neither is there: as it is. */
function placedAgain(all: readonly SurfaceBlock[], edit: Insert, behind: Ref | undefined): Insert {
  const find = (ref: Ref | null | undefined) => all.find((one) => one.ref === ref);
  const last = find(behind);
  let beside = last ?? find(edit.before);
  if (beside === undefined) return edit;
  // Between columns no line can stand: then beside them all.
  for (let around = find(beside.parent); around && isColumns(around); around = find(around.parent)) beside = around;
  const { ref, parent } = beside, siblings = all.filter((one) => one.parent === parent);
  return { ...edit, parent, before: last ? (siblings[siblings.indexOf(beside) + 1]?.ref ?? null) : ref };
}

function change(all: SurfaceBlock[], edit: Edit | ValueEdit): void {
  const at = (ref: Ref | null) => all.findIndex((block) => block.ref === ref);
  /** Behind the block and all it holds. */
  const behind = (from: number) => {
    const inside = new Set([all[from]?.ref]);
    let end = from + 1;
    for (let next = all[end]; next?.parent != null && inside.has(next.parent); next = all[++end]) inside.add(next.ref);
    return end;
  };
  if (edit.do === "insert") {
    const { block, parent, before } = edit;
    // The page may hold it already, before it hears that the act was taken; and its place may be gone.
    if (at(block.ref) >= 0) return;
    const [next, holder] = [at(before), at(parent)];
    all.splice(next >= 0 ? next : holder >= 0 ? behind(holder) : all.length, 0, { ...block, parent: holder >= 0 ? parent : null });
  } else if (edit.do === "remove") {
    const from = at(edit.ref);
    if (from >= 0) all.splice(from, behind(from) - from);
  } else if (edit.do === "split") {
    const from = at(edit.ref);
    const line = all[from];
    if (line && at(edit.made) < 0) all.splice(behind(from), 0, { ...secondPart(line), ref: edit.made, parent: line.parent });
  } else if (edit.do === "join") {
    for (const ref of edit.between ?? []) change(all, { do: "remove", ref });
    const line = all[at(edit.ref)];
    if (line === undefined || at(edit.into) < 0) return;
    all.forEach((block, n) => { if (block.parent === line.ref) all[n] = { ...block, parent: line.parent }; });
    all.splice(all.indexOf(line), 1);
  } else if (edit.do === "turn") {
    const from = at(edit.ref);
    const line = all[from];
    if (!line) return;
    // Its Keep and its priority stay, and nothing of its old kind: a divider has no slots.
    const { ref, parent, keep, priority }: MenuBlock = line;
    const turned: MenuBlock = { ...edit.block, ref, parent, ...(keep !== undefined && { keep }), ...(priority !== undefined && { priority }) };
    all[from] = turned;
  } else if (edit.do === "move") moved(all, edit);
  else if (edit.do === "keep") all.splice(0, all.length, ...keptAs(all, edit));
  else if (edit.do === "priority") {
    const line = all[at(edit.ref)];
    const tagged: (SurfaceBlock & Pick<Shown, "priority">) | undefined = line && { ...line, priority: edit.priority };
    if (tagged) all[at(edit.ref)] = tagged;
  } else if (edit.do === "value") {
    const block = all[at(edit.ref)];
    if (block?.type === "item") {
      const fields: Record<string, unknown> = { ...block.value.fields, [edit.field.slice("cell:".length)]: edit.value };
      // Cast: a cell its field takes (values.ts); without a value it is empty.
      all[at(edit.ref)] = { ...block, value: { ...block.value, fields: Object.fromEntries(Object.entries(fields).filter(([, cell]) => cell !== undefined)) } } as SurfaceBlock;
    }
    if (block?.type !== "input") return;
    const value: Record<string, unknown> = { ...block.value, [edit.field]: edit.value };
    // A number's own spelling is not that of the new one.
    delete value["as"];
    // Cast: a field the block's kind has, with a value of that field's (values.ts).
    all[at(edit.ref)] = { ...block, value } as unknown as SurfaceBlock;
  }
}
/** What the second part of a line is when it is split, as the document makes it (`secondPart` of its live-blocks.ts). */
export function secondPart(line: SurfaceBlock): BlockBody {
  if (line.type === "input" && line.value.holds === "check") return { type: "input", text: true, value: { holds: "check", value: false } };
  const as = line.type === "text" && line.value.as !== "heading" && line.value.as !== "callout" ? line.value.as : "plain";
  return { type: "text", text: true, value: { as } } as BlockBody;
}

/** One thing typed: `words` in place of `cut`, which begins at letter `from`, right behind `near`. */
export interface Step {
  readonly from: number;
  readonly cut: string;
  readonly words: string;
  readonly near: string;
  /** The act took them out of a line and puts them in here: is it refused, that line has them. */
  readonly again?: true;
}
/**
 * A line that an act makes or changes: the words the act leaves in it, and what is typed in it before its shared text has them,
 * which goes in there then. `typed` hears of it meanwhile.
 */
export class EarlyLine implements SharedText {
  readonly #base: string;
  readonly #typed: (steps: readonly Step[]) => void;
  #words: string;
  #steps: readonly Step[] = [];
  #untyped: readonly Step[] = [];
  #text: SharedText | undefined;
  constructor(base: string, typed: (steps: readonly Step[]) => void) {
    this.#base = this.#words = base;
    this.#typed = typed;
  }
  /** Something is typed in it that no text has yet. */
  get typed(): boolean {
    return this.#steps.length > 0;
  }
  /** The words the act left in it, without what was typed since. */
  get base(): string {
    return this.#base;
  }
  /** Takes back all that was typed in it since; the device keeps that for the act it is done for. What it answers brings it in again. */
  untype(): () => void {
    const [words, steps] = [this.#words, this.#steps];
    this.#untyped = steps;
    this.#words = this.#base;
    this.#steps = [];
    return () => { [this.#words, this.#steps] = [words, steps]; };
  }
  /** What was typed in it since its act and a later act took out, once: not what its own act put in again, which the line before it has. */
  takenOut(): readonly Step[] {
    const steps = this.#untyped;
    this.#untyped = [];
    return steps.filter(({ words, again }) => words !== "" && !again);
  }
  /** It is the line again: tells anew what is typed in it. */
  tell(): void {
    this.#untyped = [];
    this.#typed(this.#steps);
  }
  now(): string {
    return this.#text?.now() ?? this.#words;
  }
  edit(from: number, to: number, words: string, again?: true): void {
    if (this.#text) {
      this.#text.edit(from, to, words);
      return;
    }
    this.#take(from, to, words, again);
    this.#typed(this.#steps);
  }
  /** Its text is open and has what the act left: what was typed since goes in beside what others typed there. */
  goesOnIn(text: SharedText): void {
    let shown = this.#base;
    for (const { from, cut, words } of this.#steps) {
      const at = placed({ from, to: from + cut.length, words }, shown, text.now());
      text.edit(at.from, at.to, at.words);
      shown = shown.slice(0, from) + words + shown.slice(from + cut.length);
    }
    this.#text = text;
  }
  /** This line with the words of `other` behind it, what was typed in both too. `without`: words left out at the end of this and at the start of the other, in which nothing was typed. */
  with(other: EarlyLine, typed: (steps: readonly Step[]) => void, without = { into: "", ref: "" }): EarlyLine {
    const [end, begin] = [without.into.length, without.ref.length];
    const both = new EarlyLine(this.#left.slice(0, this.#left.length - end) + other.#left.slice(begin), typed);
    for (const { from, cut, words } of this.#text ? [] : this.#steps) both.#take(from, from + cut.length, words);
    const start = this.now().length - end - begin;
    for (const { from, cut, words } of other.#text ? [] : other.#steps) both.#take(start + from, start + from + cut.length, words);
    if (both.#steps.length > 0) typed(both.#steps);
    return both;
  }
  /** What the document has or gets of it without the steps. */
  get #left(): string {
    return this.#text?.now() ?? this.#base;
  }
  #take(from: number, to: number, words: string, again?: true): void {
    const [cut, near] = [this.#words.slice(from, to), this.#words.slice(Math.max(0, from - 24), from)];
    this.#words = this.#words.slice(0, from) + words + this.#words.slice(to);
    const last = this.#steps.at(-1);
    // Inside what was typed last: still one step.
    if (last && !last.again && !again && from >= last.from && to <= last.from + last.words.length) {
      const now = { ...last, words: last.words.slice(0, from - last.from) + words + last.words.slice(to - last.from) };
      this.#steps = [...this.#steps.slice(0, -1), ...(now.words === "" && now.cut === "" ? [] : [now])];
    } else this.#steps = [...this.#steps, { from, cut, words, near, ...(again && { again }) }];
  }
}
