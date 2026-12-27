// The page of a session's surface in Pi Roam: its live document, drawn and typed in by the editor (editor/live-page.ts). This file
// joins that to Pi Roam, and sends what a person presses. What a press sends is decided on the server: the page names the button alone.
import { BACKGROUND_CONTEXT, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, NotAvailable, slotOf, useAction, useHeld, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { SurfaceActs } from "./contract.ts";
import { type Call, type Delivery, openDelivery, type Settled, WaitingActsSlot, type Waits } from "./deliver.ts";
import { SurfaceDocument } from "./document-contract.ts";
import type { Ref } from "./editor/blocks.ts";
import { KeptLetters, useKeptText, useLetters } from "./editor/kept-text.tsx";
import { type LivePage, openLivePage, type Wanted } from "./editor/live-page.ts";
import type { DiagramPlace } from "./editor/surface-drawing.tsx";
import { messages } from "./messages.ts";
import { OwnPage, type OwnPlace } from "./own-page.tsx";

type Doc = Held<typeof SurfaceDocument, ["live"]>;
type Acts = Held<typeof SurfaceActs>;

type PressCalls = Readonly<{ press: Call<Readonly<{ cause: string; ref: string }>, Awaited<ReturnType<Acts["plain"]["press"]>>> }>;
const NOTHING: readonly Waits[] = [];

/** Sends the page's presses, and first what the pages before it left. None before the page's claim is answered. */
function useDelivery(session: SessionId, { page, lost }: OwnPlace, acts: Acts, letters: RefObject<ReturnType<typeof useLetters> | null>) {
  const host = useHost();
  const { plain } = acts;
  const [delivery, setDelivery] = useState<Delivery<PressCalls>>();
  // As one word: the same pages in a new list are no reason to open it again.
  const older = lost && JSON.stringify(lost);
  useEffect(() => {
    if (older === undefined) return;
    const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
    const press: PressCalls["press"] = {
      ready: async (act) => {
        // The words typed so far are saved first: the server offers what is saved.
        await letters.current?.allSaved();
        return act;
      },
      // An older page's act too goes as this page's.
      send: (act, ctx) => plain.press({ ...act, page }, ctx),
    };
    setDelivery(openDelivery<PressCalls>({ page, older: JSON.parse(older) as string[], recordOf: (one) => slotOf(host, WaitingActsSlot, `${session}:${one}`), calls: { press } }, context));
    return () => {
      setDelivery(undefined);
      cancel(new Error("the surface is no longer this page's"));
    };
  }, [host, session, page, older, plain, letters]);
  const waiting = useSyncExternalStore(delivery?.subscribe ?? (() => () => undefined), delivery?.waiting ?? (() => NOTHING));
  return { delivery, waiting };
}

export function SurfaceOf({ session }: { readonly session: SessionId }) {
  return <OwnPage session={session}>{(place) => (place.open === false ? <NotAvailable /> : <Opened session={session} place={place} />)}</OwnPage>;
}

function Opened({ session, place }: { readonly session: SessionId; readonly place: OwnPlace }) {
  const document = useHeld(SurfaceDocument, { session }, ["live"]);
  const acts = useHeld(SurfaceActs, { session }, []);
  for (const hold of [document, acts]) {
    if (hold.kind === "unavailable") return <NotAvailable />;
    if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  }
  return document.kind === "ready" && acts.kind === "ready" ? <Page session={session} place={place} document={document.held} acts={acts.held} /> : null;
}

/** A component's calls for an effect: they are a new object whenever one starts or ends, which must not run the effect again. */
function useLatest<T>(now: T) {
  const latest = useRef(now);
  useLayoutEffect(() => {
    latest.current = now;
  }, [now]);
  return latest;
}

/** Holds one text open for the page, through the letters this device keeps. It draws nothing. */
function OpenText({ on, block, slot }: { readonly on: LivePage; readonly block: Ref; readonly slot: string }) {
  const text = useKeptText(block, slot);
  const open = text.kind === "open" ? text.session : undefined;
  const typed = useLatest(text);
  useLayoutEffect(() => {
    if (open === undefined) return;
    const held = on.opened(block, slot, {
      now: () => open.text.toString(),
      edit: (from, to, words) => { if (typed.current.kind === "open") typed.current.edit(from, to, words); },
    });
    const stop = open.follow(() => { held.changed(); });
    return () => {
      stop();
      held.closed();
    };
  }, [on, open, block, slot, typed]);
  return null;
}
/** Gives the page's delivery the letters of the page's own claim. */
function Letters({ into }: { readonly into: RefObject<ReturnType<typeof useLetters> | null> }) {
  const letters = useLetters();
  useLayoutEffect(() => {
    into.current = letters;
  }, [into, letters]);
  return null;
}

function Page({ session, place, document, acts }: { readonly session: SessionId; readonly place: OwnPlace; readonly document: Doc; readonly acts: Acts }) {
  const { t } = useMessages(messages);
  const { live } = document.data;
  const reading = useAction(document);
  const pressing = useAction(acts);
  const [said, setSaid] = useState<string>();
  const letters = useRef<ReturnType<typeof useLetters>>(null);
  const { delivery, waiting } = useDelivery(session, place, acts, letters);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState<LivePage>();
  const [wanted, setWanted] = useState<readonly Wanted[]>([]);
  const [diagrams, setDiagrams] = useState<ReadonlyMap<string, DiagramPlace>>(new Map());
  const press = useLatest((ref: Ref) => {
    const cause = uuidv7();
    if (delivery !== undefined) void pressing.run(async () => { setSaid(whyNot(await delivery.deliver("press", cause, { cause, ref }))); });
  });
  const ask = useLatest(async (since: number) => {
    const told = await reading.overlap(async (ctx) => (since === 0 ? document.plain.read(ctx) : document.plain.changes({ since }, ctx)));
    if (told.kind !== "done" || !told.value.ok) return undefined;
    return { order: null, ...told.value };
  });
  useEffect(() => {
    if (box === null) return;
    let opened: LivePage | undefined;
    let left = false;
    // The drawing has a React root of its own, which draws at once: not while this one is at work.
    queueMicrotask(() => {
      if (left) return;
      opened = openLivePage({
        box, pressed: (ref) => { press.current(ref); }, wanted: setWanted, ask: (since) => ask.current(since),
        diagram: (id, to) => {
          setDiagrams((was) => new Map(to === null ? [...was].filter(([one]) => one !== id) : [...was, [id, to]]));
        },
      });
      setPage(opened);
    });
    return () => {
      left = true;
      opened?.close();
    };
  }, [box, press, ask]);
  useEffect(() => {
    queueMicrotask(() => { page?.follow(live); });
  }, [page, live]);
  const mayType = place.open === true && live.mayEdit === true;
  useEffect(() => {
    queueMicrotask(() => { page?.allow(mayType); });
  }, [page, mayType]);
  // How the acts of older pages end is told as if they were made here.
  const telling = useLatest(pressing);
  useEffect(() => {
    if (delivery === undefined || delivery.waiting().length === 0) return;
    void telling.current.overlap(async () => { setSaid([...(await delivery.allSettled()).values()].map(whyNot).find((why) => why !== undefined)); });
  }, [delivery, telling]);
  const wrong = live.problem ?? reading.error ?? pressing.error ?? said ?? (waiting.some(({ kept }) => !kept) ? t("notKept") : undefined);
  return (
    <div className="exo-editor">
      {wrong !== undefined && <ErrorLine text={wrong} />}
      <div ref={setBox} className="sheet" />
      {/* Drawn from here: Pi Roam's diagram engine comes through its own React tree, which the drawing's root is not in. */}
      {[...diagrams].map(([id, { place: into, source }]) => createPortal(<Markdown text={fenced(source)} />, into, id))}
      <KeptLetters session={session} page={place.page} older={place.lost}>
        <Letters into={letters} />
        {page && wanted.flatMap(({ ref, slots }) => slots.map((slot) => <OpenText key={`${ref} ${slot}`} on={page} block={ref} slot={slot} />))}
      </KeptLetters>
    </div>
  );
}

/** A Mermaid source as a block of Markdown, whatever backticks it holds. */
function fenced(source: string): string {
  const fence = "`".repeat(Math.max(3, ...[...source.matchAll(/`+/g)].map(([run]) => run.length + 1)));
  return `${fence}mermaid\n${source}\n${fence}`;
}

/** Why the server did not take an act, for the person; undefined when it did. Throws the error it ended with. */
function whyNot(end: Settled): string | undefined {
  if (end.how !== "refused") return undefined;
  if ("error" in end) throw end.error;
  return (end.answer as { readonly say?: string }).say;
}
