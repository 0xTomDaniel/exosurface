// The old versions on the open surface: what a person does with them, from the list over looking at one to bringing it back. What each says
// is versions-said.ts and version-look.ts; how it looks is versions-list.tsx, version-bar.tsx and versions.css.
import { BACKGROUND_CONTEXT, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { Held } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { SurfaceActs } from "../contract.ts";
import type { Settled } from "../deliver.ts";
import type { Ref } from "./blocks.ts";
import { type CursorPlace, type LivePage, scrollerOf } from "./live-page.ts";
import { BarButton } from "./exo-more.tsx";
import type { DiagramPlace } from "./surface-drawing.tsx";
import { VersionBar } from "./version-bar.tsx";
import { type Blocks, nameOf, onlyIn } from "./version-blocks.ts";
import { openVersion, type VersionDrawing } from "./version-drawing.ts";
import { type Look, lookAt } from "./version-look.ts";
import { readVersion } from "./version-read.ts";
import { VersionsList } from "./versions-list.tsx";
import { shortlyOf, whenOf } from "./versions-said.ts";
import "./versions.css";

type Calls = Held<typeof SurfaceActs>["plain"];
type Line = Awaited<ReturnType<Calls["versions"]>>["versions"][number];
export type Version = Exclude<Line, { readonly unreadable: true }>;
/** The newest first. `isWhole`: the oldest is among them. */
export interface Listed {
  readonly versions: readonly Line[];
  readonly isWhole: boolean;
}
/** Bringing a version back, or `ref` of it alone, as the page's delivery sends it. */
export type BringBack = Readonly<{ cause: string; version: string; ref?: string }>;

interface Options {
  readonly calls: Calls;
  readonly page: LivePage | undefined;
  /** Holds the lines of the surface. */
  readonly box: HTMLElement | null;
  /** The surface's name. */
  readonly name: string;
  /** Sends it, once and for all; undefined: this person may not, or not now. */
  readonly send: ((act: BringBack) => Promise<Settled>) | undefined;
  /** It could not be saved yet, and is sent again. */
  readonly isAgain: boolean;
  /** Draws a Mermaid source there; null: that place is gone. */
  readonly diagram: (id: string, to: DiagramPlace | null) => void;
}
export interface Versions {
  /** For the bar, in the place of what Exo does: what was brought back. */
  readonly said: string | undefined;
  /** The button of the bar that takes that back; null: there is nothing to take back. */
  readonly undo: ReactNode;
  /** The button of the bar that opens the list, and the list. */
  readonly button: ReactNode;
  /** The old version, in the place of the surface while a person looks at it. */
  readonly look: ReactNode;
  readonly isLooking: boolean;
  /** The person did something else on the surface. */
  readonly changed: () => void;
}

/** So long the sentence after bringing back waits for its count. */
const COUNT_MS = 10_000;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** What more the bar says of an old version. */
function aboutOf(look: Look | undefined, mayBring: boolean): string {
  if (look?.isSame) return "The surface is the same today.";
  if (!mayBring) return "Looking changes nothing.";
  return look?.isBringable === false ? "Bringing it back would change nothing: what was added since is kept." : "Nothing changes until you bring it back.";
}
/**
 * The kept blocks that stayed when the act `id` brought `version` back: what the surface had then, by the version of the act itself, and
 * `version` has not. Not from what the person saw before: others may have kept a block, or let one go, until it was done. null: that is not known.
 */
async function stayedAt(calls: Calls, { id, revision }: { readonly id: string; readonly revision: number }, version: Blocks): Promise<number | null> {
  for (let after: string | null = null; ;) {
    const part: Awaited<ReturnType<Calls["versions"]>> = await calls.versions(after === null ? {} : { after }, BACKGROUND_CONTEXT);
    const made = part.versions.find((one) => !("unreadable" in one) && one.act === id);
    if (made !== undefined) return onlyIn(await readVersion((asked) => calls.read(asked, BACKGROUND_CONTEXT), made.id), version).length;
    after = part.next;
    // Those that follow are older than the act.
    if (after === null || part.versions.some((one) => one.revision < revision)) return null;
  }
}
/** What the bar adds of them. It does not wait for a connection that is gone: then it says only what is always true. */
async function stayedIn(...asked: Parameters<typeof stayedAt>): Promise<string> {
  const late = new Promise<null>((done) => { setTimeout(() => { done(null); }, COUNT_MS); });
  const many = await Promise.race([stayedAt(...asked).catch(() => null), late]);
  return many === null ? " What is kept stayed." : many === 0 ? "" : ` ${String(many)} kept ${many === 1 ? "block" : "blocks"} stayed.`;
}
const NOT_READ = "This version cannot be read just now.";

/** The list, read anew by `load`: what is known of it already is not read again, as no version ever changes. */
function useList(calls: Calls) {
  const [list, setList] = useState<Listed>();
  const [isFailed, setFailed] = useState(false);
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);
  const known = useRef<Listed>(undefined);
  const load = useCallback(async () => {
    const mine = ++run.current;
    const before = known.current;
    setFailed(false);
    // Not the lines of last time: newer ones would push them down as the person presses one.
    setList(undefined);
    try {
      const all: Line[] = [];
      for (let after: string | null = null, isWhole = false; !isWhole;) {
        const part: Awaited<ReturnType<Calls["versions"]>> = await calls.versions(after === null ? {} : { after }, BACKGROUND_CONTEXT);
        if (mine !== run.current) return;
        all.push(...part.versions);
        after = part.next;
        const last = before?.isWhole === true ? before.versions.findIndex(({ id }) => id === all.at(-1)?.id) : -1;
        if (last >= 0) all.push(...(before?.versions.slice(last + 1) ?? []));
        isWhole = after === null || last >= 0;
        known.current = { versions: [...all], isWhole };
        setList(known.current);
      }
    } catch {
      if (mine === run.current) setFailed(true);
    }
  }, [calls]);
  return { list, isFailed, load };
}

export function useVersions({ calls, page, box, name, send, isAgain, diagram }: Options): Versions {
  const { list, isFailed, load } = useList(calls);
  /** When the list was opened; undefined: it is not. */
  const [opened, setOpened] = useState<Date>();
  const [at, setAt] = useState<Version>();
  const [read, setRead] = useState<{ readonly id: string; readonly blocks: Blocks | null }>();
  /** The act on its way: what it brings back. */
  const [going, setGoing] = useState<string>();
  /** Why the last one was not done. */
  const [refused, setRefused] = useState<string>();
  const [brought, setBrought] = useState<{ readonly words: string; readonly back?: () => Promise<boolean> }>();
  const button = useRef<HTMLButtonElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  /** Where the person was when they came to the list; no cursor when they came by the key. */
  const was = useRef<{ cursor: CursorPlace | undefined; scrolled: number }>({ cursor: undefined, scrolled: 0 });
  /** The line to show when the surface is back. */
  const shows = useRef<Ref>(undefined);
  const looked = useRef<string>(undefined);
  const atId = at?.id;
  useLayoutEffect(() => {
    looked.current = atId;
  }, [atId]);

  /** Where nothing has the focus, which a line needs. On a narrow page the list's button is under the dots, which are closed then. */
  const goBack = useCallback(() => {
    const { cursor } = was.current;
    if (cursor === undefined || page?.returnTo(cursor) !== true) (button.current ?? box?.parentElement?.querySelector<HTMLElement>(":scope > .exo-bar > .dots"))?.focus({ preventScroll: true });
  }, [page, box]);
  const open = (isPress: boolean) => {
    // One remembered at a press is for that opening alone.
    if (!isPress && at === undefined) was.current.cursor = undefined;
    setOpened(new Date());
    void load();
  };
  const closeList = () => {
    // Before the list goes: the bar would lead the focus from it to a button of its own.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    goBack();
    setOpened(undefined);
  };
  const lookNow = (version: Version) => {
    if (at === undefined && box !== null) was.current.scrolled = (scrollerOf(box) ?? document.scrollingElement)?.scrollTop ?? 0;
    setOpened(undefined);
    setRefused(undefined);
    setAt(version);
  };
  const leave = useCallback(() => {
    setAt(undefined);
    setRefused(undefined);
    // Once the surface is seen again.
    setTimeout(goBack);
  }, [goBack]);

  useEffect(() => {
    if (atId === undefined) return;
    let left = false;
    readVersion((asked) => calls.read(asked, BACKGROUND_CONTEXT), atId).then(
      (blocks) => { if (!left) setRead({ id: atId, blocks }); },
      () => { if (!left) setRead({ id: atId, blocks: null }); },
    );
    return () => { left = true; };
  }, [calls, atId]);
  const isLooking = at !== undefined;
  // Before the page is painted: the surface stands where the person left it.
  useLayoutEffect(() => {
    if (box === null) return;
    const scroller = scrollerOf(box) ?? document.scrollingElement;
    if (isLooking) {
      scroller?.scrollTo({ top: 0 });
      bar.current?.focus({ preventScroll: true });
      return () => {
        scroller?.scrollTo({ top: was.current.scrolled });
        const line = shows.current;
        shows.current = undefined;
        if (line !== undefined) box.querySelector(`.b[data-id="${CSS.escape(line)}"]`)?.scrollIntoView({ block: "nearest" });
      };
    }
    return undefined;
  }, [isLooking, box]);
  useEffect(() => {
    if (!isLooking) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      leave();
    };
    // After the document, where an open panel of the bar takes it.
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); };
  }, [isLooking, leave]);

  const blocks = read !== undefined && read.id === atId ? read.blocks : undefined;
  const stands = useStands(isLooking ? page : undefined);
  const look = useMemo(() => (blocks && stands ? lookAt(blocks, stands) : undefined), [blocks, stands]);
  const when = at && whenOf(at.time, new Date(), zone());

  const bring = async (ref?: Ref) => {
    if (send === undefined || page === undefined || at === undefined || blocks == null || look === undefined || when === undefined || going !== undefined) return;
    const [cause, version] = [uuidv7(), at.id];
    const line = ref === undefined ? undefined : (nameOf(ref, blocks) ?? "an empty line");
    setGoing(cause);
    setRefused(undefined);
    const end = send({ cause, version, ...(ref !== undefined && { ref }) });
    const act = { isUndone: false };
    const back = page.acted({ id: cause, turned: () => { act.isUndone = !act.isUndone; }, refs: [...look.lines.map((one) => one.ref), ...look.since.flatMap(({ refs }) => refs)], saved: end.then(revisionOf) });
    const told = await end;
    const revision = revisionOf(told);
    // In one sentence, with its count.
    const stayed = revision == null || ref !== undefined ? "" : await stayedIn(calls, { id: cause, revision }, blocks);
    setGoing(undefined);
    // Taken back while its count was on its way: there is no more to say of it, or to take back.
    if (act.isUndone) return;
    const isHere = looked.current === version;
    if (revision == null) {
      if (isHere) setRefused(whyNot(told));
      else setBrought({ words: `${line === undefined ? `The version of ${when}` : `“${line}”`} was not brought back. ${whyNot(told)}` });
      return;
    }
    setBrought({ words: line === undefined ? `You brought back the version of ${when}.${stayed}` : `You brought back “${line}” from ${when}.`, back });
    if (!isHere) return;
    shows.current = ref;
    leave();
  };
  const latest = useRef(bring);
  useLayoutEffect(() => { latest.current = bring; });
  const undo = async () => {
    const now = brought;
    setBrought(undefined);
    // Refused, it is offered again; the page says why.
    if (now?.back !== undefined && !(await now.back())) setBrought((newer) => newer ?? now);
  };

  const readable = list?.versions.flatMap((one) => ("unreadable" in one ? [] : [one])) ?? [];
  const n = readable.findIndex(({ id }) => id === atId);
  const [older, newer] = n < 0 ? [] : [readable[n + 1], readable[n - 1]];
  const said = going !== undefined ? (isAgain ? "Not saved yet. It keeps trying." : "Bringing it back…") : (refused ?? (blocks === null ? NOT_READ : undefined));
  return {
    said: brought?.words,
    undo: brought?.back ? <BarButton id="undo" name="Undo"><button type="button" onClick={() => { void undo(); }}>Undo</button></BarButton> : null,
    button: (
      <VersionsList list={list} isFailed={isFailed} opened={opened} zone={zone()} at={atId ?? read?.id} button={button}
          before={() => { was.current.cursor = page?.cursor(); }}
          onOpen={open} onClose={closeList} onLeave={() => { setOpened(undefined); }} onLook={lookNow} onAgain={() => { void load(); }} />
    ),
    look: at && when !== undefined && (
      <div className="old">
        <VersionBar bar={bar} when={when} shortly={shortlyOf(at.time, zone())} said={said} about={aboutOf(look, send !== undefined)}
          onOlder={older && (() => { lookNow(older); })} onNewer={newer && (() => { lookNow(newer); })} onNow={leave}
          onBring={send && look?.isBringable ? () => { void bring(); } : undefined} isGoing={going !== undefined} />
        <h1 className="surface-name"><span>{name}</span></h1>
        {blocks && <OldSheet key={at.id} blocks={blocks} look={look} may={send === undefined ? null : going === undefined} diagram={diagram} bringBack={latest} bar={bar} />}
      </div>
    ),
    isLooking,
    changed: () => { setBrought(undefined); },
  };
}

/** The surface as it is now, each time it may have changed. */
function useStands(page: LivePage | undefined) {
  const now = useRef<ReturnType<LivePage["stands"]>>(undefined);
  const subscribe = useCallback((reader: () => void) => {
    now.current = page?.stands();
    return page?.subscribe(() => {
      now.current = page.stands();
      reader();
    }) ?? (() => undefined);
  }, [page]);
  return useSyncExternalStore(subscribe, () => (page === undefined ? undefined : now.current));
}

function OldSheet({ blocks, look, may, diagram, bringBack, bar }: { readonly bar: RefObject<HTMLElement | null>; readonly blocks: Blocks; readonly look: ReturnType<typeof lookAt> | undefined; readonly may: boolean | null; readonly diagram: Options["diagram"]; readonly bringBack: { readonly current: (ref: Ref) => Promise<void> } }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [drawing, setDrawing] = useState<VersionDrawing>();
  useEffect(() => {
    if (box === null) return;
    let opened: VersionDrawing | undefined;
    let left = false;
    // The drawing has a React root of its own, which draws at once: not while this one is at work.
    queueMicrotask(() => {
      if (left) return;
      opened = openVersion({ box, blocks, diagram, bringBack: (ref) => { void bringBack.current(ref); } });
      setDrawing(opened);
    });
    return () => {
      left = true;
      opened?.close();
    };
  }, [box, blocks, diagram, bringBack]);
  useEffect(() => {
    queueMicrotask(() => {
      if (look === undefined || drawing === undefined) return;
      const held = box?.contains(document.activeElement);
      drawing.show(look, may);
      // The button that had it is gone.
      if (held && !box?.contains(document.activeElement)) bar.current?.focus({ preventScroll: true });
    });
  }, [drawing, look, may, box, bar]);
  return <div ref={setBox} className="sheet" />;
}

/** The revision that has it; null: it was not done, or nothing was different; undefined: this page will not hear. */
function revisionOf(end: Settled): number | null | undefined {
  if (end.how !== "answered") return end.how === "refused" ? null : undefined;
  const { revision, refs } = end.answer as { readonly revision: number; readonly refs: readonly string[] };
  return refs.length === 0 ? null : revision;
}
function whyNot(end: Settled): string {
  if (end.how === "answered") return "There was nothing to bring back.";
  return (end.how === "refused" && "answer" in end ? (end.answer as { readonly say?: string }).say : undefined) ?? "This could not be saved.";
}
