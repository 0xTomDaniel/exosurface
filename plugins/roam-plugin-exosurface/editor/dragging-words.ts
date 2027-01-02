// Words selected over several lines, by a drag of the mouse that begins in the words of one and leaves it. The selection is the
// browser's own, to the letter; its two ends tell which blocks it touches, for the one selection of blocks (keeping-several.ts).
//
// Each line is edited by itself, and a browser ends a selection at the edge of what is edited. So while words of several lines are
// selected, one class on the box has the lines not edited (keeping.css). It goes with the selection, and the lines are typed in again.
//
// Others change the lines meanwhile, and a line may be drawn anew: the ends are kept by line and letter and put back. When the line
// of an end is gone the selection ends.
import type { Ref } from "./blocks.ts";
import { letterAt } from "./marked-lines.ts";
import { editOf } from "./typed.ts";
import type { SelectedPart } from "./writing.ts";

export interface DragWordsOptions {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** Whether this is a block of the surface as it is shown now. */
  readonly isBlock: (ref: Ref) => boolean;
  /** The words touch the blocks from the one to the other. */
  readonly choose: (one: Ref, other: Ref) => void;
  /** They are in one line now, and touch no block; or they are selected no more. */
  readonly none: () => void;
  /** The person takes the selected words out; "type": to have the letter that comes now in their place, where the cursor is to be then. False: nothing goes. */
  readonly takeOut: (how: "delete" | "type") => boolean;
  /** Ends with the page. */
  readonly signal: AbortSignal;
}
export interface DragWords {
  /** A press of the mouse in a line's words. While the drag stays in that line it is the browser's alone. */
  begin(event: PointerEvent): void;
  /** Whether words of several lines are selected. */
  has(): boolean;
  /** What is selected of each text, in reading order, as they are drawn now; none: of several lines no words are. */
  parts(): readonly SelectedPart[];
  /** Selects no words, and has the lines typed in again; the blocks are left to the caller. */
  end(): void;
  /** The same, and a drag that goes on selects nothing more. */
  cancel(): void;
}

/** An end of the selection: before which letter of which line, and the words that the line had then. */
interface End {
  readonly line: HTMLElement;
  readonly ref: Ref;
  /** Of a row's cell. */
  readonly slot: string | undefined;
  readonly at: number;
  readonly words: string;
}
/** `isBack`: it was made from its last letter to its first. */
interface Selected {
  readonly first: End;
  readonly last: End;
  readonly isBack: boolean;
}

/** The place in what is drawn that is before that letter of the line. */
function nodeAt(line: HTMLElement, at: number): readonly [Node, number] {
  const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let left = at;
  let last: Node | undefined;
  while (texts.nextNode()) {
    const { length } = texts.currentNode.textContent ?? "";
    if (left <= length) return [texts.currentNode, left];
    left -= length;
    last = texts.currentNode;
  }
  return last ? [last, last.textContent?.length ?? 0] : [line, 0];
}

export function openDragWords({ box, isBlock, choose, none, takeOut, signal }: DragWordsOptions): DragWords {
  let selected: Selected | undefined;
  /** The lines are not edited: from when a drag leaves its line until the selection ends. */
  let isOver = false;
  // Each of these is held here and ends with the page below. Not by AbortSignal.any(): WebKit may forget such a signal while its listeners
  // still wait for it (WebKit/WebKit#79089), and they would then hear every later press.
  /** Of the press that is going on, until its button is up. */
  let press: AbortController | undefined;
  /** Of a drag that was broken off, until its button is up. */
  let broken: AbortController | undefined;

  const lineOf = (node: Node | null) => {
    const line = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(".txt");
    const ref = line?.closest<HTMLElement>(".b")?.dataset["id"];
    return line && ref !== undefined && box.contains(line) && line.checkVisibility() && isBlock(ref) ? { line, ref, slot: line.dataset["slot"] } : undefined;
  };
  const endIn = (line: HTMLElement, at: number): End | undefined => {
    const its = lineOf(line);
    return its && { ...its, at, words: line.textContent };
  };
  /** The nearest line from a place that is in none, on or back in the page, without a look at any other. */
  const nearest = (node: Node, offset: number, way: "on" | "back"): HTMLElement | undefined => {
    const lines = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT, (one) => (one instanceof HTMLElement && one.matches(".txt") && lineOf(one) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
    const all = document.createRange();
    all.selectNodeContents(box);
    const side = all.comparePoint(node, offset);
    let found: Node | null;
    if (side !== 0) {
      if ((side < 0) !== (way === "on")) return undefined;
      found = way === "on" ? lines.nextNode() : lines.lastChild();
    } else {
      const next = node.childNodes[offset];
      lines.currentNode = next ?? node;
      if (next && way === "on" && lineOf(next)?.line === next) found = next;
      else if (next) found = way === "on" ? lines.nextNode() : lines.previousNode();
      else if (way === "back") found = lines.lastChild() ?? lines.previousNode();
      else {
        // Behind all that is in it.
        let around: Node | null = node;
        while (around && around !== box && !around.nextSibling) around = around.parentNode;
        const after = around === box ? null : around?.nextSibling;
        if (!after) return undefined;
        lines.currentNode = after;
        found = lineOf(after)?.line === after ? after : lines.nextNode();
      }
    }
    return found instanceof HTMLElement ? found : undefined;
  };
  /** Before the first letter of a line, as after a triple press, none of its words is selected: the end of the line before it, not before `first`. */
  const lineBefore = (line: HTMLElement, first: HTMLElement): End | undefined => {
    const { parentNode: around } = line;
    const before = (around && nearest(around, [...around.childNodes].indexOf(line), "back")) ?? first;
    return endIn(before, before.textContent.length);
  };
  /** What the browser has selected, as far as it is words of lines. */
  const read = (): Selected | undefined => {
    const selection = getSelection();
    if (!selection?.rangeCount) return undefined;
    const { startContainer, startOffset, endContainer, endOffset } = selection.getRangeAt(0);
    const [from, to] = [lineOf(startContainer), lineOf(endContainer)];
    // The cursor alone is in a line or in none.
    if (selection.isCollapsed && !from) return undefined;
    const firstLine = from?.line ?? nearest(startContainer, startOffset, "on");
    const lastLine = to?.line ?? nearest(endContainer, endOffset, "back");
    if (!firstLine || !lastLine || firstLine.compareDocumentPosition(lastLine) & Node.DOCUMENT_POSITION_PRECEDING) return undefined;
    const at = to ? letterAt(to.line, endContainer, endOffset) : lastLine.textContent.length;
    const first = endIn(firstLine, from ? letterAt(from.line, startContainer, startOffset) : 0);
    const last = at === 0 && lastLine !== firstLine && lastLine.textContent !== "" ? lineBefore(lastLine, firstLine) : endIn(lastLine, at);
    return first && last && { first, last, isBack: selection.anchorNode !== startContainer || selection.anchorOffset !== startOffset };
  };
  const put = ({ first, last, isBack }: Selected) => {
    const [from, to] = [nodeAt(first.line, first.at), nodeAt(last.line, last.at)];
    if (isBack) getSelection()?.setBaseAndExtent(...to, ...from);
    else getSelection()?.setBaseAndExtent(...from, ...to);
  };
  const isOne = ({ first, last }: Selected) => first.line === last.line;
  const tell = () => {
    if (!selected || isOne(selected)) none();
    else choose(selected.first.ref, selected.last.ref);
  };
  const edited = () => {
    isOver = false;
    selected = undefined;
    changes.disconnect();
    box.classList.remove("over-lines");
  };
  const end = () => {
    if (!isOver) return;
    edited();
    getSelection()?.removeAllRanges();
  };
  /** The button may still be down: until it is up the browser would go on selecting. */
  const breakOff = () => {
    press?.abort();
    press = undefined;
    if (!isOver) return;
    end();
    none();
    const over = broken = new AbortController();
    const all = { capture: true, signal: over.signal };
    document.addEventListener("selectstart", (selects) => { selects.preventDefault(); }, all);
    document.addEventListener("selectionchange", () => { if (getSelection()?.isCollapsed === false) getSelection()?.removeAllRanges(); }, all);
    for (const name of ["pointerdown", "pointerup", "pointercancel"] as const) addEventListener(name, () => { over.abort(); }, all);
    addEventListener("pointermove", ({ buttons }) => { if (buttons === 0) over.abort(); }, all);
  };
  /** Back in one line: it is typed in again, with its words selected as they are. */
  const intoLine = (its: Selected) => {
    edited();
    none();
    its.first.line.focus({ preventScroll: true });
    put(its);
  };
  const look = () => {
    if (!isOver) return;
    selected = read();
    if (!press && !selected) {
      // The person selected something else, or went into a field, as Exo's: the blocks stay for what is asked about them.
      edited();
      if (document.activeElement?.closest(".asking") == null) none();
    } else if (!press && selected && isOne(selected)) intoLine(selected);
    else tell();
  };
  const isSelectedAt = (x: number, y: number) => {
    const selection = getSelection();
    return selection?.rangeCount === 1 && !selection.isCollapsed && [...selection.getRangeAt(0).getClientRects()].some(({ left, right, top, bottom }) => x >= left && x < right && y >= top && y < bottom);
  };
  /** The button is up, or nothing tells of it any more. */
  const letGo = () => {
    press?.abort();
    press = undefined;
    look();
    // As far as it is words of lines, and no further.
    if (selected) put(selected);
  };

  /** Where that end is after the lines changed; undefined: its line is gone. */
  const still = (was: End, side: "first" | "last"): End | undefined => {
    const cell = was.slot === undefined ? "" : `[data-slot="${CSS.escape(was.slot)}"]`;
    const line = was.line.isConnected ? was.line : [...box.querySelectorAll<HTMLElement>(`.b[data-id="${CSS.escape(was.ref)}"] .txt${cell}`)].find((one) => lineOf(one)?.ref === was.ref);
    if (!line) return undefined;
    const { from, to, words } = editOf(was.words, line.textContent);
    // What others write right at an end, or over it, stays out of the selection.
    const isBefore = side === "first" ? was.at < from || (was.at === from && to > from) : was.at <= from;
    const over = side === "first" ? from + words.length : from;
    return endIn(line, isBefore ? was.at : was.at >= to ? was.at + words.length - (to - from) : over);
  };
  /** The same selection after the lines changed; undefined: the line of an end is gone. */
  const now = (was: Selected): Selected | undefined => {
    const [first, last] = [still(was.first, "first"), still(was.last, "last")];
    if (!first || !last) return undefined;
    // Others took its words there, all that the line had or not. An empty line that it ended in from the start it keeps.
    const isLeft = last.at === 0 && (was.last.at > 0 || last.words !== "") && Boolean(first.line.compareDocumentPosition(last.line) & Node.DOCUMENT_POSITION_FOLLOWING);
    const end = isLeft ? lineBefore(last.line, first.line) : last;
    return end && { first, last: end, isBack: was.isBack };
  };
  // Before the browser tells that its selection lost its place in what was drawn anew.
  const changes = new MutationObserver(() => {
    if (!selected) return;
    selected = now(selected);
    if (!selected) {
      breakOff();
      return;
    }
    const { first, last } = selected;
    // They may have changed places, or be in one line now: that is typed in at once.
    const isTurned = Boolean(first.line.compareDocumentPosition(last.line) & Node.DOCUMENT_POSITION_PRECEDING);
    put(selected);
    if (isTurned || isOne(selected)) look();
    else tell();
  });
  const leave = (line: HTMLElement) => {
    isOver = true;
    selected = read();
    changes.observe(box, { childList: true, characterData: true, subtree: true });
    // The keys are no line's now; not every browser takes the cursor out by itself. While the line is still edited: WebKit lets go of
    // the selection with the focus when it is not.
    line.blur();
    box.classList.add("over-lines");
  };
  document.addEventListener("selectionchange", look, { signal });
  document.addEventListener("copy", (event) => {
    if (!isOver || !box.checkVisibility()) return;
    selected = read();
    if (!selected || isOne(selected)) return;
    event.clipboardData?.setData("text/plain", said(selected));
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  // Where the browser has the cursor and the focus meanwhile is its own affair: no key and no letter is for a line, and none gets the focus.
  const isAtLine = ({ target }: Event) => target instanceof Element && box.contains(target) && target.closest(".txt") !== null;
  document.addEventListener("focusin", (event) => {
    if (!isOver || !isAtLine(event)) return;
    event.stopImmediatePropagation();
    (event.target as HTMLElement).blur();
  }, { capture: true, signal });
  /** For the selected words, and for no field. The keys go to the page itself while no line is edited. */
  const isForWords = (event: Event) => isOver && box.checkVisibility() && (isAtLine(event) || (event.target instanceof Element && event.target.contains(box)));
  const hasWords = () => isOver && selected !== undefined && !isOne(selected);
  document.addEventListener("keydown", (event) => {
    const { key, ctrlKey, metaKey, altKey, shiftKey, isComposing } = event;
    // What the key right of the space bar types on many keyboards comes with Ctrl and Alt.
    const isPlain = (!ctrlKey && !metaKey && !altKey) || event.getModifierState("AltGraph");
    // An input method, or an accent that waits for its letter, tells no letter.
    const how = key === "Backspace" || (key === "Delete" && !shiftKey) ? "delete" : /^.$/u.test(key) || key === "Process" || key === "Dead" ? "type" : undefined;
    if (how && isPlain && !isComposing && !press && isForWords(event) && hasWords()) {
      // The browser puts the letter itself where the cursor is by then.
      if (takeOut(how) && how === "type") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!isOver || !isAtLine(event) || ctrlKey || metaKey) return;
    if (key.length > 1 && !["Enter", "Delete", "Backspace"].includes(key) && (shiftKey || !key.startsWith("Arrow"))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  for (const what of ["beforeinput", "paste"] as const) document.addEventListener(what, (event) => {
    if (!isOver || !isAtLine(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  // Where nothing is edited some browsers cut only when told by this that the page does it.
  document.addEventListener("beforecut", (event) => { if (isForWords(event) && hasWords()) event.preventDefault(); }, { capture: true, signal });
  document.addEventListener("cut", (event) => {
    if (!isForWords(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (press) return;
    selected = read();
    if (!selected || isOne(selected)) return;
    const words = said(selected);
    if (takeOut("delete")) event.clipboardData?.setData("text/plain", words);
  }, { capture: true, signal });
  /** The selected part of each line, in reading order. */
  const partsOf = ({ first, last }: Selected) => {
    const lines = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT, (one) => (one instanceof HTMLElement && one.matches(".txt") && lineOf(one) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
    const all: (SelectedPart & { readonly words: string })[] = [];
    lines.currentNode = first.line;
    for (let one: Node | null = first.line; one; one = one === last.line ? null : lines.nextNode()) {
      const [ref, words] = [lineOf(one)?.ref ?? "", one.textContent ?? ""];
      const [from, to] = [one === first.line ? first.at : 0, one === last.line ? last.at : words.length];
      all.push({ ref, slot: lineOf(one)?.slot ?? "", from, to, words: words.slice(from, to) });
    }
    return all;
  };
  /** The selected words with their marks, one line for each block; the cells of a row have a tab between them. */
  const said = (its: Selected): string => partsOf(its).map(({ ref, words }, n, all) => (n === 0 ? "" : all[n - 1]?.ref === ref ? "\t" : "\n") + words).join("");
  signal.addEventListener("abort", () => {
    press?.abort();
    broken?.abort();
    end();
  });

  return {
    begin({ target, pointerId, clientX, clientY }) {
      const line = target instanceof Node ? lineOf(target)?.line : undefined;
      press?.abort();
      press = undefined;
      if (!line) return;
      const life = new AbortController();
      press = life;
      const during = { capture: true, signal: life.signal };
      // A first press on words that are selected drags those, and one that the page takes for itself selects nothing.
      const isOnSelected = isSelectedAt(clientX, clientY);
      let isSelecting = false;
      document.addEventListener("mousedown", ({ detail, defaultPrevented }) => { isSelecting = !defaultPrevented && !(detail === 1 && isOnSelected); }, { signal: during.signal });
      addEventListener("pointermove", (moved) => {
        if (moved.pointerId !== pointerId) return;
        if (moved.buttons === 0) {
          letGo();
          return;
        }
        if (isOver || !isSelecting || !line.isConnected) return;
        const on = moved.target instanceof Element ? moved.target.closest(".txt") : null;
        const { top, bottom } = line.getBoundingClientRect();
        // Before the browser takes the selection there, by this same move.
        if ((on !== null && on !== line) || moved.clientY < top || moved.clientY >= bottom) leave(line);
      }, during);
      for (const name of ["pointerup", "pointercancel"] as const) addEventListener(name, (up) => { if (up.pointerId === pointerId) letGo(); }, during);
      // Hidden, the page may never hear of the button.
      document.addEventListener("visibilitychange", () => { if (document.hidden) letGo(); }, during);
      addEventListener("keydown", (key) => {
        if (key.key !== "Escape" || !isOver) return;
        key.preventDefault();
        key.stopPropagation();
        breakOff();
      }, during);
    },
    has: hasWords,
    parts() {
      // The lines may have changed just now, before the page is told.
      const its = selected && hasWords() ? now(selected) : undefined;
      return its ? partsOf(its) : [];
    },
    end,
    cancel: breakOff,
  };
}
