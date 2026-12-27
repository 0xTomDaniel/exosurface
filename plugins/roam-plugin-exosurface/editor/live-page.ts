// One surface on the page: what the page holds of it, its drawing, and the texts a person types in. It knows no React and no
// connection: its host asks the server for it, and opens the texts it names in `wanted`.
import type { Ref } from "./blocks.ts";
import type { CommentPlaces } from "./comment-places.ts";
import { type Live, type News, SurfaceCopy } from "./surface-copy.ts";
import { openDrawing, type SurfaceDrawing } from "./surface-drawing.tsx";
import { fieldAt, lineAt, type SharedText, typeIn, type Typing, writeField } from "./typed.ts";

/** A block whose texts are to be open, all of them. */
export interface Wanted {
  readonly ref: Ref;
  readonly slots: readonly string[];
}
export interface LivePageOptions {
  readonly box: HTMLElement;
  /** The person pressed the button. */
  readonly pressed: (button: Ref) => void;
  /** The blocks near the screen, and the one the person is in. */
  readonly wanted: (blocks: readonly Wanted[]) => void;
  /** What changed after `since`; from 0 the whole surface. Undefined: not to be had now. */
  readonly ask: (since: number) => Promise<News | undefined>;
  readonly comments: CommentPlaces;
}
export interface LivePage {
  /** What the server tells now. */
  follow(live: Live): void;
  /** Whether this person may type on this page. */
  allow(typing: boolean): void;
  /** One of the wanted texts is open. The caller says when it `changed`, and that it is `closed` while its words can be read. */
  opened(ref: Ref, slot: string, text: SharedText): { changed(): void; closed(): void };
  close(): void;
}

const keyOf = (ref: Ref, slot: string) => `${ref} ${slot}`;

export function openLivePage({ box, pressed, wanted, ask, comments }: LivePageOptions): LivePage {
  const copy = new SurfaceCopy();
  const texts = new Map<string, SharedText>();
  const typings = new Map<string, Typing>();
  const fields = new Map<Ref, HTMLTextAreaElement>();
  const near = new Set<Ref>();
  let live: Live | undefined;
  let mayType = false;
  let asking = false;
  const life = new AbortController();
  const closed = () => life.signal.aborted;
  let told = "";

  const words = (ref: Ref, slot: string) => typings.get(keyOf(ref, slot))?.words() ?? texts.get(keyOf(ref, slot))?.now() ?? copy.words(ref, slot);
  const drawField = (ref: Ref) => {
    const field = fields.get(ref);
    if (!field) return;
    writeField(field, words(ref, "value"));
    field.setAttribute("aria-label", words(ref, ""));
  };
  /** Lines and fields take letters once their text is open. */
  const allow = () => {
    drawing.allow({ line: (ref) => mayType && typings.has(keyOf(ref, "")), values: false });
    for (const [ref, field] of fields) field.readOnly = !mayType || !typings.has(keyOf(ref, "value"));
  };
  /** Joins an open text to what it is typed in, once both are there. */
  const join = (ref: Ref, slot: string) => {
    const key = keyOf(ref, slot);
    const text = texts.get(key);
    const line = slot === "" ? drawing.frames.get(ref)?.p?.t : undefined;
    const field = slot === "value" ? fields.get(ref) : undefined;
    const place = line ? lineAt(line) : field ? fieldAt(field) : undefined;
    if (!text || !place || typings.has(key)) return;
    // What stands there may be older than the text.
    if (line) drawing.reworded(ref, "");
    else drawField(ref);
    typings.set(key, typeIn(place, text, () => { redraw(ref, slot); }, copy.block(ref)?.value["long"] === true));
  };
  const part = (key: string) => {
    typings.get(key)?.stop();
    typings.delete(key);
  };
  const redraw = (ref: Ref, slot: string) => {
    if (slot !== "value") drawing.reworded(ref, slot);
    drawField(ref);
  };
  const drawing: SurfaceDrawing = openDrawing({
    box,
    words,
    pressed,
    picked: () => undefined,
    framed: (ref, frame) => {
      sight.observe(frame);
      comments.framed(ref, frame);
    },
    field: (ref, place) => {
      if (place === null) {
        part(keyOf(ref, "value"));
        fields.delete(ref);
        return;
      }
      const field = document.createElement("textarea");
      field.rows = copy.block(ref)?.value["long"] === true ? 3 : 1;
      place.replaceChildren(field);
      fields.set(ref, field);
      drawField(ref);
      join(ref, "value");
      allow();
    },
  });
  // The page scrolls inside the host's own scroller, and a margin counts only from there.
  const sight = new IntersectionObserver((seen) => {
    for (const { target, isIntersecting } of seen) {
      const ref = (target as HTMLElement).dataset["id"] ?? "";
      if (isIntersecting) near.add(ref);
      else near.delete(ref);
    }
    tellWanted();
  }, { root: scrollerOf(box), rootMargin: "100% 0px" });
  const tellWanted = () => {
    const inIt = document.activeElement?.closest<HTMLElement>(".b")?.dataset["id"];
    const now = copy.blocks.flatMap(({ ref }): Wanted[] => {
      const slots = copy.block(ref)?.slots ?? [];
      return slots.length > 0 && drawing.frames.has(ref) && (near.has(ref) || ref === inIt) ? [{ ref, slots }] : [];
    });
    const say = JSON.stringify(now);
    if (say === told || closed()) return;
    told = say;
    wanted(now);
  };
  box.addEventListener("focusout", tellWanted, { signal: life.signal });
  /** A block's texts give its words once all of them are open. */
  const settle = (ref: Ref) => {
    if (copy.block(ref)?.slots.every((slot) => texts.has(keyOf(ref, slot))) === true) copy.open(ref, (slot) => texts.get(keyOf(ref, slot))?.now());
    else copy.close(ref);
  };
  const show = () => {
    for (const key of typings.keys()) if (copy.block(key.slice(0, key.indexOf(" "))) === undefined) part(key);
    drawing.show(copy.blocks, comments.beside(copy.blocks));
    for (const ref of near) if (!drawing.frames.has(ref)) near.delete(ref);
    for (const ref of fields.keys()) drawField(ref);
    for (const key of texts.keys()) {
      const at = key.indexOf(" ");
      settle(key.slice(0, at));
      join(key.slice(0, at), key.slice(at + 1));
    }
    allow();
    tellWanted();
    box.dataset["revision"] = String(copy.revision);
  };
  comments.drawnBy(() => { drawing.show(copy.blocks, comments.beside(copy.blocks)); });
  const catchUp = async () => {
    if (asking) return;
    asking = true;
    try {
      while (!closed() && live !== undefined) {
        const since = copy.missing(live);
        box.dataset["revision"] = String(copy.revision);
        if (since === undefined) return;
        const news = await ask(since);
        if (news === undefined || closed()) return;
        copy.take(news, since === 0 ? undefined : since);
        show();
      }
    } finally {
      asking = false;
    }
  };

  return {
    follow(now) {
      live = now;
      void catchUp();
    },
    allow(typing) {
      mayType = typing;
      allow();
    },
    opened(ref, slot, text) {
      const key = keyOf(ref, slot);
      texts.set(key, text);
      settle(ref);
      join(ref, slot);
      if (slot !== "" && slot !== "value") drawing.reworded(ref, slot);
      allow();
      return {
        changed: () => { redraw(ref, slot); },
        closed: () => {
          copy.close(ref); // While its last words can still be read.
          part(key);
          texts.delete(key);
          if (closed()) return;
          allow();
          void catchUp();
        },
      };
    },
    close() {
      life.abort();
      sight.disconnect();
      for (const key of [...typings.keys()]) part(key);
      drawing.close();
    },
  };
}

/** What scrolls around the page; null: the window. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let one = element.parentElement; one !== null; one = one.parentElement)
    if (["auto", "scroll"].includes(getComputedStyle(one).overflowY)) return one;
  return null;
}
