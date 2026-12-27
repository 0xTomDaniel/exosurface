// The barest view of a session's live document, until the editor (#436) replaces it: each block as the official A2UI renderer
// draws it, in Exosurface's theme. Every text is bound to its shared words, and typed words go straight into them, in Pi Roam's
// own editor. What a press sends is decided on the server: the page names the button alone.
import { A2uiSurface, createComponentImplementation, MarkdownContext } from "@a2ui/react";
import { renderMarkdown } from "@a2ui/markdown-it";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { Catalog, DynamicStringSchema, MessageProcessor } from "@a2ui/web_core/v1_0";
import { BACKGROUND_CONTEXT, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, NotAvailable, TextEditor, slotOf, useAction, useCollabText, useHeld, useHost, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { bundleCatalogs } from "../roam-page-code/built/view.js";
import { type Report, SurfaceActs, SurfaceReport } from "./contract.ts";
import { type Call, type Delivery, openDelivery, type Settled, WaitingActsSlot, type Waits } from "./deliver.ts";
import { SurfaceDocument, SurfaceWords, Words } from "./document-contract.ts";
import { messages } from "./messages.ts";
import { OwnPage, PAGE } from "./own-page.tsx";

type Doc = Held<typeof SurfaceDocument, ["live"]>;
type Block = Extract<Awaited<ReturnType<Doc["plain"]["read"]>>, { ok: true }>["blocks"][number];
type Typing = Extract<ReturnType<typeof useCollabText>, { kind: "open" }>["session"];

/** What a field's editor needs of the page it is on: whose words, to be known while its typing is not yet saved, and whom to tell that a change is finished. */
interface OfPage {
  readonly session: SessionId;
  readonly typing: Set<Typing>;
  readonly onFinished: (ref: string) => void;
}
const Fields = createContext<OfPage | null>(null);

function Field({ session, typing, onFinished, block, label }: OfPage & { readonly block: string; readonly label: string }) {
  const hold = useHeld(SurfaceWords, { session, ref: block, slot: "value", page: PAGE }, []);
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
  if (text.kind !== "open") return null;
  return (
    <div
      onKeyDownCapture={(event) => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onFinished(block);
      }}
    >
      <TextEditor text={text} language="plain" label={label} />
    </div>
  );
}

/** A field of typed words, as a component of the A2UI catalog. */
const WordsField = createComponentImplementation(
  { name: "WordsField", schema: z.object({ block: z.string(), label: DynamicStringSchema }).strict() },
  ({ props }: { readonly props: { readonly block: string; readonly label?: string | undefined } }) => {
    const fields = useContext(Fields);
    const label = props.label ?? "";
    return (
      <div className="exo-words">
        <span>{label}</span>
        <div data-words={props.block}>{fields && <Field {...fields} block={props.block} label={label} />}</div>
      </div>
    );
  },
);

const CATALOG = "urn:exosurface:catalog:live:v1";
const CATALOGS = bundleCatalogs([
  new Catalog<never>(CATALOG, "1.0", [...basicCatalog.components.values(), WordsField] as never[], [...basicCatalog.functions.values()], basicCatalog.themeSchema),
]);

const path = (ref: string) => `/${ref}`;
/** Component ids are identifiers, which a ref with a "-" or a digit first is not. No two refs share one. */
const idOf = (ref: string, part: "block" | "label" = "block") => `${part}_${ref.replaceAll("_", "__").replaceAll("-", "_d")}`;
/** A block's main words as they are drawn: a heading's with the marks that make it one. */
const shown = ({ type, value }: Block, words: string) =>
  type === "text" && value["as"] === "heading" ? `${"#".repeat(Number(value["level"]))} ${words}` : words;

/** The blocks as A2UI components. A kind that this view does not draw shows its main words. */
function components(blocks: readonly Block[]): object[] {
  const under = (parent: string | null) => blocks.filter((block) => block.parent === parent).map(({ ref }) => idOf(ref));
  const drawn = blocks.flatMap(({ ref, type, value, slots }): object[] => {
    const id = idOf(ref);
    const words = { "@path": path(ref) };
    if (type === "button")
      return [
        { id, component: "Button", child: idOf(ref, "label"), variant: value["look"], action: { event: { name: "press", context: { block: ref } } } },
        { id: idOf(ref, "label"), component: "Text", text: words },
      ];
    if (type === "input" && value["holds"] === "words") return [{ id, component: "WordsField", block: ref, label: words }];
    const children = under(ref);
    const own = slots.includes("") ? [{ id: children.length === 0 ? id : idOf(ref, "label"), component: "Text", text: words }] : [];
    if (children.length === 0 && own.length > 0) return own;
    return [...own, { id, component: "Column", children: [...own.map(({ id }) => id), ...children] }];
  });
  return [{ id: "root", component: "Column", children: under(null) }, ...drawn];
}

/** Follows one block's main words and says each new state of them. */
function Follow({ session, block, onWords }: { session: SessionId; block: Block; onWords: (block: Block, words: string) => void }) {
  const hold = useHeld(SurfaceWords, { session, ref: block.ref, slot: "", page: PAGE }, []);
  const held = hold.kind === "ready" ? hold.held.plain : undefined;
  const text = useCollabText(Words, held, undefined);
  const open = text.kind === "open" ? text.session : undefined;
  useEffect(() => {
    if (open === undefined) return;
    const say = () => {
      onWords(block, open.text.toString());
    };
    say();
    return open.follow(say);
  }, [open, block, onWords]);
  return null;
}

type Acts = Held<typeof SurfaceActs>;
type PressCalls = Readonly<{
  press: Call<Readonly<{ cause: string; ref: string }>, Awaited<ReturnType<Acts["plain"]["press"]>>>;
  look: Call<Readonly<{ cause: string; ref: string; at: number }>, Awaited<ReturnType<Acts["plain"]["look"]>>>;
}>;
const NOTHING: readonly Waits[] = [];

/** Sends the page's presses and finished changes, and first what `older` pages left, while the page shows the surface. */
function useDelivery(session: SessionId, older: readonly string[], document: Doc, acts: Acts, typing: ReadonlySet<Typing>) {
  const host = useHost();
  const { plain } = acts;
  const { read } = document.plain;
  const [first] = useState(older);
  const [delivery, setDelivery] = useState<Delivery<PressCalls>>();
  useEffect(() => {
    const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
    // The words typed so far are saved first: the server offers and tells what is saved.
    const flushed = () => Promise.all([...typing].map((one) => one.flush()));
    const press: PressCalls["press"] = {
      ready: async (act) => {
        await flushed();
        return act;
      },
      // An older page's act too goes as this page's.
      send: (act, ctx) => plain.press({ ...act, page: PAGE }, ctx),
    };
    const look: PressCalls["look"] = {
      ready: async (act, ctx) => {
        await flushed();
        const now = await read(ctx);
        return now.ok ? { ...act, at: now.revision } : act;
      },
      send: ({ cause, ref, at }, ctx) => plain.look({ cause, at, finished: [ref], page: PAGE }, ctx),
    };
    setDelivery(openDelivery<PressCalls>({ page: PAGE, older: first, recordOf: (page) => slotOf(host, WaitingActsSlot, `${session}:${page}`), calls: { press, look } }, context));
    return () => { cancel(new Error("the surface is no longer shown")); };
  }, [host, session, first, plain, read, typing]);
  const waiting = useSyncExternalStore(delivery?.subscribe ?? (() => () => undefined), delivery?.waiting ?? (() => NOTHING));
  return { delivery, waiting };
}

export function SurfaceOf({ session }: { readonly session: SessionId }) {
  return <OwnPage session={session}>{(lost) => <Opened session={session} older={lost} />}</OwnPage>;
}

function Opened({ session, older }: { readonly session: SessionId; readonly older: readonly string[] }) {
  const document = useHeld(SurfaceDocument, { session }, ["live"]);
  const acts = useHeld(SurfaceActs, { session }, []);
  const report = useHeld(SurfaceReport, { session }, ["exo"]);
  for (const hold of [document, acts, report]) {
    if (hold.kind === "unavailable") return <NotAvailable />;
    if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  }
  return document.kind === "ready" && acts.kind === "ready" && report.kind === "ready" ? <Page key={session} session={session} older={older} document={document.held} acts={acts.held} report={report.held.data.exo} /> : null;
}

function Page({ session, older, document, acts, report }: { readonly session: SessionId; readonly older: readonly string[]; readonly document: Doc; readonly acts: Acts; readonly report: Report }) {
  const me = useMe();
  const { t } = useMessages(messages);
  const { revision, problem } = document.data.live;
  const reading = useAction(document);
  const pressing = useAction(acts);
  const [blocks, setBlocks] = useState<{ readonly revision: number; readonly all: readonly Block[] }>({ revision: 0, all: [] });
  const [said, setSaid] = useState<string>();
  const [typing] = useState(() => new Set<Typing>());
  const { delivery, waiting } = useDelivery(session, older, document, acts, typing);
  const press = useRef<(ref: string) => void>(() => undefined);
  const finish = useRef<(ref: string) => void>(() => undefined);
  const [onFinished] = useState(() => (ref: string) => { finish.current(ref); });
  const [pages] = useState(() => {
    const made = new MessageProcessor(CATALOGS, ({ context }) => {
      press.current(String(context["block"]));
    });
    made.processMessages([{ version: "1.0", createSurface: { surfaceId: session, catalogId: CATALOG } }]);
    return made;
  });
  const surface = pages.getSurfaces().get(session);
  const [onWords] = useState(() => (block: Block, words: string) => {
    surface?.dataModel.set(path(block.ref), shown(block, words));
  });
  const { plain } = document;
  // Its calls in a ref: the action is a new object at each start and end of a call, which must not start another read.
  const calls = useRef(reading);
  useEffect(() => {
    calls.current = reading;
  }, [reading]);
  useEffect(() => {
    void calls.current.overlap(async (ctx) => {
      const now = await plain.read(ctx);
      if (now.ok) setBlocks((last) => (last.revision > now.revision ? last : { revision: now.revision, all: now.blocks }));
    });
  }, [revision, plain]);
  useEffect(() => {
    if (surface === undefined || blocks.revision === 0) return;
    for (const { ref } of blocks.all) if (!surface.dataModel.hasPath(path(ref))) surface.dataModel.set(path(ref), "");
    pages.processMessages([{ version: "1.0", updateComponents: { surfaceId: session, components: components(blocks.all) as never[] } }]);
  }, [pages, surface, session, blocks]);
  useEffect(() => {
    press.current = (ref) => {
      const cause = uuidv7();
      if (delivery !== undefined) void pressing.run(async () => { setSaid(whyNot(await delivery.deliver("press", cause, { cause, ref }))); });
    };
    finish.current = (ref) => {
      const cause = uuidv7();
      if (delivery !== undefined) void pressing.run(async () => { setSaid(whyNot(await delivery.deliver("look", cause, { cause, ref, at: 0 }))); });
    };
  }, [pressing, delivery]);
  // How the acts of older pages end is told as if they were made here.
  const presses = useRef(pressing);
  useEffect(() => {
    if (delivery === undefined || delivery.waiting().length === 0) return;
    void presses.current.overlap(async () => { setSaid([...(await delivery.allSettled()).values()].map(whyNot).find((why) => why !== undefined)); });
  }, [delivery]);
  const wrong = problem ?? reading.error ?? pressing.error ?? said ?? (me?.kind === "person" ? failedOf(report, me.person) : undefined) ?? (waiting.some(({ kept }) => !kept) ? t("notKept") : undefined);
  return (
    <div className="exo-canvas" inert={waiting.length > 0}>
      {wrong !== undefined && <ErrorLine text={wrong} />}
      {blocks.all.filter(({ slots }) => slots.includes("")).map((block) => (
        <Follow key={block.ref} session={session} block={block} onWords={onWords} />
      ))}
      {surface && blocks.revision > 0 && (
        <section data-surface={session} className="exo-generated">
          <Fields.Provider value={{ session, typing, onFinished }}>
            <MarkdownContext.Provider value={renderMarkdown}>
              <A2uiSurface surface={surface} />
            </MarkdownContext.Provider>
          </Fields.Provider>
        </section>
      )}
    </div>
  );
}

/** Why the server did not take an act, for the person; undefined when it did. Throws the error it ended with. */
function whyNot(end: Settled): string | undefined {
  if (end.how !== "refused") return undefined;
  if ("error" in end) throw end.error;
  return (end.answer as { readonly say?: string }).say;
}

/** Why the newest failed act of `person` came to nothing. */
const failedOf = ({ causes }: Report, person: string): string | undefined =>
  causes.flatMap(({ author, state }) => (author.kind === "person" && author.person === person && typeof state !== "string" ? [state.say] : [])).at(-1);
