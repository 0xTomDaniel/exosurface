// The surface's name as the title above its lines, and a rename there by the rules of surface-editor.ts. It is no block: the page's
// drawing, its document and its comments know nothing of it.
import { reportError } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { isInEdgeRow, startIn } from "./live-page.ts";
import type { SurfaceEditorProps } from "./surface-editor.ts";
import "./title.css";

/** After the host took a rename, its new name is here by then: whatever name it passes shows. */
const PASSED_MS = 2_000;

type Named = Pick<SurfaceEditorProps, "name" | "rename">;
interface TitleProps extends Named {
  /** What the name stands in: a field where the person may rename. */
  readonly field: RefObject<HTMLElement | null>;
  /** Why the last rename was not taken; undefined: it was. */
  readonly said: (why: string | undefined) => void;
  /** Puts the cursor before letter `at` of the first line; false: no line takes it. */
  readonly toLines: (at: number) => boolean;
}
/** A rename on its way: its words stand until it is decided, or until the host passes another name than `was`. */
interface Sent {
  readonly words: string | undefined;
  readonly was: string;
}

export function SurfaceTitle({ name, rename, field, said, toLines }: TitleProps) {
  const { t } = useMessages(messages);
  const [sent, setSent] = useState<Sent>();
  const shown = sent?.was === name ? (sent.words ?? name) : name;
  /** What stood there when the person came to change it; undefined while they are elsewhere. */
  const found = useRef<string>(undefined);
  const mayRename = rename !== undefined;
  /** The person is done, with words they changed. */
  const finished = async (words: string) => {
    if (rename === undefined) return;
    const mine: Sent = { words, was: name };
    const decided = () => { setSent((now) => (now === mine ? { ...mine, words: undefined } : now)); };
    setSent(mine);
    try {
      const answer = await rename(words);
      said(answer.ok ? undefined : answer.say);
      if (answer.ok) setTimeout(decided, PASSED_MS);
      else decided();
    } catch (error) {
      reportError("exosurface: renaming the surface", error);
      said(t("notRenamed", words));
      decided();
    }
  };
  const latest = useRef({ shown, toLines, finished });
  useLayoutEffect(() => { latest.current = { shown, toLines, finished }; });
  // Not in React's own drawing: what holds the lines in their place while that goes on (surface-comments.tsx) would scroll a
  // name that grows by a row under the bar at the top. At every drawing, as a refused rename leaves the name itself as it was.
  useEffect(() => {
    if (field.current && found.current === undefined && field.current.textContent !== shown) field.current.textContent = shown;
  });
  useLayoutEffect(() => {
    const one = field.current;
    if (one === null || !mayRename) return;
    const life = new AbortController();
    const { signal } = life;
    const finish = () => {
      if (found.current === undefined) return;
      const words = one.textContent.replace(/\s*\n\s*/g, " ").trim();
      const isChanged = words !== "" && words !== found.current;
      found.current = undefined;
      one.textContent = isChanged ? words : latest.current.shown;
      if (isChanged) void latest.current.finished(words);
    };
    one.addEventListener("focus", () => { found.current ??= one.textContent; }, { signal });
    // The window losing the focus is no leaving.
    one.addEventListener("blur", () => { if (document.activeElement !== one) finish(); }, { signal });
    window.addEventListener("pagehide", finish, { signal });
    one.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "Enter") {
        event.preventDefault();
        finish();
        if (!latest.current.toLines(0)) one.blur();
      }
      const selected = getSelection();
      if (event.key !== "ArrowDown" || event.shiftKey || event.ctrlKey || event.metaKey || !selected?.rangeCount) return;
      const range = selected.getRangeAt(0);
      if (isInEdgeRow(one, range, "last") && latest.current.toLines(startIn(one, range))) event.preventDefault();
    }, { signal });
    // Taken away with the person in it, as when they go to another surface: what they typed is this one's.
    return () => {
      finish();
      life.abort();
    };
  }, [field, mayRename]);
  return <h1 className="surface-name"><span ref={field} {...(mayRename && { role: "textbox", "aria-label": t("nameOfSurface"), contentEditable: "plaintext-only" })} /></h1>;
}

/** Puts the cursor before letter `at` of the title; false: it is no field here. */
export function putInTitle(field: HTMLElement | null, at: number): boolean {
  if (field?.isContentEditable !== true) return false;
  field.focus({ preventScroll: true });
  getSelection()?.collapse(field.firstChild ?? field, Math.min(at, field.textContent.length));
  field.scrollIntoView({ block: "nearest" });
  return true;
}
