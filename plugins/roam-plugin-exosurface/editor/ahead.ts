// What a person did to the lines and the document has not told back yet: shown at once over what the page holds of the surface,
// and taken back when the document refuses it. And the words of a line made here, until its shared text is open.
import type { Ref } from "./blocks.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { SharedText } from "./typed.ts";
import type { ValueEdit } from "./values.ts";
import type { Edit } from "./writing.ts";

interface Done {
  readonly edits: readonly (Edit | ValueEdit)[];
  /** The revision it is saved in. */
  saved?: number;
}

export class Ahead {
  readonly #acts = new Set<Done>();

  /** Shows `edits` until the page holds them, which `saved` says the revision of, or until they are `refused`. */
  add(edits: Done["edits"]): { saved(revision: number): void; refused(): void } {
    const act: Done = { edits };
    this.#acts.add(act);
    return {
      saved: (revision) => { act.saved = revision; },
      refused: () => { this.#acts.delete(act); },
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
      else for (const edit of act.edits) change(all, edit);
    }
    return all;
  }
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
  } else if (edit.do === "value") {
    const block = all[at(edit.ref)];
    if (block?.type !== "input") return;
    const value: Record<string, unknown> = { ...block.value, [edit.field]: edit.value };
    // A number's own spelling is not that of the new one.
    delete value["as"];
    // Cast: a field the block's kind has, with a value of that field's (values.ts).
    all[at(edit.ref)] = { ...block, value } as unknown as SurfaceBlock;
  }
}

/** The words of a line made here: its own until its shared text is open, then that text's. `typed` hears them while they are its own. */
export class EarlyLine implements SharedText {
  #words = "";
  #text: SharedText | undefined;
  readonly #typed: (words: string) => void;
  constructor(typed: (words: string) => void) {
    this.#typed = typed;
  }
  now(): string {
    return this.#text?.now() ?? this.#words;
  }
  edit(from: number, to: number, words: string): void {
    if (this.#text) {
      this.#text.edit(from, to, words);
      return;
    }
    this.#words = this.#words.slice(0, from) + words + this.#words.slice(to);
    this.#typed(this.#words);
  }
  /** Its text is open: what was typed so far goes in at its start, before what others may have typed there. */
  goesOnIn(text: SharedText): void {
    if (this.#words !== "") text.edit(0, 0, this.#words);
    this.#text = text;
  }
}
