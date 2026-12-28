// Where a drawn surface has its comments: a place in each block's line for its marks, and the place of the open comments under
// the block's whole row. Whoever draws the surface hands it each new frame and asks it what stands beside the blocks; what is
// drawn in the places is the comments' own.
import type { MenuPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { isColumns } from "./moving-ahead.ts";
import type { Beside } from "./surface-drawing.tsx";

/** A block that can be commented on. */
export interface Commented {
  readonly ref: Ref;
  /** Holds the words of its line. */
  readonly line: HTMLElement;
  /** At the end of its line. */
  readonly marks: HTMLElement;
}
interface Drawn {
  readonly ref: Ref;
  readonly parent: Ref | null;
}

/** Columns have no line to comment on. */
export const commentItems: MenuPart = (block, { comment }) => (isColumns(block) ? [] : [{ name: "Comment", run: () => { comment(block.ref); } }]);

export class CommentPlaces {
  /** Holds the open comments. It is on the page while a block's are open. */
  readonly host = document.createElement("div");
  readonly #frames = new Map<Ref, { readonly frame: HTMLElement; readonly marks: HTMLElement; readonly line: HTMLElement }>();
  #parents: ReadonlyMap<Ref, Ref | null> = new Map();
  #open: Ref | null = null;
  #blocks: readonly Commented[] = [];
  #redraw: (() => void) | undefined;
  #begin: ((ref: Ref) => void) | undefined;
  #telling = false;
  readonly #readers = new Set<() => void>();

  /** A block has a new frame. */
  framed(ref: Ref, frame: HTMLElement & { readonly p?: { readonly ln: HTMLElement; readonly t: HTMLElement } }): void {
    if (!frame.p) return;
    const marks = document.createElement("span");
    marks.className = "marks";
    frame.p.ln.append(marks);
    frame.classList.toggle("about", ref === this.#open);
    this.#frames.set(ref, { frame, marks, line: frame.p.t });
    // The lines inside a card or a toggle come when they are drawn there, without a draw of the surface.
    this.#tell();
  }

  /** A line shows other words now: its marks are named by them. */
  reworded(): void {
    this.#tell();
  }

  /** Tells the readers of the blocks, once they are drawn. */
  #tell(): void {
    if (this.#telling) return;
    this.#telling = true;
    queueMicrotask(() => {
      this.#telling = false;
      for (const ref of this.#frames.keys()) if (!this.#parents.has(ref)) this.#frames.delete(ref);
      this.#blocks = [...this.#frames].map(([ref, { marks, line }]) => ({ ref, marks, line }));
      for (const reader of this.#readers) reader();
    });
  }

  /** What to draw beside `blocks`, which are drawn right after this. */
  beside(blocks: readonly Drawn[]): readonly Beside[] {
    this.#parents = new Map(blocks.map(({ ref, parent }) => [ref, parent]));
    this.#tell();
    if (this.#open === null || !this.#parents.has(this.#open)) return [];
    let row = this.#open;
    for (let up = this.#parents.get(row); up != null && this.#parents.has(up); up = this.#parents.get(up)) row = up;
    return [{ element: this.host, under: this.#open, after: row }];
  }

  /** Whoever draws says how it draws the same blocks again, with what is beside them now. */
  drawnBy(redraw: (() => void) | undefined): void {
    this.#redraw = redraw;
  }

  /** Whoever has the comments says how a new one on a block is begun. */
  begunBy(begin: ((ref: Ref) => void) | undefined): void {
    this.#begin = begin;
  }
  /** Begins a new comment on a block, the cursor in its box. */
  comment(ref: Ref): void {
    this.#begin?.(ref);
  }

  /** The block whose comments are open; null: none are. */
  get about(): Ref | null {
    return this.#open;
  }
  /** Puts the open comments under the row of `ref` and outlines it; null: takes them away. */
  open(ref: Ref | null): void {
    if (ref === this.#open) return;
    this.#open = ref;
    for (const [one, { frame }] of this.#frames) frame.classList.toggle("about", one === ref);
    this.#redraw?.();
  }

  /** The blocks as last drawn: the same array until they are drawn again. */
  readonly blocks = (): readonly Commented[] => this.#blocks;
  readonly subscribe = (reader: () => void): (() => void) => {
    this.#readers.add(reader);
    return () => { this.#readers.delete(reader); };
  };
}
