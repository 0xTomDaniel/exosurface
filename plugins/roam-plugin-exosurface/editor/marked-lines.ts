// How a line shows the marks in its words (word-marks.ts). Without the cursor it has their look, and the marks stand in it unseen;
// with the cursor it is one text of plain letters, as typing needs it. Its letters are the same either way.
//
// A press must reach the letter that the person saw. So a line that is pressed keeps its look until the press is over: the browser
// puts the cursor there, or selects, and only then the line turns, the cursor at its letter.
import { type Piece, readMarks } from "./word-marks.ts";

export const TAGS = { bold: "strong", italics: "em", code: "code", link: "a" } as const;
/** A page opens in a tab of its own. The phone and the mail program are no page: such a tab would stay behind, empty. */
export const linkTo = (address: string) =>
  /^http/i.test(address) ? { href: address, title: address, target: "_blank", rel: "noopener noreferrer" } : { href: /^tel:/i.test(address) ? address.replace(/%20|[ .()-]/g, "") : address, title: address };
/** The line a button or a finger is down on: what it shows stays as it is. */
let pressed: HTMLElement | undefined;

/** Shows the look of the marks, unless the cursor is there, or the line is pressed, or has no marks. */
export function showLook(line: HTMLElement): void {
  const text = line.firstChild;
  if (line === document.activeElement || line === pressed || !(text instanceof Text) || text.nextSibling) return;
  const pieces = readMarks(text.data);
  if (pieces.some((one) => typeof one !== "string")) line.replaceChildren(...pieces.map(drawn));
}
function drawn(piece: Piece): Node {
  if (typeof piece === "string") return new Text(piece);
  const [made, open, close] = [document.createElement(TAGS[piece.as]), mark(piece.open), mark(piece.close)];
  made.className = "look";
  if (made instanceof HTMLAnchorElement && piece.address !== undefined) {
    Object.assign(made, linkTo(piece.address));
    // Else the browser takes a press on it for one in the line.
    made.contentEditable = "false";
  }
  made.append(open, ...piece.inside.map(drawn), close);
  return made;
}
const hasLink = (piece: Piece): boolean => typeof piece !== "string" && (piece.as === "link" || piece.inside.some(hasLink));
function mark(letters: string): HTMLElement {
  const made = document.createElement("span");
  made.className = "mk";
  made.textContent = letters;
  return made;
}

/** Before which letter of the line that place in it is. */
export function letterAt(line: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.setStart(line, 0);
  before.setEnd(node, offset);
  return before.toString().length;
}
/** Shows plain letters; what is selected stays so. Whether it showed anything else. */
export function showLetters(line: HTMLElement): boolean {
  if (line.childElementCount === 0) return false;
  const selection = getSelection();
  const { anchorNode = null, anchorOffset = 0, focusNode = null, focusOffset = 0 } = selection ?? {};
  const [first, last] = seen(line);
  /** Beyond all that is seen is beyond the marks too. */
  const place = (node: Node | null, offset: number) => {
    if (node === null || !line.contains(node)) return undefined;
    const at = letterAt(line, node, offset);
    return at <= first ? 0 : at >= last ? line.textContent.length : at;
  };
  const [from, to] = [place(anchorNode, anchorOffset), place(focusNode, focusOffset)];
  const text = new Text(line.textContent);
  line.replaceChildren(text);
  if (anchorNode && focusNode && (from !== undefined || to !== undefined))
    selection?.setBaseAndExtent(from === undefined ? anchorNode : text, from ?? anchorOffset, to === undefined ? focusNode : text, to ?? focusOffset);
  return true;
}
/** From which letter to which the line has any that are seen. */
function seen(line: HTMLElement): readonly [number, number] {
  const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let [at, first, last] = [0, Infinity, 0];
  while (texts.nextNode()) {
    const { currentNode: text } = texts;
    const { length } = text.textContent ?? "";
    if (length > 0 && !text.parentElement?.closest(".mk")) [first, last] = [Math.min(first, at), at + length];
    at += length;
  }
  return [first, last];
}

/** The word at that place, or right before it. */
function wordAt(words: string, at: number): readonly [number, number] {
  const all = [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(words)];
  const holds = (place: number) => all.find(({ index, segment }) => index <= place && place < index + segment.length);
  const [on, before] = [holds(at), holds(at - 1)];
  const word = on?.isWordLike !== true && before?.isWordLike === true ? before : on ?? before;
  return word ? [word.index, word.index + word.segment.length] : [at, at];
}
const isLine = (one: unknown): one is HTMLElement => one instanceof HTMLElement && one.matches(".txt");

/** Turns the lines of `box` as the cursor comes and goes. `isPressed`: whether a button or finger is down; `steadily` draws without moving what the person looks at. */
export function openMarkedLines({ box, isPressed, steadily, signal }: { readonly box: HTMLElement; readonly isPressed: () => boolean; readonly steadily: (draw: () => void) => void; readonly signal: AbortSignal }): { pressOver(): void } {
  /** The cursor left them during a press: they turn with the line that is pressed, or that would move under the finger. */
  const left = new Set<HTMLElement>();
  /** The line that the last press turned, and the letter it was at: its letters stand elsewhere by the second press of two. */
  let turned: { readonly line: HTMLElement; readonly at: number } | undefined;
  /** The letter under the press that is going on. */
  let under: number | undefined;
  const now = () => {
    const { activeElement: active } = document;
    return isLine(active) && box.contains(active) ? active : undefined;
  };
  document.addEventListener("mousedown", (event) => {
    const { target, detail, button } = event;
    if (!(target instanceof Element) || !box.contains(target)) return;
    if (target.closest("a.look")) {
      event.preventDefault(); // The cursor stays where it is; the click opens the address, and the browser has its own menu for it.
      return;
    }
    if (button === 0 && detail > 1 && turned && turned.line === now()) {
      event.preventDefault();
      const text = turned.line.firstChild;
      const [from, to] = detail === 2 ? wordAt(turned.line.textContent, turned.at) : [0, turned.line.textContent.length];
      if (text) getSelection()?.setBaseAndExtent(text, from, text, to);
      return;
    }
    turned = undefined;
    pressed = target.closest<HTMLElement>(".txt") ?? undefined;
    if (!pressed) return;
    left.add(pressed);
    const at = "caretPositionFromPoint" in document ? document.caretPositionFromPoint(event.clientX, event.clientY) : null;
    under = at && pressed.contains(at.offsetNode) ? letterAt(pressed, at.offsetNode, at.offset) : undefined;
  }, { capture: true, signal });
  box.addEventListener("focusin", ({ target }) => { if (isLine(target) && target !== pressed) showLetters(target); }, { capture: true, signal });
  box.addEventListener("focusout", ({ target }) => {
    if (!isLine(target)) return;
    // Not at once: a line that is only moved has the cursor back by then.
    queueMicrotask(() => {
      if (isPressed()) left.add(target);
      else showLook(target);
    });
  }, { signal });
  // What is copied has the marks, so that it is the same where it is pasted.
  document.addEventListener("copy", (event) => {
    const selection = getSelection();
    const marks = [...document.querySelectorAll<HTMLElement>(".mk")].filter((one) => selection?.containsNode(one, true));
    if (marks.length === 0) return;
    for (const one of marks) one.style.display = "inline";
    event.clipboardData?.setData("text/plain", String(selection));
    for (const one of marks) one.style.display = "";
    event.preventDefault();
  }, { signal });
  // The links of a line are behind it for the Tab key: with the cursor in it they are letters.
  box.addEventListener("keydown", (event) => {
    const line = now();
    if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || !line || !readMarks(line.textContent).some(hasLink)) return;
    line.blur();
    showLook(line);
    const link = line.querySelector<HTMLElement>("a.look");
    if (!link) return;
    event.preventDefault();
    link.focus();
  }, { signal });
  // A key while the button is still down, or the browser's menu.
  for (const what of ["keydown", "beforeinput", "paste", "cut"] as const) document.addEventListener(what, () => {
    const line = now();
    if (line) showLetters(line);
  }, { capture: true, signal });
  signal.addEventListener("abort", () => { pressed = undefined; });
  return {
    pressOver() {
      pressed = undefined;
      if (left.size === 0) return;
      const line = now();
      const isUnplaced = getSelection()?.focusNode === line;
      steadily(() => {
        if (line && showLetters(line)) {
          const selection = getSelection();
          // A second tap soon after one on another line: the browser gives the line the cursor, and no place in it.
          if (isUnplaced && under !== undefined) selection?.collapse(line.firstChild, under);
          const { focusNode = null, focusOffset = 0 } = selection ?? {};
          turned = { line, at: focusNode && line.contains(focusNode) ? letterAt(line, focusNode, focusOffset) : 0 };
        }
        for (const one of left) showLook(one);
        left.clear();
      });
    },
  };
}
