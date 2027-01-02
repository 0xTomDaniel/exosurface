// What this person has folded on one open page, for themselves alone: it is in the page's memory and nowhere else, so nobody else
// and no server hears of it. What a fold hides is folding.ts; the arrow at a heading is fold-arrow.ts. Whoever draws the
// surface says before each draw which blocks come (`prepare`) and after it what stands beside them (`drawn`).
import { type FoldArrow, foldArrow } from "./fold-arrow.ts";
import type { Ref } from "./blocks.ts";
import { Folding, outlineOf, type OutlineEntry } from "./folding.ts";
import type { Beside } from "./surface-drawing.tsx";
import type { SurfaceBlock } from "./surface-page.ts";

type Frame = HTMLElement & { readonly p?: { readonly t: HTMLElement } };
export interface FoldsHost {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  readonly frames: ReadonlyMap<Ref, Frame>;
  readonly words: (ref: Ref) => string;
  /** The block the person is in, by its line or its comments. */
  readonly here: () => Ref | undefined;
  /** Draws the same blocks again. */
  readonly redraw: () => void;
}

/** How long a heading that was jumped to has its frame. */
const LED_MS = 1500;
/** How long a toggle has to draw what it holds: far more than it takes. */
const OPENS_MS = 1000;

export class Folds {
  readonly #host: FoldsHost;
  readonly #folded = new Set<Ref>();
  #folding = new Folding([]);
  /** The same with the empty line that is in no document, when one is there. */
  #withEmpty = this.#folding;
  /** The block each block stands in. */
  #around: ReadonlyMap<Ref, Ref | null> = new Map();
  #hidden: ReadonlySet<Ref> = new Set();
  /** What the person did there: the folds around it open with the next draw. */
  readonly #led = new Set<Ref>();
  /** The same for what is still to come. */
  readonly #awaited = new Set<Ref>();
  readonly #arrows = new Map<Ref, { readonly frame: Frame; readonly arrow: FoldArrow }>();
  #fresh: ReadonlyMap<Ref, number> = new Map();
  #openReplies: (block: Ref) => void = () => undefined;
  #outline: readonly OutlineEntry[] | undefined;
  #arranging = false;
  readonly #readers = new Set<() => void>();

  constructor(host: FoldsHost) {
    this.#host = host;
  }

  /** These blocks are drawn right after this, `drawn` with the empty line that is in no document: no heading holds that one. True: others are hidden now than were. */
  prepare(blocks: readonly SurfaceBlock[], drawn: readonly SurfaceBlock[]): boolean {
    this.#folding = new Folding(blocks);
    this.#withEmpty = drawn === blocks ? this.#folding : new Folding(drawn);
    this.#around = new Map(blocks.map(({ ref, parent }) => [ref, parent]));
    // A heading that went, is none any more or has nothing left under it hides nothing: what stands there later is seen.
    for (const ref of this.#folded) if (!this.#folding.holds(ref)) this.#folded.delete(ref);
    if (this.#folded.size > 0) {
      const stands = new Set(blocks.map(({ ref }) => ref));
      for (const ref of this.#led) this.#openAround(ref);
      for (const ref of this.#awaited) if (stands.has(ref)) this.#openAround(ref);
      // Whatever others do, nobody's own line goes from under their cursor.
      const here = this.#host.here();
      if (here !== undefined) this.#openAround(here);
      for (const ref of this.#awaited) if (stands.has(ref)) this.#awaited.delete(ref);
    }
    this.#led.clear();
    const was = this.#hidden;
    this.#hidden = this.#folding.hidden(this.#folded);
    return was.size !== this.#hidden.size || [...was].some((ref) => !this.#hidden.has(ref));
  }
  #openAround(ref: Ref): void {
    for (const heading of this.#folding.around(ref)) this.#folded.delete(heading);
  }
  /** The blocks were just drawn, with these beside them: what belongs to a hidden block is hidden with it. */
  drawn(beside: readonly Beside[]): void {
    for (const [ref, frame] of this.#host.frames) frame.hidden = this.#hidden.has(ref);
    for (const one of beside) one.element.hidden = ("before" in one && this.#hidden.has(one.before)) || ("after" in one && this.#hidden.has(one.after));
    this.#arrange();
    this.#tell();
  }
  /** A block has a new frame. One inside a card comes without a draw of the surface. */
  framed(ref: Ref, frame: Frame): void {
    frame.hidden = this.#hidden.has(ref);
    if (this.#arranging) return;
    this.#arranging = true;
    queueMicrotask(() => {
      this.#arranging = false;
      this.#arrange();
    });
  }
  /** Gives each heading that has something under it its arrow. One in an option of a choice gets none: a heading folds the section it moves, and nobody moves one there. */
  #arrange(): void {
    for (const [ref, { frame, arrow }] of this.#arrows)
      if (!this.#folding.holds(ref) || this.#host.frames.get(ref) !== frame) {
        arrow.element.remove();
        this.#arrows.delete(ref);
      }
    const fresh = new Map<Ref, number>();
    for (const [block, count] of this.#fresh) for (const heading of this.#folding.around(block)) fresh.set(heading, (fresh.get(heading) ?? 0) + count);
    for (const ref of this.#folding.headings) {
      const frame = this.#host.frames.get(ref);
      if (!frame?.p || !this.#folding.holds(ref)) continue;
      let one = this.#arrows.get(ref);
      if (one === undefined) {
        one = { frame, arrow: foldArrow(frame.p.t, { fold: () => { this.toggle(ref); }, replies: () => { this.#showReplies(ref); } }) };
        this.#arrows.set(ref, one);
      }
      const isFolded = this.#folded.has(ref);
      one.arrow.draw({ isFolded, lines: this.#folding.lines(ref), fresh: isFolded ? fresh.get(ref) ?? 0 : 0 });
    }
  }
  #showReplies(heading: Ref): void {
    const block = [...this.#folding.hidden(new Set([heading]))].find((ref) => (this.#fresh.get(ref) ?? 0) > 0);
    if (block === undefined) return;
    const byKey = this.#arrows.get(heading)?.arrow.element.contains(document.activeElement) === true;
    this.open([block]);
    this.#openReplies(block);
    // What was pressed is gone: a key goes on from the count at the line, which opens the same.
    if (byKey) this.#host.frames.get(block)?.querySelector<HTMLElement>(".marks .bub")?.focus({ preventScroll: true });
  }

  /** Folds a heading, or opens it. */
  toggle(ref: Ref): void {
    if (!this.#folded.delete(ref)) {
      const here = this.#host.here();
      // Where the person is goes out of sight, by their own hand: they are at the heading then.
      if (here !== undefined && this.#folding.around(here).includes(ref)) this.#arrows.get(ref)?.arrow.focus();
      this.#folded.add(ref);
    }
    this.#host.redraw();
  }
  hides(ref: Ref): boolean {
    return this.#hidden.has(ref);
  }
  /** The next draw opens the folds around these, where they stand now and where they stand then: the person did something there. */
  lead(refs: readonly Ref[]): void {
    for (const ref of refs) {
      this.#openAround(ref);
      this.#led.add(ref);
    }
  }
  /** The same once each of them stands on the surface. */
  await(refs: readonly Ref[]): void {
    if (this.#folded.size > 0) for (const ref of refs) this.#awaited.add(ref);
  }
  /** Opens the folds around these now. */
  open(refs: readonly Ref[]): void {
    for (const ref of refs) this.#awaited.delete(ref);
    if (!refs.some((ref) => this.#hidden.has(ref))) return;
    this.lead(refs);
    this.#host.redraw();
  }
  /** Opens a heading and the folds around it, brings it into view and to the person's hands, and shows for a moment which it is. */
  async goTo(heading: Ref): Promise<void> {
    if (this.#folded.delete(heading) || this.#hidden.has(heading)) {
      this.lead([heading]);
      this.#host.redraw();
    }
    await this.#openToggles(heading);
    const frame = this.#seenAt(heading);
    if (!frame) return;
    frame.tabIndex = -1;
    frame.focus({ preventScroll: true });
    // Else a press beside its words would take the focus from the line someone is in.
    frame.addEventListener("blur", () => { frame.removeAttribute("tabindex"); }, { once: true });
    frame.scrollIntoView({ block: "center" });
    frame.classList.add("led");
    setTimeout(() => { frame.classList.remove("led"); }, LED_MS);
  }

  /** Opens the closed toggles a block stands in, the outermost first, as the person's own press does: for them alone. What one holds is drawn only then. */
  async #openToggles(ref: Ref): Promise<void> {
    const around: Ref[] = [];
    for (let at = this.#around.get(ref); at != null; at = this.#around.get(at)) around.unshift(at);
    for (const one of around) {
      const closed = this.#host.box.querySelector<HTMLDetailsElement>(`[data-toggle="${CSS.escape(one)}"] > details:not([open])`);
      if (closed === null) continue;
      closed.open = true;
      for (const end = Date.now() + OPENS_MS; !closed.querySelector(".exo-disclosure-body > *") && Date.now() < end;) await new Promise(requestAnimationFrame);
    }
  }

  /** Where a heading is seen: its frame, or its words where it is drawn without, as in an option of a choice; else the frame of the nearest block it stands in. */
  #seenAt(ref: Ref): HTMLElement | undefined {
    const words = this.#host.box.querySelector<HTMLElement>(`[data-heading="${CSS.escape(ref)}"]`);
    if (words?.checkVisibility() === true) return words;
    for (let at: Ref | null | undefined = ref; at != null; at = this.#around.get(at)) {
      const frame = this.#host.frames.get(at);
      if (frame?.checkVisibility() === true) return frame;
    }
    return undefined;
  }

  /** How many replies are new to the person on each block, and what opens those of one. */
  tell(fresh: ReadonlyMap<Ref, number>, openReplies: (block: Ref) => void): void {
    this.#fresh = fresh;
    this.#openReplies = openReplies;
    this.#arrange();
    this.#tell();
  }
  /** The words of a block changed. */
  reworded(ref: Ref): void {
    // Each letter comes by here: with the outline closed it is only made anew when it is opened.
    if (this.#readers.size === 0) this.#outline = undefined;
    else if (this.#folding.isHeading(ref)) this.#tell();
  }
  /** The headings as they are now: the same array until something of them changes. */
  readonly outline = (): readonly OutlineEntry[] =>
    (this.#outline ??= outlineOf(this.#folding, { words: this.#host.words, folded: this.#folded, fresh: this.#fresh }));
  readonly subscribe = (reader: () => void): (() => void) => {
    this.#readers.add(reader);
    return () => { this.#readers.delete(reader); };
  };
  #tell(): void {
    this.#outline = undefined;
    if (this.#readers.size > 0) queueMicrotask(() => { for (const reader of this.#readers) reader(); });
  }
  /** The heading of the section the person is in: by their cursor, else by the first block in view below the bar. */
  current(): Ref | null {
    const top = this.#host.box.parentElement?.querySelector(".exo-bar")?.getBoundingClientRect().bottom ?? 0;
    const ref = this.#host.here() ?? [...this.#host.box.querySelectorAll<HTMLElement>(".b")].find((one) => one.getBoundingClientRect().bottom > top)?.dataset["id"];
    return ref === undefined ? null : this.sectionOf(ref);
  }
  /** The heading of the section a block is in, its own for a heading; null: before the first one. */
  sectionOf(ref: Ref): Ref | null {
    return this.#withEmpty.isHeading(ref) ? ref : this.#withEmpty.homeOf(ref);
  }
}
