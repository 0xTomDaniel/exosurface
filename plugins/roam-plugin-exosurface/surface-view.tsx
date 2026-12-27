// The page of a session's surface in Pi Roam: its live document, drawn by the editor's drawing module (editor/). This file joins
// the two, and sends what a person presses. What a press sends is decided on the server: the page names the button alone.
import { BACKGROUND_CONTEXT, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, NotAvailable, slotOf, TextEditor, useAction, useCollabText, useHeld, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { SurfaceActs } from "./contract.ts";
import { type Call, type Delivery, openDelivery, type Settled, WaitingActsSlot, type Waits } from "./deliver.ts";
import { SurfaceDocument, SurfaceWords, Words } from "./document-contract.ts";
import type { Ref } from "./editor/blocks.ts";
import { openDrawing, type SurfaceDrawing } from "./editor/surface-drawing.tsx";
import type { SurfaceBlock } from "./editor/surface-page.ts";
import { messages } from "./messages.ts";
import { OwnPage, type OwnPlace } from "./own-page.tsx";

type Doc = Held<typeof SurfaceDocument, ["live"]>;
type Acts = Held<typeof SurfaceActs>;
type Block = Extract<Awaited<ReturnType<Doc["plain"]["read"]>>, { ok: true }>["blocks"][number];
type Typing = Extract<ReturnType<typeof useCollabText>, { kind: "open" }>["session"];

/** The editor of a field of typed words: Pi Roam's own, on the field's shared text. Until that is open the field shows what was `read`. */
function Field({ session, page, typing, block, label, read }: { session: SessionId; page: string; typing: Set<Typing>; block: Ref; label: string; read: string }) {
  const hold = useHeld(SurfaceWords, { session, ref: block, slot: "value", page }, []);
  const held = hold.kind === "ready" ? hold.held.plain : undefined;
  const text = useCollabText(Words, held, held);
  const open = text.kind === "open" ? text.session : undefined;
  useEffect(() => {
    if (open === undefined) return;
    typing.add(open);
    return () => {
      typing.delete(open);
    };
  }, [open, typing]);
  return text.kind === "open" ? <TextEditor text={text} language="plain" label={label} /> : <span>{read}</span>;
}

type PressCalls = Readonly<{ press: Call<Readonly<{ cause: string; ref: string }>, Awaited<ReturnType<Acts["plain"]["press"]>>> }>;
const NOTHING: readonly Waits[] = [];

/** Sends the page's presses, and first what the pages before it left. None before the page's claim is answered. */
function useDelivery(session: SessionId, { page, lost }: OwnPlace, acts: Acts, typing: ReadonlySet<Typing>) {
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
        await Promise.all([...typing].map((one) => one.flush()));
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
  }, [host, session, page, older, plain, typing]);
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
  useEffect(() => {
    latest.current = now;
  }, [now]);
  return latest;
}

/** The page as last read. */
interface Read {
  readonly revision: number;
  readonly blocks: readonly Block[];
}
/** Draws what was read, on the element it gives for the page's own ref. */
function useDrawing(pressed: (button: Ref) => void) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [fields, setFields] = useState<ReadonlyMap<Ref, HTMLElement>>(new Map());
  const [read, setRead] = useState<Read>({ revision: 0, blocks: [] });
  const [drawing, setDrawing] = useState<SurfaceDrawing>();
  const press = useLatest(pressed);
  const now = useRef(new Map<Ref, Block>());
  useEffect(() => {
    if (box === null) return;
    let opened: SurfaceDrawing | undefined;
    let left = false;
    // The drawing has a React root of its own, which draws at once: not while this one is at work.
    queueMicrotask(() => {
      if (left) return;
      opened = openDrawing({
        box,
        words: (ref, slot) => now.current.get(ref)?.words[slot] ?? "",
        framed: () => undefined,
        picked: () => undefined,
        pressed: (button) => { press.current(button); },
        field: (ref, place) => {
          setFields((had) => new Map([...had].filter(([one]) => one !== ref).concat(place ? [[ref, place]] : [])));
        },
      });
      opened.allow(false);
      setDrawing(opened);
    });
    return () => {
      left = true;
      opened?.close();
    };
  }, [box, press]);
  useEffect(() => {
    if (drawing === undefined || read.revision === 0) return;
    now.current = new Map(read.blocks.map((block) => [block.ref, block]));
    const blocks = read.blocks.map((block) => ({ ...block, text: block.slots.includes("") }));
    queueMicrotask(() => {
      // Cast: the server lets no block in that does not fit its kind.
      drawing.show(blocks as unknown as readonly SurfaceBlock[]);
    });
  }, [drawing, read]);
  const [show] = useState(() => (next: Read) => { setRead((last) => (last.revision > next.revision ? last : next)); });
  return { setBox, fields, show, read };
}

function Page({ session, place, document, acts }: { readonly session: SessionId; readonly place: OwnPlace; readonly document: Doc; readonly acts: Acts }) {
  const { t } = useMessages(messages);
  const { revision, problem } = document.data.live;
  const reading = useAction(document);
  const pressing = useAction(acts);
  const [said, setSaid] = useState<string>();
  const [typing] = useState(() => new Set<Typing>());
  const { delivery, waiting } = useDelivery(session, place, acts, typing);
  const { setBox, fields, show, read } = useDrawing((ref) => {
    const cause = uuidv7();
    if (delivery !== undefined) void pressing.run(async () => { setSaid(whyNot(await delivery.deliver("press", cause, { cause, ref }))); });
  });
  const { plain } = document;
  const reader = useLatest(reading);
  useEffect(() => {
    void reader.current.overlap(async (ctx) => {
      const now = await plain.read(ctx);
      if (now.ok) show(now);
    });
  }, [revision, plain, reader, show]);
  // How the acts of older pages end is told as if they were made here.
  const telling = useLatest(pressing);
  useEffect(() => {
    if (delivery === undefined || delivery.waiting().length === 0) return;
    void telling.current.overlap(async () => { setSaid([...(await delivery.allSettled()).values()].map(whyNot).find((why) => why !== undefined)); });
  }, [delivery, telling]);
  const wrong = problem ?? reading.error ?? pressing.error ?? said ?? (waiting.some(({ kept }) => !kept) ? t("notKept") : undefined);
  return (
    <div className="exo-editor" data-revision={read.revision} inert={delivery === undefined || waiting.length > 0}>
      {wrong !== undefined && <ErrorLine text={wrong} />}
      <div ref={setBox} className="sheet" />
      {[...fields].map(([ref, field]) => {
        const words = read.blocks.find((block) => block.ref === ref)?.words;
        return createPortal(<Field session={session} page={place.page} typing={typing} block={ref} label={words?.[""] ?? ""} read={words?.["value"] ?? ""} />, field, ref);
      })}
    </div>
  );
}

/** Why the server did not take an act, for the person; undefined when it did. Throws the error it ended with. */
function whyNot(end: Settled): string | undefined {
  if (end.how !== "refused") return undefined;
  if ("error" in end) throw end.error;
  return (end.answer as { readonly say?: string }).say;
}
