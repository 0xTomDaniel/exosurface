// "@Exo" in a line: what stands behind it is a request, sent once by Enter or by leaving the line, and gone from the line then.
import { ASK } from "./finished-changes.ts";
import type { Ref } from "./blocks.ts";

export interface LineAsk {
  readonly ref: Ref;
  readonly text: string;
  /** The line has no other words: it is itself the request, and keeps those of the request. */
  readonly whole: boolean;
}

/** A block's own line. Not a cell of a row: its words are not the row's own. */
export const OWN_LINE = ".txt:not([data-slot])";

/** The line's own words, and the request in it. null: there is none. */
function read(words: string): { readonly own: string; readonly text: string; readonly whole: boolean } | null {
  const at = words.search(ASK);
  if (at < 0) return null;
  const text = words.slice(at).replace(ASK, "").trim();
  const own = words.slice(0, at).trimEnd();
  if (text === "") return null;
  return own.trim() === "" ? { own: text, text, whole: true } : { own, text, whole: false };
}

/** `ask` sends a request once the line has its own words alone; `can`: whether it could now. Else the line is as any other. */
export function followLines({ box, can, ask }: { readonly box: HTMLElement; readonly can: () => boolean; readonly ask: (one: LineAsk) => void }): () => void {
  const life = new AbortController();
  /** The line the person typed in since they came there: a request that others are still writing is not theirs to send. */
  let typed: HTMLElement | undefined;
  const lineOf = ({ target }: Event) => (target instanceof HTMLElement && target.isContentEditable && target.matches(OWN_LINE) ? target : undefined);
  const send = (line: HTMLElement): boolean => {
    const ref = line.closest<HTMLElement>(".b")?.dataset["id"];
    const found = read(line.textContent);
    if (ref === undefined || found === null || !line.isContentEditable || !can()) return false;
    // As typing, which the page takes in (typed.ts). No selection: that would take the cursor from where the person went.
    line.dispatchEvent(new InputEvent("beforeinput"));
    line.textContent = found.own;
    if (document.activeElement === line) getSelection()?.collapse(line.firstChild, found.own.length);
    line.dispatchEvent(new InputEvent("input", { bubbles: true }));
    typed = undefined;
    ask({ ref, text: found.text, whole: found.whole });
    return true;
  };
  const { signal } = life;
  box.addEventListener("input", (event) => { typed = lineOf(event) ?? typed; }, { signal });
  // Before the page takes Enter for a new line.
  box.addEventListener("keydown", (event) => {
    const line = lineOf(event);
    // While the list a slash opened is there, Enter is a pick.
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || !line || line.hasAttribute("aria-controls") || !send(line)) return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal });
  box.addEventListener("focusout", (event) => {
    const line = lineOf(event);
    if (line === undefined || line !== typed) return;
    // The window losing the focus is no leaving, and a line that is only moved has it back at once.
    setTimeout(() => {
      if (!signal.aborted && line.isConnected && document.activeElement !== line) send(line);
    });
  }, { signal });
  return () => { life.abort(); };
}
