// The marks of Exo's latest round on the drawn surface: an edge and what was done at each block, a faint line where one was
// removed, and the round's summary. What is marked is exo-marks.ts; this draws it beside the blocks and in their frames, and
// says which change the person takes back. Whoever draws the surface hands it each new frame and asks it what stands beside
// the blocks, as it asks comment-places.ts.
import type { Ref } from "./blocks.ts";
import { type Mark, type Marks, marksOf, type RoundBlock, type Standing } from "./exo-marks.ts";
import { actSaid, asLeft, type Response } from "./responses.ts";
import type { Beside } from "./surface-drawing.tsx";
import type { SurfaceBlock } from "./surface-page.ts";

/** Exo's latest round that changed the surface: `rounds` names it, with those that worked for the same act of a person's. */
export interface Round {
  readonly rounds: readonly number[];
  readonly blocks: readonly RoundBlock[];
  /** The same by the acts it was for, when they were several: each has a row of its own under the summary. */
  readonly responses?: readonly Response[];
}
/** One act of a person's: takes back what that round did to these blocks, puts back a removed one, or removes an added one. */
export type TakeBack =
  | { readonly do: "undo"; readonly rounds: readonly number[]; readonly refs: readonly Ref[]; /** Only what was done for this act. */ readonly cause?: string }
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
  /** Its marks stand in the place of the round's for as long as a person has it shown. */
  #response: Response | null = null;
  #blocks: readonly Slotted[] = [];
  #stays: ReadonlySet<Ref | null> = new Set();
  #words: Words = () => "";
  #marks: Marks = NOTHING;
  /** The marks of the blocks as they stand now, for the buttons: a shown response also lights what someone changed since. */
  #standsNow: Marks = NOTHING;
  #mayEdit = false;
  #standing: ReadonlySet<Ref> = new Set();
  readonly #frames = new Map<Ref, Drawn>();
  /** The faint lines, by block, and the summary, by "", or its rows, by their acts. */
  readonly #rows = new Map<Ref, HTMLElement>();
  /** What each element drawn here shows: it is made anew only when that changed, so the focus stays in it. */
  readonly #shown = new WeakMap<HTMLElement, string>();
  /** The acts not decided yet: a second press would be a second act. */
  readonly #going = new Set<string>();
  /** Put back by this person: shown to them where it stands. */
  #back: Ref | null = null;
  #redraw: ((leadsTo?: readonly Ref[]) => void) | undefined;
  readonly #readers = new Set<() => void>();

  /** `takeBack` resolves once the act is decided; why it was refused is the caller's to say. */
  constructor(takeBack: (act: TakeBack) => Promise<unknown>) {
    this.#takeBack = takeBack;
  }

  /** What the document tells of the latest round; null: Exo has changed nothing yet. */
  tell(round: Round | null): void {
    if (JSON.stringify(round?.rounds) !== JSON.stringify(this.#round?.rounds)) this.#showOnly(null);
    this.#round = round;
    this.#redraw?.();
  }
  /** Marks what one response did, wherever that is, and brings the first of it into view: until `hide`, or Exo's next round. */
  show(response: Response): void {
    this.#showOnly(response);
    this.#redraw?.([]);
    const { lit, gone } = this.#marks;
    this.#redraw?.([...lit, ...gone.flatMap(({ at }) => ("after" in at ? [at.after] : "before" in at ? [at.before] : []))]);
    const its = [...[...lit].map((ref) => this.#frames.get(ref)?.frame), ...gone.map(({ ref }) => this.#rows.get(ref))].filter((one) => one !== undefined);
    its.reduce<HTMLElement | undefined>((first, one) => (first && first.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING ? first : one), undefined)?.scrollIntoView({ block: "center" });
  }
  hide(cause: string): void {
    if (this.#response?.cause !== cause) return;
    this.#showOnly(null);
    this.#redraw?.();
  }
  /** The document tells anew of the response that is shown. */
  renew(response: Response): void {
    if (this.#response === response || this.#response?.cause !== response.cause) return;
    this.#response = response;
    this.#redraw?.();
  }
  /** The act whose response is shown. */
  readonly showing = (): string | null => this.#response?.cause ?? null;
  #showOnly(response: Response | null): void {
    if (response === this.#response) return;
    this.#response = response;
    this.#tellReaders();
  }
  /** A response in words: what Exo did, for which act, and whether a person can take any of it back. */
  said(response: Response): { readonly did: string; readonly act: string; readonly canGoBack: boolean } {
    const { on, gone } = marksOf(response.blocks, asLeft(response, this.#standingIn(response.blocks)));
    const many = Math.max(1, on.size + gone.length);
    return { did: `changed ${String(many)} ${many === 1 ? "block" : "blocks"}`, act: actSaid(response, response.on === null ? "" : this.#words(response.on, "")), canGoBack: this.#refsOf(response).length > 0 };
  }
  /** Takes back a whole response, or nothing of it. */
  takeBack(response: Response): Promise<unknown> {
    return this.#act(this.#undoOf(response));
  }
  /** Whether this person may take anything back. */
  allow(mayEdit: boolean): void {
    if (mayEdit === this.#mayEdit) return;
    this.#mayEdit = mayEdit;
    this.#redraw?.();
  }
  /** `leadsTo`: the person asked to see these. */
  drawnBy(redraw: ((leadsTo?: readonly Ref[]) => void) | undefined): void {
    this.#redraw = redraw;
  }

  /** A block has a new frame. */
  framed(ref: Ref, frame: Frame): void {
    if (!frame.p) return;
    const remove = this.#button("", () => ({ do: "remove", ref }));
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
    [this.#marks, this.#standsNow] = this.#marksNow();
    const refs = new Set(blocks.map(({ ref }) => ref));
    if (refs.size !== this.#standing.size || [...refs].some((ref) => !this.#standing.has(ref))) {
      this.#standing = refs;
      this.#tellReaders();
    }
    for (const ref of this.#frames.keys()) if (!refs.has(ref)) this.#frames.delete(ref);
    for (const [ref, drawn] of this.#frames) this.#mark(ref, drawn);
    if (this.#back !== null && refs.has(this.#back)) {
      const back = this.#back;
      this.#back = null;
      queueMicrotask(() => { this.#frames.get(back)?.frame.scrollIntoView({ block: "nearest" }); });
    }
    const { summary, gone, on } = this.#marks;
    const responses = this.#responses();
    // One response that is all of the round says so itself.
    const isAll = responses.length === 1 && responses[0]?.blocks.length === this.#round?.blocks.length;
    const hasSummary = summary !== null && on.size + gone.length > 1 && !isAll;
    const rows = [
      ...(summary === null ? [] : [...(hasSummary ? [this.#summary(summary.words)] : []), ...responses.map((one) => this.#answered(one))].map((row) => ({ element: row, ...summary.at }))),
      ...gone.map(({ ref, words: said, why, at }) => ({ element: this.#gone(ref, said, why), ...at })),
    ];
    const drawn = new Set<Ref>([...(hasSummary ? [""] : []), ...responses.map(rowOf), ...gone.map(({ ref }) => ref)]);
    for (const ref of this.#rows.keys()) if (!drawn.has(ref)) this.#rows.delete(ref);
    return rows;
  }
  /** Someone typed in a block: it may be theirs now. */
  reworded(ref: Ref): void {
    if ((this.#response ?? this.#round)?.blocks.some((block) => block.ref === ref) !== true) return;
    const [now, stands] = this.#marksNow();
    if (now.on.size !== this.#marks.on.size || now.lit.size !== this.#marks.lit.size || stands.on.size !== this.#standsNow.on.size) queueMicrotask(() => { this.#redraw?.(); });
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

  #tellReaders(): void {
    queueMicrotask(() => { for (const reader of this.#readers) reader(); });
  }
  /** The responses with a row each: none beside the one that is shown. */
  #responses(): readonly Response[] {
    return this.#response === null ? (this.#round?.responses ?? []) : [];
  }
  /** What is marked, and what of it the buttons may still take back: the same but for a shown response. */
  #marksNow(): readonly [Marks, Marks] {
    if (this.#response !== null) {
      const { blocks } = this.#response;
      const standing = this.#standingIn(blocks);
      return [{ ...marksOf(blocks, asLeft(this.#response, standing)), summary: null }, marksOf(blocks, standing)];
    }
    const marks = this.#round === null ? NOTHING : marksOf(this.#round.blocks, this.#standingIn(this.#round.blocks), this.#responses().length > 0);
    return [marks, marks];
  }
  /** The blocks as they stand now, with the words of those that `did` names. */
  #standingIn(did: readonly RoundBlock[]): Standing[] {
    const its = new Set(did.map(({ ref }) => ref));
    // The words of a block that the round did not change are nothing to it.
    const slots = ({ ref, slots: all = [] }: Slotted) => (its.has(ref) ? all : []);
    return this.#blocks.map((block) => ({
      ref: block.ref, parent: block.parent, type: block.type, value: block.value,
      words: Object.fromEntries(slots(block).map((slot) => [slot, this.#words(block.ref, slot)])),
    }));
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
    if (this.#response !== null) return { do: "undo", rounds: this.#response.rounds, refs, cause: this.#response.cause };
    return this.#round === null ? null : { do: "undo", rounds: this.#round.rounds, refs };
  }
  /** All of a response but what was added and is kept since: also what someone changed, so that it goes whole or not at all. */
  #refsOf({ blocks }: Response): readonly Ref[] {
    return blocks.filter(({ ref, before }) => before !== null || !this.#stays.has(ref)).map(({ ref }) => ref);
  }
  #undoOf(response: Response): TakeBack {
    return { do: "undo", rounds: response.rounds, refs: this.#refsOf(response), cause: response.cause };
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
    const still = this.#standsNow.on.get(ref);
    const name = this.#words(ref, "") || "empty block";
    frame.classList.toggle("add", this.#marks.lit.has(ref));
    remove.hidden = !this.#mayEdit || still?.what !== "added" || this.#stays.has(ref);
    remove.setAttribute("aria-label", `Remove: ${name}`);
    did.hidden = mark === undefined || mark.what === "added";
    if (mark === undefined || mark.what === "added") {
      this.#shown.delete(did);
      did.replaceChildren();
      return;
    }
    const back = still?.what === "changed" ? "Change back" : "Move back";
    this.#fill(did, JSON.stringify([mark, still, name, this.#round?.rounds]), () => [
      element("b", didOf(mark)),
      ...(mark.why === undefined ? [] : [element("span", mark.why)]),
      ...(mark.was === null ? [] : [element("span", `Was: ${mark.was}`)]),
      ...(this.#mayEdit && still !== undefined ? [this.#button(back, () => this.#undo(still.covers), `${back}: ${name}`)] : []),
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
  #answered(response: Response): HTMLElement {
    const { did, act, canGoBack } = this.said(response);
    return this.#fill(this.#row(rowOf(response), "batch"), JSON.stringify([did, act, response.rounds, this.#refsOf(response)]), () => {
      const said = element("span");
      said.append(element("b", "Exo"), ` ${did} for ${act}`);
      return [said, ...(this.#mayEdit && canGoBack ? [this.#button("Take back", () => this.#undoOf(response), `Take back: ${act}`)] : [])];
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

/** Under which name a response has its row; no block has a ref like it. */
const rowOf = ({ cause }: Response): string => `for ${cause}`;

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
