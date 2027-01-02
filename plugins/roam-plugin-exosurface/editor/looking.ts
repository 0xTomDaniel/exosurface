// Asks for Exo's look on an open page: gives `FinishedChanges` the time, where the person is and what they changed, and hands
// on the refs it names. It knows neither the connection nor who draws what it says.
import type { Ref } from "./blocks.ts";
import { type Change, FinishedChanges, type Here, type Lines, type Said } from "./finished-changes.ts";

export interface LookingOptions {
  /** What the blocks stand in, each a `.b` with its ref in `data-id`. */
  readonly box: HTMLElement;
  /** The surface as the page shows it now. */
  readonly lines: Lines;
  /** The person finished these, in reading order. */
  readonly look: (finished: readonly Ref[]) => void;
  /** Whether the person changed something that Exo has yet to look at, each time that changes. */
  readonly listens: (listening: boolean) => void;
}
export interface Looking {
  /**
   * Whether Exo is paused here, which forgets what was to be looked at; whether a look is on its way; and whether the person may
   * edit no more: then nothing listens and no look is asked for, and what they finished waits until they may again.
   */
  follow(now: { readonly paused: boolean; readonly looking: boolean; readonly mayNot: boolean }): void;
  /** The person changed something. */
  changed(change: Omit<Change, "at">): void;
  /** The line went to Exo as a request: it needs no look. */
  asked(ref: Ref): void;
  /** What an act that Exo hears of anyway, such as a press, brings along: no look is asked for it later. */
  takeAlong(): readonly Ref[];
  /** That act did not reach Exo: these go with the next look. */
  notTold(finished: readonly Ref[]): void;
  close(): void;
}

export function openLooking({ box, lines, look, listens }: LookingOptions): Looking {
  const changes = new FinishedChanges();
  const life = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let exo = { paused: false, looking: false, mayNot: false };
  let composing = false;
  let listening = false;

  const arm = () => {
    clearTimeout(timer);
    if (life.signal.aborted) return;
    const at = Date.now();
    const now = !exo.mayNot && changes.waits(at, lines);
    const next = now ? Math.min(changes.due ?? Infinity, changes.rests) : changes.due;
    if (next !== null && !exo.mayNot) timer = setTimeout(ask, Math.max(0, next - at));
    if (listening === now) return;
    listening = now;
    listens(now);
  };
  const ask = () => {
    const finished = changes.finished(Date.now(), lines, hereIn(box, composing, exo.looking));
    arm();
    if (finished !== null && finished.length > 0) look(finished);
  };

  const on = <K extends "compositionstart" | "compositionend" | "focusout" | "keydown">(what: K, does: (event: HTMLElementEventMap[K]) => void) => {
    box.addEventListener(what, does, { signal: life.signal });
  };
  on("compositionstart", () => { composing = true; });
  on("compositionend", () => { composing = false; });
  on("focusout", ({ target }) => {
    const ref = refOf(target);
    // The window losing the focus is no leaving, and a line that is only moved has it back at once.
    setTimeout(() => {
      if (ref === undefined || life.signal.aborted || document.activeElement === target) return;
      changes.left(Date.now(), ref);
      arm();
    });
  });
  // Enter finishes a line that takes no second one; in a longer field the letter it writes comes after this, and counts.
  on("keydown", ({ key, shiftKey, isComposing, target }) => {
    const ref = refOf(target);
    if (key !== "Enter" || shiftKey || isComposing || ref === undefined) return;
    changes.left(Date.now(), ref);
    arm();
  });
  return {
    follow(now) {
      if (now.paused !== exo.paused) changes.pause(now.paused);
      exo = now;
      arm();
    },
    changed(change) {
      changes.changed({ ...change, at: Date.now() });
      arm();
    },
    asked(ref) {
      changes.asked(ref);
      arm();
    },
    takeAlong() {
      const finished = changes.takeAlong(lines, hereIn(box, composing, exo.looking));
      arm();
      return finished;
    },
    notTold(finished) {
      changes.notTold(Date.now(), finished, lines);
      arm();
    },
    close() {
      life.abort();
      clearTimeout(timer);
    },
  };
}

const refOf = (element: EventTarget | null): Ref | undefined =>
  element instanceof Element && element.matches(".txt, textarea") ? element.closest<HTMLElement>(".b, .thread")?.dataset["id"] : undefined;

function hereIn(box: HTMLElement, composing: boolean, looking: boolean): Here {
  const element = document.activeElement;
  const ref = box.contains(element) ? refOf(element) : undefined;
  const words = element instanceof HTMLTextAreaElement ? element.value : (element?.textContent ?? "");
  const busy = composing || document.querySelector(".exo-editor :is(.menu,.dragging)") !== null;
  // The list a slash opens names itself on its line while it is open.
  return { line: ref === undefined ? null : { ref, words }, slash: element?.hasAttribute("aria-controls") === true, busy, looking };
}

/** A block as `FinishedChanges` reads it. Of a table, a drawing or a button something is always there to say. */
export function saidOf({ type, value, slots, priority }: { readonly type: string; readonly priority?: string | null; readonly value: Readonly<Record<string, unknown>>; readonly slots: readonly string[] }, words: (slot: string) => string): Said {
  const { value: held } = value;
  const own = typeof held === "number" || typeof held === "string" ? String(held) : "";
  const said = [...slots.map(words), own].filter((one) => one.trim() !== "").join("\n");
  return { kind: JSON.stringify([type, value, priority ?? null]), words: said === "" && !["text", "group", "input"].includes(type) ? type : said };
}
