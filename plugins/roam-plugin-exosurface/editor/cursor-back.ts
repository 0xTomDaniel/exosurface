// The cursor of a page that is drawn anew, as an Apply of new page code does: Pi Roam takes the old page down, and the person types
// on. The old page leaves the place of the cursor to the next one of the same surface in the same tab. Where that was in a line, it
// leaves an unseen field too, which has the focus until the next page takes it: what is typed meanwhile goes to the line then. Until
// that page has it, the device keeps all of it as an offer: whoever opens the surface otherwise can copy it.
// It leaves what the person sees too: with the cursor in no line they read on at the same lines.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useLayoutEffect } from "react";
import type { FieldOffer, Letters } from "./letters.ts";
import type { CursorPlace, LeftCursor, LivePage } from "./live-page.ts";
import type { Sight } from "./sight.ts";

/** Longer ago, the person does something else by now, unless the field still has the focus. */
const FRESH_MS = 2_000;
/** The field goes then in any case: the next page may never come. */
const LONGEST_MS = 10_000;
/** Where the cursor was, by surface, in a text that held `words`, and what was `typed` there since, also as an `offer` on the device. In the tab's memory alone, which new page code finds as it was. */
export const LeftSlot = plugin("exosurface.surfaces").pageSlot<{ readonly place: Pick<LeftCursor, keyof CursorPlace | "isNew">; readonly words: string; readonly until: number; readonly typed: string; readonly offer?: Pick<FieldOffer, keyof FieldOffer> } | undefined>("left-cursor", { initial: undefined });

/** What they saw then, by surface. Beside the cursor's and not in it: the page that takes it may be of older code, which knows only a place with a cursor. */
const SeenSlot = plugin("exosurface.surfaces").pageSlot<{ readonly sight: Pick<Sight, keyof Sight>; readonly until: number } | undefined>("left-sight", { initial: undefined });

export function useCursorBack(page: LivePage | undefined, session: SessionId, letters: RefObject<Pick<Letters, "offerField" | "fieldIn"> | null>): void {
  const slot = slotOf(useHost(), LeftSlot, session), seen = slotOf(useHost(), SeenSlot, session);
  useLayoutEffect(() => {
    if (page === undefined) return;
    const address = addressNow();
    const now = (): LeftCursor | undefined => {
      const left = slot.read();
      if (left === undefined) return undefined;
      const field = document.querySelector(`[data-between="${CSS.escape(session)}"]`);
      const isThere = left.place.slot === "" ? field !== null && field === document.activeElement : document.activeElement?.contains(document.body) !== false && Date.now() <= left.until;
      const taken = () => {
        slot.remove();
        if (left.offer) letters.current?.fieldIn(left.offer);
        // After the page put the cursor in its line: a phone's keyboard closes when nothing has the focus.
        queueMicrotask(() => { field?.remove(); });
      };
      return { ...left.place, words: left.words, typed: left.typed, stays: isThere, taken };
    };
    queueMicrotask(() => {
      page.sees(() => {
        const left = seen.read();
        seen.remove();
        return left && Date.now() <= left.until ? left.sight : undefined;
      });
    });
    if (slot.read()) queueMicrotask(() => { page.putBack(now); });
    // While the old page is still there: its lines go right after this.
    return () => {
      const sight = address === addressNow() ? page.inSight() : undefined;
      // Without one, what the page before left stays for the next: this one may be gone before it had the lines.
      if (sight) seen.set({ sight, until: Date.now() + LONGEST_MS });
      const place = page.cursor(), line = document.activeElement;
      if (!place || !(line instanceof HTMLElement)) return;
      slot.set({ place, words: line.textContent, until: Date.now() + FRESH_MS, typed: "" });
      // Not when the person went to another page.
      if (place.slot !== "" || address !== addressNow()) return;
      const { current: kept } = letters;
      between(line, session, (more) => {
        const left = slot.read();
        if (left === undefined) return;
        const typed = left.typed + more, offer = kept?.offerField(place.ref, typed, left.offer);
        slot.set({ ...left, typed, ...(offer && { offer }) });
      });
    };
  }, [page, session, slot, seen, letters]);
}
/** What stands in place of the surface says that it is not to be had here: from then on nobody types in it. */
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
    typed(field.value);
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
