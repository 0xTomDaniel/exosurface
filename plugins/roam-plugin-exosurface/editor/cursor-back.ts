// The cursor of a page that is drawn anew, as an Apply of new page code does: Pi Roam takes the old page down, and the person types
// on. The old page leaves the place of the cursor to the next one of the same surface in the same tab. Where that was in a line, it
// leaves an unseen field too, which has the focus until the next page takes it: what is typed meanwhile goes to the line then. The device
// keeps it with the old page's letters (letters.ts, `goesOn`).
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useLayoutEffect } from "react";
import type { Letters } from "./letters.ts";
import type { CursorPlace, LeftCursor, LivePage } from "./live-page.ts";

/** Longer ago, the person does something else by now, unless the field still has the focus. */
const FRESH_MS = 2_000;
/** The field goes then in any case: the next page may never come. */
const LONGEST_MS = 10_000;
/** Where the cursor was, by surface, in a text that held `words`, and the name under which `page` keeps what is typed there since. In the tab's memory alone, which new page code finds as it was. */
export const LeftSlot = plugin("exosurface.surfaces").pageSlot<{ readonly place: Pick<LeftCursor, keyof CursorPlace | "isNew">; readonly words: string; readonly fresh: number; readonly until: string; readonly page: string | undefined } | undefined>("left-cursor", { initial: undefined });

export function useCursorBack(page: LivePage | undefined, session: SessionId, letters: RefObject<Pick<Letters, "goesOn" | "handed" | "handedIn"> | null>): void {
  const slot = slotOf(useHost(), LeftSlot, session);
  useLayoutEffect(() => {
    if (page === undefined) return;
    const address = addressNow();
    const now = (): LeftCursor | "later" | undefined => {
      const left = slot.read(), kept = letters.current;
      if (left === undefined) return undefined;
      const typed = left.page === undefined ? "" : kept?.handed(left.page, left.until);
      if (typed === undefined) return "later";
      const field = document.querySelector(`[data-between="${CSS.escape(session)}"]`);
      const isThere = left.place.slot === "" ? field !== null && field === document.activeElement : document.activeElement?.contains(document.body) !== false && Date.now() <= left.fresh;
      const taken = () => {
        slot.remove();
        kept?.handedIn(left.until);
        // After the page put the cursor in its line: a phone's keyboard closes when nothing has the focus.
        queueMicrotask(() => { field?.remove(); });
      };
      return { ...left.place, words: left.words, typed, stays: isThere, taken };
    };
    if (slot.read()) queueMicrotask(() => { page.putBack(now); });
    // While the old page is still there: its lines go right after this.
    return () => {
      const place = page.cursor(), line = document.activeElement;
      if (!place || !(line instanceof HTMLElement)) return;
      const words = line.textContent, until = uuidv7();
      // Not when the person went to another page.
      const goesOn = place.slot === "" && address === addressNow() ? letters.current?.goesOn(place.ref, until, words.slice(0, place.at)) : undefined;
      slot.set({ place, words, fresh: Date.now() + FRESH_MS, until, page: goesOn?.page });
      if (goesOn) between(line, session, goesOn.type);
    };
  }, [page, session, slot, letters]);
}
/** What stands in place of the surface says that it cannot be opened: from then on nobody types in it. */
export function useNoField(isOver: boolean): void {
  useLayoutEffect(() => {
    if (isOver) for (const field of document.querySelectorAll("[data-between]")) field.remove();
  }, [isOver]);
}
const addressNow = () => location.pathname + location.search;

/** Takes the focus from `line`, at its place and under its name, so that a phone's keyboard stays, and tells what is `typed`. It goes when the focus does. */
function between(line: HTMLElement, session: SessionId, typed: (letters: string) => void): void {
  const { left, top, width, height } = line.getBoundingClientRect();
  const field = document.createElement("input");
  field.dataset["between"] = session;
  field.autocomplete = field.autocapitalize = "off";
  field.spellcheck = false;
  field.tabIndex = -1;
  field.setAttribute("aria-label", line.getAttribute("aria-label") ?? "Text");
  // A phone zooms in on a field with smaller letters.
  Object.assign(field.style, { position: "fixed", left: `${String(left)}px`, top: `${String(top)}px`, width: `${String(width)}px`, height: `${String(height)}px`, margin: "0", border: "0", padding: "0", opacity: "0", fontSize: "16px", pointerEvents: "none" });
  const life = new AbortController();
  const { signal } = life;
  const go = () => {
    clearTimeout(longest);
    life.abort();
    field.remove();
  };
  const longest = setTimeout(go, LONGEST_MS);
  const take = () => {
    if (field.value !== "") typed(field.value);
    field.value = "";
  };
  field.addEventListener("keydown", (event) => {
    const { key, isComposing, ctrlKey, metaKey } = event;
    const isShortcut = (ctrlKey || metaKey) && !event.getModifierState("AltGraph");
    // A phone's keys and a word that is composed have no letter of their own. Tab leaves it, as any field.
    if (isComposing || (key === "Tab" && !isShortcut) || (!isShortcut && (key.length === 1 || ["Dead", "Process", "Unidentified"].includes(key)))) return;
    event.preventDefault();
    event.stopPropagation();
  }, { signal });
  field.addEventListener("beforeinput", (event) => { if (event.inputType !== "insertText" && !event.inputType.includes("Composition")) event.preventDefault(); }, { signal });
  field.addEventListener("input", (event) => { if (!(event instanceof InputEvent && event.isComposing)) take(); }, { signal });
  field.addEventListener("compositionend", take, { signal });
  // The window losing the focus is no leaving. Not at once: it may be on its way out already.
  field.addEventListener("blur", () => { queueMicrotask(() => { if (document.activeElement !== field) go(); }); }, { signal });
  addEventListener("popstate", go, { signal });
  document.body.append(field);
  field.focus({ preventScroll: true });
}
