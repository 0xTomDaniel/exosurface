// What a person types in a line or a field of the page, as edits of its shared text. The browser puts the letters in the element
// first; this reads what changed there. It draws in the element only what others wrote, and nothing while a word is composed:
// a composition whose text is touched ends, and its letters come twice or go.

/** A shared text as this needs it: `edit` puts `words` in place of the letters from `from` to `to`. */
export interface SharedText {
  readonly now: () => string;
  readonly edit: (from: number, to: number, words: string) => void;
}
interface Edit {
  readonly from: number;
  readonly to: number;
  readonly words: string;
}

/** The one edit between two texts. Of equal letters beside it, those after `caret` in `now` were there before. */
export function editOf(was: string, now: string, caret = now.length): Edit {
  let [head, tail] = [0, 0];
  while (tail < was.length && tail < now.length - caret && was.at(-1 - tail) === now.at(-1 - tail)) tail++;
  while (head < was.length - tail && head < now.length - tail && was[head] === now[head]) head++;
  while (tail < was.length - head && tail < now.length - head && was.at(-1 - tail) === now.at(-1 - tail)) tail++;
  return { from: head, to: was.length - tail, words: now.slice(head, now.length - tail) };
}
/** Whether a place in a text is inside a word, as "can’t" and "10:30" are one: a letter or digit on either side, and no space between. */
export const isInWord = (text: string, at: number) => /[\p{L}\p{N}]\S*$/u.test(text.slice(0, at)) && /^\S*[\p{L}\p{N}]/u.test(text.slice(at));
/** Where what stood before letter `left` of `was` goes back in `now`: never inside another's word, else as near as the words tell. */
export function placeAgain(left: number, was: string, now: string): number {
  if (left === 0) return 0;
  if (left === was.length) return now.length;
  const theirs = editOf(was, now);
  if (left < theirs.from) return left;
  const stoodInWord = isInWord(was, left);
  let at = left === theirs.from && (stoodInWord || !isInWord(now, left)) ? left : Math.max(left, theirs.to) + now.length - was.length;
  const isInCharacter = () => now.charCodeAt(at) >= 0xdc00 && now.charCodeAt(at) <= 0xdfff;
  while (isInCharacter() || (!stoodInWord && isInWord(now, at))) at++;
  return at;
}
/** Where an edit made on `shown` belongs in `now`, which others changed since. Letters of theirs are never in it. */
export function placed({ from, to, words }: Edit, shown: string, now: string): Edit {
  const theirs = editOf(shown, now);
  const longer = theirs.words.length - (theirs.to - theirs.from);
  // Letters typed at their place itself go before theirs; what is taken out from there on begins after them.
  const start = from < theirs.from || (from === theirs.from && from === to) ? from : Math.max(from, theirs.to) + longer;
  if (to <= theirs.from) return { from: start, to, words };
  // Around theirs, only what stands before them is taken out.
  if (from < theirs.from && theirs.words !== "") return { from: start, to: theirs.from, words };
  return { from: start, to: Math.max(start, to + longer), words };
}

/** What letters stand in: a line, or a field. */
export interface Place {
  readonly element: HTMLElement;
  readonly words: () => string;
  /** Where the person's caret is in the words. */
  readonly caret: () => number;
  /** Puts words where the person's selection is, and the caret after them. */
  readonly put: (words: string) => void;
}
export const lineAt = (element: HTMLElement): Place => ({
  element,
  words: () => element.textContent,
  caret: () => {
    const selection = getSelection();
    if (!selection?.focusNode || !element.contains(selection.focusNode)) return element.textContent.length;
    const before = document.createRange();
    before.setStart(element, 0);
    before.setEnd(selection.focusNode, selection.focusOffset);
    return before.toString().length;
  },
  put: (words) => {
    const selection = getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    range.insertNode(new Text(words));
    range.collapse(false);
    element.normalize();
  },
});
export const fieldAt = (element: HTMLTextAreaElement): Place => ({
  element,
  words: () => element.value,
  caret: () => element.selectionStart,
  put: (words) => { element.setRangeText(words, element.selectionStart, element.selectionEnd, "end"); },
});
/** Puts words in a field; the caret stays at its letter. */
export function writeField(field: HTMLTextAreaElement, words: string): void {
  if (field.value === words) return;
  const { value: was, selectionStart, selectionEnd } = field;
  const { from, to, words: put } = editOf(was, words);
  const moved = (at: number) => (at <= from ? at : at >= to ? at + put.length - (to - from) : from);
  field.value = words;
  field.setSelectionRange(moved(selectionStart), moved(selectionEnd));
}

export interface Typing {
  /** What the place is to show now: the text, but while a word is composed what stands there. */
  words(): string;
  /** Takes in a letter that the browser has put in the place and has not told of yet. Before anything is drawn there: it would be written over. */
  hear(): void;
  /** Something was drawn, here perhaps: what stands in the place now is no typing. */
  drawn(): void;
  stop(): void;
}
/** Makes what the person types in `place` edits of `text`. `draw` puts `words()` in the place. `lines`: it may have more than one. */
export function typeIn({ element, words, caret, put }: Place, text: SharedText, draw: () => void, lines = false): Typing {
  let composing = false;
  /** What stood in the place before the letters that come now: others' may have been drawn there since the last. */
  let shown = words();
  /** The browser is about to change the place, or has and does not say so yet: others may be at work in between. */
  let coming = false;
  const listeners = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(what: K, does: (event: HTMLElementEventMap[K]) => void) => {
    element.addEventListener(what, does, { signal: listeners.signal });
  };
  on("compositionstart", () => { composing = true; });
  on("compositionend", () => {
    composing = false;
    draw();
  });
  on("beforeinput", (event) => {
    shown = words();
    coming = true;
    if (!lines && ["insertParagraph", "insertLineBreak"].includes(event.inputType)) event.preventDefault();
  });
  on("paste", (event) => {
    const pasted = event.clipboardData?.getData("text/plain") ?? "";
    if (lines || !pasted.includes("\n")) return;
    event.preventDefault();
    shown = words();
    put(pasted.trim().replace(/\s*\n\s*/g, " "));
    typed();
  });
  const typed = () => {
    coming = false;
    const now = words();
    const was = shown;
    if (now === was) return;
    const { from, to, words: letters } = placed(editOf(was, now, caret()), was, text.now());
    shown = now;
    text.edit(from, to, letters);
    if (!composing) draw(); // Pi Roam did not take all of it.
  };
  on("input", typed);
  return {
    words: () => (composing ? shown : text.now()),
    hear: () => { if (coming && words() !== shown) typed(); },
    drawn: () => { shown = words(); },
    stop: () => { listeners.abort(); },
  };
}
