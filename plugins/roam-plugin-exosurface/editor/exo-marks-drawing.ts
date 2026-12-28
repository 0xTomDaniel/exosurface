// The marks of Exo's latest round on the drawn surface: an edge and what was done at each block, a faint line where one was
// removed, and the round's summary. What is marked is exo-marks.ts; this draws it beside the blocks and in their frames, and
// says which change the person takes back. Whoever draws the surface hands it each new frame and asks it what stands beside
// the blocks, as it asks comment-places.ts.
import type { Ref } from "./blocks.ts";
import { type Mark, type Marks, marksOf, type RoundBlock } from "./exo-marks.ts";
import type { Beside } from "./surface-drawing.tsx";
import type { SurfaceBlock } from "./surface-page.ts";

/** Exo's latest round that changed the surface: `rounds` names it, with those that worked for the same act of a person's. */
export interface Round {
  readonly rounds: readonly number[];
  readonly blocks: readonly RoundBlock[];
}
/** One act of a person's: takes back what that round did to these blocks, puts back a removed one, or removes an added one. */
export type TakeBack =
  | { readonly do: "undo"; readonly rounds: readonly number[]; readonly refs: readonly Ref[] }
  | { readonly do: "putBack"; readonly ref: Ref }
  | { readonly do: "remove"; readonly ref: Ref };

type Frame = HTMLElement & { readonly p?: { readonly ln: HTMLElement; readonly t: HTMLElement } };
type Words = (ref: Ref, slot: string) => string;
type Slotted = SurfaceBlock & { readonly slots?: readonly string[]; readonly keep?: object | null };
interface Drawn {
  readonly frame: Frame;
  readonly remove: HTMLButtonElement;
  readonly did: HTMLElement;
}

const NOTHING: Marks = { on: new Map(), lit: new Set(), gone: [], summary: null };

function element(tag: string, text = "", name = ""): HTMLElement {
  const made = document.createElement(tag);
  if (name !== "") made.className = name;
  made.textContent = text;
  return made;
}

export class ExoMarks {
  readonly #takeBack: (act: TakeBack) => Promise<unknown>;
  #round: Round | null = null;
  #blocks: readonly Slotted[] = [];
  #stays: ReadonlySet<Ref | null> = new Set();
  #words: Words = () => "";
  #marks: Marks = NOTHING;
  #mayEdit = false;
  #standing: ReadonlySet<Ref> = new Set();
  readonly #frames = new Map<Ref, Drawn>();
  /** The faint lines, by block, and the summary, by "". */
  readonly #rows = new Map<Ref, HTMLElement>();
  /** What each element drawn here shows: it is made anew only when that changed, so the focus stays in it. */
  readonly #shown = new WeakMap<HTMLElement, string>();
  /** The acts not decided yet: a second press would be a second act. */
  readonly #going = new Set<string>();
  /** Put back by this person: shown to them where it stands. */
  #back: Ref | null = null;
  #redraw: (() => void) | undefined;
  readonly #readers = new Set<() => void>();

  /** `takeBack` resolves once the act is decided; why it was refused is the caller's to say. */
  constructor(takeBack: (act: TakeBack) => Promise<unknown>) {
    this.#takeBack = takeBack;
  }

  /** What the document tells of the latest round; null: Exo has changed nothing yet. */
  tell(round: Round | null): void {
    this.#round = round;
    this.#redraw?.();
  }
  /** Whether this person may take anything back. */
  allow(mayEdit: boolean): void {
    if (mayEdit === this.#mayEdit) return;
    this.#mayEdit = mayEdit;
    this.#redraw?.();
  }
  drawnBy(redraw: (() => void) | undefined): void {
    this.#redraw = redraw;
  }

  /** A block has a new frame. */
  framed(ref: Ref, frame: Frame): void {
    if (!frame.p) return;
    const remove = this.#button("×", () => ({ do: "remove", ref }));
    remove.className = "rm";
    const did = element("div", "", "exo-did");
    frame.p.ln.append(remove);
    frame.append(did);
    const drawn = { frame, remove, did };
    this.#frames.set(ref, drawn);
    this.#mark(ref, drawn);
  }

  /** What to draw beside `blocks`, which are drawn right after this. `words` are those of their texts now. */
  beside(blocks: readonly SurfaceBlock[], words: Words): readonly Beside[] {
    this.#blocks = blocks;
    this.#stays = staysOf(this.#blocks);
    this.#words = words;
    this.#marks = this.#marksNow();
    const refs = new Set(blocks.map(({ ref }) => ref));
    if (refs.size !== this.#standing.size || [...refs].some((ref) => !this.#standing.has(ref))) {
      this.#standing = refs;
      queueMicrotask(() => { for (const reader of this.#readers) reader(); });
    }
    for (const ref of this.#frames.keys()) if (!refs.has(ref)) this.#frames.delete(ref);
    for (const [ref, drawn] of this.#frames) this.#mark(ref, drawn);
    if (this.#back !== null && refs.has(this.#back)) {
      const back = this.#back;
      this.#back = null;
      queueMicrotask(() => { this.#frames.get(back)?.frame.scrollIntoView({ block: "nearest" }); });
    }
    const { summary, gone } = this.#marks;
    const rows = [
      ...(summary === null ? [] : [{ element: this.#summary(summary.words), ...summary.at }]),
      ...gone.map(({ ref, words: said, why, at }) => ({ element: this.#gone(ref, said, why), ...at })),
    ];
    const drawn = new Set<Ref>([...(summary === null ? [] : [""]), ...gone.map(({ ref }) => ref)]);
    for (const ref of this.#rows.keys()) if (!drawn.has(ref)) this.#rows.delete(ref);
    return rows;
  }
  /** Someone typed in a block: it may be theirs now. */
  reworded(ref: Ref): void {
    if (this.#round?.blocks.some((block) => block.ref === ref) !== true) return;
    const now = this.#marksNow();
    if (now.on.size !== this.#marks.on.size || now.lit.size !== this.#marks.lit.size) queueMicrotask(() => { this.#redraw?.(); });
  }

  /** Puts a removed block back, and shows it once it stands. */
  putBack(ref: Ref): Promise<unknown> {
    this.#back = ref;
    return this.#act({ do: "putBack", ref });
  }
  /** The blocks on the surface as last drawn: the same set until one comes or goes. */
  readonly standing = (): ReadonlySet<Ref> => this.#standing;
  readonly subscribe = (reader: () => void): (() => void) => {
    this.#readers.add(reader);
    return () => { this.#readers.delete(reader); };
  };

  #marksNow(): Marks {
    if (this.#round === null) return NOTHING;
    const its = new Set(this.#round.blocks.map(({ ref }) => ref));
    // The words of a block that the round did not change are nothing to it.
    const slots = ({ ref, slots: all = [] }: Slotted) => (its.has(ref) ? all : []);
    return marksOf(this.#round.blocks, this.#blocks.map((block) => ({
      ref: block.ref, parent: block.parent, type: block.type, value: block.value,
      words: Object.fromEntries(slots(block).map((slot) => [slot, this.#words(block.ref, slot)])),
    })));
  }

  async #act(act: TakeBack): Promise<unknown> {
    const key = JSON.stringify(act);
    if (this.#going.has(key)) return undefined;
    this.#going.add(key);
    try {
      return await this.#takeBack(act);
    } finally {
      this.#going.delete(key);
    }
  }
  #button(text: string, act: () => TakeBack | null, label = ""): HTMLButtonElement {
    const made = element("button", text) as HTMLButtonElement;
    made.type = "button";
    if (label !== "") made.setAttribute("aria-label", label);
    made.addEventListener("click", () => {
      const asked = act();
      if (asked === null) return;
      made.disabled = true;
      void (asked.do === "putBack" ? this.putBack(asked.ref) : this.#act(asked)).finally(() => { made.disabled = false; });
    });
    return made;
  }
  #undo(refs: readonly Ref[]): TakeBack | null {
    return this.#round === null ? null : { do: "undo", rounds: this.#round.rounds, refs };
  }

  /** Shows `parts` in `into`, unless it shows them already, as `says` names them. */
  #fill(into: HTMLElement, says: string, parts: () => readonly HTMLElement[]): HTMLElement {
    const now = `${says} ${String(this.#mayEdit)}`;
    if (this.#shown.get(into) !== now) {
      this.#shown.set(into, now);
      into.replaceChildren(...parts());
    }
    return into;
  }
  #mark(ref: Ref, { frame, remove, did }: Drawn): void {
    const mark = this.#marks.on.get(ref);
    const name = this.#words(ref, "") || "empty block";
    frame.classList.toggle("add", this.#marks.lit.has(ref));
    remove.hidden = !this.#mayEdit || mark?.what !== "added" || this.#stays.has(ref);
    remove.setAttribute("aria-label", `Remove: ${name}`);
    did.hidden = mark === undefined || mark.what === "added";
    if (mark === undefined || mark.what === "added") {
      this.#shown.delete(did);
      did.replaceChildren();
      return;
    }
    const back = mark.what === "changed" ? "Change back" : "Move back";
    this.#fill(did, JSON.stringify([mark, name, this.#round?.rounds]), () => [
      element("b", didOf(mark)),
      ...(mark.why === undefined ? [] : [element("span", mark.why)]),
      ...(mark.was === null ? [] : [element("span", `Was: ${mark.was}`)]),
      ...(this.#mayEdit ? [this.#button(back, () => this.#undo(mark.covers), `${back}: ${name}`)] : []),
    ]);
  }
  #row(ref: Ref, name: string): HTMLElement {
    const row = this.#rows.get(ref) ?? element("div", "", name);
    this.#rows.set(ref, row);
    return row;
  }
  #gone(ref: Ref, words: string, why?: string): HTMLElement {
    return this.#fill(this.#row(ref, "went"), JSON.stringify([words, why]), () => {
      const said = element("span");
      said.append(element("b", "Exo removed"), " ", element("s", words), ...(why === undefined ? [] : [` · ${why}`]));
      return [said, ...(this.#mayEdit ? [this.#button("Put back", () => ({ do: "putBack", ref }), `Put back: ${words}`)] : [])];
    });
  }
  #summary(words: string): HTMLElement {
    const { on, gone } = this.#marks;
    const refs = [...[...on.values()].flatMap(({ covers }) => covers).filter((ref) => !(this.#stays.has(ref) && on.get(ref)?.what === "added")), ...gone.map(({ ref }) => ref)];
    const did = new Set([...[...on.values()].map(({ what }) => what), ...(gone.length > 0 ? ["removed"] : [])]);
    const all = did.size > 1 ? "Take all back" : did.has("added") ? "Remove all" : did.has("changed") ? "Change all back" : did.has("moved") ? "Move all back" : "Put all back";
    return this.#fill(this.#row("", "batch"), JSON.stringify([words, refs, this.#round?.rounds]), () => {
      const said = element("span");
      said.append(element("b", "Exo"), ` ${words}`);
      return [said, ...(this.#mayEdit && refs.length > 0 ? [this.#button(all, () => this.#undo(refs))] : [])];
    });
  }
}

/** What cannot be removed: each kept block and what holds one. */
function staysOf(blocks: readonly Slotted[]): ReadonlySet<Ref | null> {
  const stays = new Set<Ref | null>();
  // Against reading order: what holds a block comes before it.
  for (const { ref, parent, keep } of blocks.toReversed()) if (keep || stays.has(ref)) stays.add(ref).add(parent);
  return stays;
}

function didOf({ what, moved, covers }: Mark): string {
  if (what === "changed") return moved ? "Exo changed and moved this" : "Exo changed this";
  return covers.length > 1 ? "Exo moved this section" : "Exo moved this";
}
