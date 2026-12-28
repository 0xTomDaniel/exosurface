// The buttons of Exo's bar. Each stands in its own place, or on a narrow page, by bar-buttons.ts, beside the outline or in the panel
// under the three dots.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messages } from "../messages.ts";
import { type BarButtonId, barOf } from "./bar-buttons.ts";
import { useBarPanel } from "./bar-panel.ts";

interface Bar {
  /** Which button is there, by its name; undefined: it is not any more. */
  readonly tell: (id: BarButtonId, name: string | undefined) => void;
  /** Where a button stands: "own", its own place; undefined: under the dots, which are closed. */
  readonly placeOf: (id: BarButtonId) => HTMLElement | "own" | undefined;
}
const BarContext = createContext<Bar>({ tell: () => undefined, placeOf: () => "own" });

/** A button of the bar, for as long as it is there: what is in it goes where the bar has room. `name`: what the dots call it while it waits under them; "": the button is gone, and only its place is kept. `isNarrowOnly`: a wide page has it elsewhere. */
export function BarButton({ id, name, isNarrowOnly = false, children }: { readonly id: BarButtonId; readonly name: string; readonly isNarrowOnly?: boolean; readonly children: ReactNode }) {
  const { tell, placeOf } = useContext(BarContext);
  useLayoutEffect(() => {
    tell(id, name);
    return () => { tell(id, undefined); };
  }, [tell, id, name]);
  const place = placeOf(id);
  if (place === undefined || (place === "own" && isNarrowOnly)) return null;
  return place === "own" ? <span className="in-bar" data-button={id}>{children}</span> : createPortal(children, place);
}

/** The buttons in `children`, and the three dots where they do not all fit in the one row of `bar`. */
export function BarButtons({ bar, children }: { readonly bar: HTMLElement | null; readonly children: ReactNode }) {
  const { t } = useMessages(messages);
  const [there, setThere] = useState<ReadonlyMap<BarButtonId, string>>(new Map());
  const [places, setPlaces] = useState<ReadonlyMap<BarButtonId, HTMLElement>>(new Map());
  const [isOpen, setOpen] = useState(false);
  /** Opened by a key: the focus goes along. By a press the cursor stays in the line it is in. */
  const byKey = useRef(false);
  const dots = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const width = useWidth(bar);
  const form = barOf([...there.keys()], width, [...there.keys()].filter((id) => there.get(id) === ""));
  const isNarrow = form !== null;
  const tell = useCallback((id: BarButtonId, name: string | undefined) => { setThere((was) => withOne(was, id, name)); }, []);
  const give = useCallback((id: BarButtonId, place: HTMLElement | null) => { setPlaces((was) => withOne(was, id, place ?? undefined)); }, []);
  const context = useMemo<Bar>(() => ({ tell, placeOf: (id) => (!isNarrow || id === "outline" ? "own" : places.get(id)) }), [tell, isNarrow, places]);
  const under = form ? [...form.waiting, ...form.rest] : [];
  // What is not drawn is closed: it does not come back by itself.
  if (isOpen && under.length === 0) setOpen(false);
  const isShown = isOpen && under.length > 0;
  const close = useCallback(() => { setOpen(false); }, []);
  useBarPanel(isShown, close, panel, dots);
  useSafePresses(bar);
  useKeptFocus(bar);
  useEffect(() => {
    const all = panel.current;
    if (!isShown || !all) return;
    // After what the button does: its own listeners are nearer to it.
    const pressed = ({ target }: Event) => { if (target instanceof Element && target.closest("button")) close(); };
    all.addEventListener("click", pressed);
    return () => { all.removeEventListener("click", pressed); };
  }, [isShown, close]);
  useEffect(() => {
    // Only once the buttons are in their places.
    const first = isShown && byKey.current ? panel.current?.querySelector("button") : null;
    if (!first) return;
    byKey.current = false;
    first.focus();
  }, [isShown, places]);
  const waiting = form?.waiting.map((id) => there.get(id)).join(", ") ?? "";
  return (
    <BarContext value={context}>
      {form?.needed && <Place key={form.needed} id={form.needed} give={give} />}
      {children}
      {under.length > 0 && (
        <button ref={dots} type="button" className="dots" aria-expanded={isShown} aria-label={waiting === "" ? t("barMore") : t("barWaits", waiting)}
          onMouseDown={(event) => { event.preventDefault(); }}
          onClick={({ detail }) => {
            byKey.current = detail === 0;
            setOpen(!isShown);
          }}>
          ⋯{waiting !== "" && <span className="waits" />}
        </button>
      )}
      {isShown && <div ref={panel} className="under-dots" role="group" aria-label={t("barMore")}>{under.map((id) => <Place key={id} id={id} give={give} />)}</div>}
    </BarContext>
  );
}

function Place({ id, give }: { readonly id: BarButtonId; readonly give: (id: BarButtonId, place: HTMLElement | null) => void }) {
  return <span ref={useCallback((place: HTMLElement | null) => { give(id, place); }, [id, give])} className="in-bar" data-button={id} />;
}

function withOne<K, V>(all: ReadonlyMap<K, V>, key: K, value: V | undefined): ReadonlyMap<K, V> {
  if (all.get(key) === value) return all;
  const now = new Map(all);
  if (value === undefined) now.delete(key);
  else now.set(key, value);
  return now;
}

/** How wide the bar is; while the page is not shown, as wide as before. */
function useWidth(bar: HTMLElement | null): number {
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    if (bar === null) return;
    const measure = () => { if (bar.offsetWidth > 0) setWidth(bar.offsetWidth); };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(bar);
    return () => { sizes.disconnect(); };
  }, [bar]);
  return width;
}

/** Two presses at one place within this are one that was made twice. */
const QUICK_MS = 500;

/** A button may go, or another come in its place, or get the focus, while a finger or a key is on it: a press counts only where it began, a key held down once, and the second of two quick presses not on a button that came to the place of the first. */
function useSafePresses(bar: HTMLElement | null): void {
  useEffect(() => {
    if (bar === null) return;
    const buttonAt = ({ target }: Event) => (target instanceof Element ? target.closest("button") : null);
    /** `last`: the press before that was taken, also one beside the bar. One that was not does not count: who taps on and on is heard. */
    let began: Element | null = null, last: { readonly button: Element | null; readonly x: number; readonly y: number; readonly at: number } | null = null;
    const life = new AbortController(), options = { capture: true, signal: life.signal };
    const cameToLast = (button: Element | null) => {
      if (button === null || last === null || button === last.button) return false;
      const { left, right, top, bottom } = button.getBoundingClientRect();
      return last.x >= left && last.x <= right && last.y >= top && last.y <= bottom;
    };
    bar.addEventListener("pointerdown", (event) => { began = buttonAt(event); }, options);
    document.addEventListener("click", (event) => {
      // A key's press has no place.
      if (event.detail === 0) return;
      const button = buttonAt(event), { clientX: x, clientY: y, timeStamp: at } = event;
      // By the time: a browser may count each of them as the first.
      const isAgain = last !== null && at - last.at < QUICK_MS && cameToLast(button);
      if (!event.composedPath().includes(bar) || (button === began && !isAgain)) {
        last = { button, x, y, at };
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }, options);
    bar.addEventListener("keydown", (event) => { if (event.repeat && ["Enter", " "].includes(event.key) && buttonAt(event)) event.preventDefault(); }, options);
    return () => { life.abort(); };
  }, [bar]);
}

/** Where a button goes that has the focus, the focus goes to the one that came for it, as Resume for Pause, or to one that stays: the dots, or the outline. */
function useKeptFocus(bar: HTMLElement | null): void {
  useEffect(() => {
    if (bar === null) return;
    let last: Element | null = null;
    const life = new AbortController(), { signal } = life;
    bar.addEventListener("focusin", ({ target }) => { last = target instanceof Element ? target : null; }, { signal });
    // The person took it elsewhere: `last` is still there then, and has it no more.
    bar.addEventListener("focusout", () => { queueMicrotask(() => { if (last?.isConnected === true && document.activeElement !== last) last = null; }); }, { signal });
    const goes = new MutationObserver(() => {
      if (last === null || last.isConnected) return;
      const gone = last.closest<HTMLElement>("[data-button]")?.dataset["button"], next = gone === "pause" ? "resume" : gone === "resume" ? "pause" : undefined;
      last = null;
      if (document.activeElement === document.body) (bar.querySelector<HTMLElement>(`:scope > [data-button="${String(next)}"] > button`) ?? bar.querySelector<HTMLElement>(":scope > .dots") ?? bar.querySelector<HTMLElement>(":scope > .in-bar > button"))?.focus({ preventScroll: true });
    });
    goes.observe(bar, { childList: true, subtree: true });
    return () => {
      life.abort();
      goes.disconnect();
    };
  }, [bar]);
}
