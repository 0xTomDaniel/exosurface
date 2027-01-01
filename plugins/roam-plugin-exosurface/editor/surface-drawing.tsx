// The surface on the page, drawn by one official A2uiSurface. A2UI's surface says which blocks there are, their order and
// what is in them; the views below fill each block's frame, and after every draw the frames are put in A2UI's order.
//
// A frame is a lasting element that React does not hold, so a line someone types in is not taken out when others change
// the page: the others move around it. React holds what is in a frame's drawing area, `viz`.
import { A2uiSurface, MarkdownContext, type ReactCatalogComponent, useA2uiSurface } from "@a2ui/react";
import { renderMarkdown } from "@a2ui/markdown-it";
import type { A2uiWebComponentElement } from "@a2ui/web_core/universal";
import { MessageProcessor, STRICT_VALIDATION, type SurfaceModel } from "@a2ui/web_core/v1_0";
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { exoCatalog, type ViewProps } from "../../roam-page-code/built/view.js";
import type { Ref } from "./blocks.ts";
import { AmountRow, BarRows, fillRow, formOf, inCells, rowed, type RowForm, rowIn, type RowNow, type RowParts, RowsOf, Steps, TableRows, tagOf, underRow } from "./rows.tsx";
import { Look } from "./look.tsx";
import { showLetters, showLook } from "./marked-lines.ts";
import { withoutMarks } from "./word-marks.ts";
import { Bars, type ChartProps, Diagram, rounded, SketchedLine, type TableProps, TableView } from "./drawings.tsx";
import { changesOf, extended, idOf, messagesOf, pageOf, pathOf, refOf, type SurfaceBlock, type SurfacePage, type Words } from "./surface-page.ts";

/** What a block's line shows, as its view was handed it. */
interface Line {
  readonly type: string;
  readonly words: string;
  /** A callout's, above its words. */
  readonly title?: string;
  readonly tone?: string;
  readonly done?: boolean;
  readonly when?: string;
  readonly amount?: { readonly value: number; readonly unit: string; readonly as?: string };
  /** Of a step or a row. */
  readonly row?: RowNow;
}
/** The parts of a block's line. A field with `dirty` set holds typing that is not taken yet, and is left alone. */
interface Parts {
  readonly ln: HTMLElement;
  readonly title: HTMLElement;
  /** The words, which a person edits. */
  readonly t: HTMLElement;
  readonly dot: HTMLElement;
  readonly ck: HTMLInputElement;
  readonly when: HTMLInputElement & { dirty?: boolean };
  readonly track: HTMLElement;
  readonly val: HTMLInputElement & { dirty?: boolean };
  readonly rule: HTMLElement;
  /** The drawing area. */
  readonly viz: HTMLElement;
}
/** A block's element: `p` are its parts, which a row of columns and a column without a title have not; `row` those of a step or a table's row beside them; `head` the line of a column's title, whose parts the column has. */
type Frame = HTMLElement & { p?: Parts; layout?: "cols" | "col"; head?: Frame; row?: RowParts; line?: Line; drawnAs?: string; locked?: boolean };

/** An element of the page's own among the blocks: beside a block, or in a column (null: the page) that holds none. */
export type Beside = { readonly element: HTMLElement } & ({ readonly before: Ref } | { /** Right under this step or row, where that is drawn. */ readonly under?: Ref; readonly after: Ref } | { readonly in: Ref | null });

export interface DrawingOptions {
  /** Holds the blocks, and nothing else but what `show` is given beside them. */
  readonly box: HTMLElement;
  /** The words as they are now. */
  readonly words: Words;
  /** A block's new frame, for what the page itself adds to it. */
  readonly framed: (ref: Ref, frame: Frame) => void;
  readonly picked: (choice: Ref, option: Ref) => void;
  /** Draws so that the line a person is in, or reads, stays where it is. */
  readonly steadily?: (draw: () => void) => void;
  /** A person moved the slider to there. */
  readonly moved?: (slider: Ref, to: number) => void;
  /** A person pressed the button, which shows that it was taken until this ends. */
  readonly pressed?: (button: Ref) => Promise<void>;
  /** Where the page itself puts the editor of a field of typed words; null: that place is gone. Without it Exo's own field stands there. */
  readonly field?: (ref: Ref, place: HTMLElement | null) => void;
  /** Where the page itself draws a diagram that is not steps in lanes, one `id` a place; null: that place is gone. Without it its source stands there. */
  readonly diagram?: (id: string, to: DiagramPlace | null) => void;
}
export interface DiagramPlace {
  readonly place: HTMLElement;
  /** In Mermaid. */
  readonly source: string;
}
export interface SurfaceDrawing {
  /** The frames that stand on the page, those inside a kind of Exo's too. */
  readonly frames: ReadonlyMap<Ref, Frame>;
  /** Draws these blocks, in reading order. A2UI is sent only what changed. */
  show(blocks: readonly SurfaceBlock[], beside?: readonly Beside[]): void;
  /** The words of one slot changed, and nothing else. */
  reworded(ref: Ref, slot: string): void;
  /**
   * What of the page can be changed; a button is pressed all the same. At first all of it. `slot`: of a row's cell.
   * `only`: `line` says something else of that block alone. Any other of which it does stays as it was, open to letters that go nowhere or shut, until a
   * call names it or none. When `values` changed all follow, whatever `only` is.
   */
  allow(changes: { readonly line: (ref: Ref, slot?: string) => boolean; readonly values: boolean }, only?: Ref): void;
  close(): void;
}

// ---------- the views ----------

/** What the views need of the drawing they are in. */
interface Inside {
  readonly frameOf: (ref: Ref, layout?: "cols" | "col", form?: RowForm) => Frame;
  readonly picked: DrawingOptions["picked"];
  readonly moved: NonNullable<DrawingOptions["moved"]>;
  readonly field: DrawingOptions["field"];
  readonly diagram: DrawingOptions["diagram"];
  readonly mayChange: boolean;
  /** Keeps the frame of a line inside a kind of Exo's, whose place React has, until what it gives back is called. */
  readonly hold: (frame: Frame) => () => void;
  /** Makes such a frame show its line. */
  readonly settle: (frame: Frame) => void;
}
const Drawing = createContext<Inside | null>(null);
/** The frame whose line a view fills; null inside a drawing, where nothing has a frame. */
const Filled = createContext<Frame | null>(null);
/** Whether that frame is a bullet's: in a list. */
const Bullet = createContext(false);
/** What the blocks inside a view are to the page; null: part of a drawing. */
const Holds = createContext<"blocks" | "columns" | "bullets" | null>("blocks");
/** Inside a choice: what is picked, and the options' words. */
interface Choice {
  readonly picked: readonly string[];
  readonly options: readonly { readonly label: string; readonly value: string }[];
  readonly chips: boolean;
}
const Chosen = createContext<{ readonly ref: Ref; readonly choice: Choice } | null>(null);
const Choosing = createContext<(choice: Choice) => void>(() => undefined);

const OWN_LINE = new Set(["Text", "Callout", "Divider", "CheckBox", "TextField", "Slider"]);

function useDrawing(): Inside {
  const drawing = useContext(Drawing);
  if (drawing === null) throw new Error("a view of the surface editor is outside its drawing");
  return drawing;
}
/** Says what the line of the frame around this view shows. */
function useLine(line: Partial<Line>): void {
  const frame = useContext(Filled);
  useLayoutEffect(() => {
    if (frame) frame.line = { type: "view", words: "", ...frame.line, ...line };
  });
}

/** One block of the page. */
function Block({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  const { frameOf } = useDrawing();
  const surface = useA2uiSurface();
  const holds = useContext(Holds);
  const ref = refOf(id);
  const type = surface?.componentsModel.get(id)?.type ?? "";
  if (type === "List") return <Holds.Provider value="bullets">{children}</Holds.Provider>;
  if (ref === undefined) return null; // A column's title: a line that the column's frame has.
  if (type === "Row") {
    frameOf(ref, "cols");
    return <Holds.Provider value="columns">{children}</Holds.Provider>;
  }
  if (holds === "columns") {
    frameOf(ref, "col");
    return <Holds.Provider value="blocks">{children}</Holds.Provider>;
  }
  const frame = frameOf(ref);
  return (
    <Filled.Provider value={frame}>
      <Bullet.Provider value={holds === "bullets"}>
        <Holds.Provider value={null}>
          {frame.p && createPortal(OWN_LINE.has(type) || type === "Column" ? children : <Other kind={type}>{children}</Other>, frame.p.viz)}
        </Holds.Provider>
      </Bullet.Provider>
    </Filled.Provider>
  );
}
/** Inside a kind today's page has no look for, where all is Exo's own. */
const InExos = createContext(false);
/** Inside a group that is an example: nothing there is real, or can be set. */
const InExample = createContext(false);
/** A line inside a drawing, in the frame it has outside one; or a step or a row, in the frame its drawing makes for it. */
function InnerLine({ id, children, as: Place = "div", className, row }: { readonly id: string; readonly children?: ReactNode; readonly as?: "tbody" | "li" | "div"; readonly className?: string | undefined; readonly row?: { readonly form: RowForm; readonly now: RowNow } }) {
  const { frameOf, hold, settle } = useDrawing();
  const place = useRef<HTMLElement>(null);
  const frame = frameOf(refOf(id) ?? "", undefined, row?.form);
  useLayoutEffect(() => {
    place.current?.replaceChildren(frame);
    return hold(frame);
  }, [frame, hold]);
  // Its view has said by now what it shows.
  useLayoutEffect(() => {
    if (row) frame.line = { type: "row", words: "", row: row.now };
    settle(frame);
  });
  return <Place ref={(element: HTMLElement | null) => { place.current = element; }} className={className}><Filled.Provider value={frame}>{frame.p && createPortal(children, frame.p.viz)}</Filled.Provider></Place>;
}
/** A view whose block can be set in its line, also where the block has no frame of its own; `Sample` in an example. */
function settable<Props>(View: (held: ViewProps<Props>) => ReactNode, Sample: (held: ViewProps<Props>) => ReactNode): (held: ViewProps<Props>) => ReactNode {
  return function Settable(held) {
    const [filled, example] = [useContext(Filled), useContext(InExample)];
    if (filled) return <View {...held} />;
    return example ? <Sample {...held} /> : <InnerLine id={held.id}><View {...held} /></InnerLine>;
  };
}
/** Today's look of a component, but inside a kind of Exo's: there a line of words is written in its frame, as outside, and the rest is Exo's own. */
function lineOr<Props>(Today: (held: ViewProps<Props>) => ReactNode, isLine: (held: ViewProps<Props>, bullet: boolean) => boolean): (held: ViewProps<Props>) => ReactNode {
  const Other = todays(Today);
  return function LineOr(held) {
    const [filled, inExos, example, bullet] = [useContext(Filled), useContext(InExos), useContext(InExample), useContext(Bullet)];
    return !filled && inExos && !example && isLine(held, bullet) ? <InnerLine id={held.id}><Today {...held} /></InnerLine> : <Other {...held} />;
  };
}
/** A text that is a block's own line: not a caption, a title or a button's words. */
const isLineOfText = ({ id, props: { variant } }: TextHeld, bullet: boolean) => {
  const ref = refOf(id) ?? "";
  return id === idOf(ref) ? variant !== "caption" : bullet && id === idOf(ref, "title");
};
/** A kind today's page has no look for: Exo's or A2UI's own view, in Exo's theme, which shows its words too. */
function Other({ kind, children }: { readonly kind: string; readonly children: ReactNode }) {
  useLine({ type: "own" });
  return (
    <div className="exo-canvas" data-kind={kind}>
      <Filled.Provider value={null}><InExos.Provider value={true}>{children}</InExos.Provider></Filled.Provider>
    </div>
  );
}
/** Today's look of a component, but inside a kind of Exo's. */
function todays<Props>(Today: (held: ViewProps<Props>) => ReactNode): (held: ViewProps<Props>) => ReactNode {
  return function Todays(held) {
    return useContext(InExos) && held.exo ? held.exo : <Today {...held} />;
  };
}

type Held = ViewProps<object>;
const childrenOf = (surface: SurfaceModel<ReactCatalogComponent>, id: string): readonly string[] => {
  const children: unknown = surface.componentsModel.get(id)?.properties["children"];
  return Array.isArray(children) ? (children as readonly string[]) : [];
};
/** The components a view holds, by the ids they have in the page: those in its props are the renderer's own. */
function useChildren({ id }: Held): readonly string[] {
  const surface = useA2uiSurface();
  return surface ? childrenOf(surface, id) : [];
}
function Blocks(held: Held) {
  const { buildChild } = held;
  return useChildren(held).map((id) => <Block key={id} id={id}>{buildChild(id)}</Block>);
}

function ListView(held: Held) {
  const holds = useContext(Holds);
  const inExos = useContext(InExos);
  const ids = useChildren(held);
  if (holds !== null) return <Blocks {...held} />;
  return <Bullet.Provider value={inExos}>{ids.map((id) => held.buildChild(id))}</Bullet.Provider>;
}
function RowView(held: Held) {
  const holds = useContext(Holds);
  const ids = useChildren(held);
  return holds === null ? <div className="panes">{ids.map((id) => held.buildChild(id))}</div> : <Blocks {...held} />;
}
function ColumnView(held: Held) {
  const example = extended(held.metadata, "exosurface_example") === true;
  const column = <PlainColumn {...held} />;
  return example ? <InExample.Provider value={true}>{column}</InExample.Provider> : column;
}
function PlainColumn(held: Held) {
  const holds = useContext(Holds);
  const filled = useContext(Filled);
  const chosen = useContext(Chosen);
  const inExos = useContext(InExos);
  const example = useContext(InExample);
  const ids = useChildren(held);
  const { id } = held;
  const ref = refOf(id);
  if (holds !== null) return <Blocks {...held} />;
  if (filled) return <Drawn {...held} />;
  if (chosen?.choice.options.some(({ value }) => value === ref)) return <Option {...held} />;
  // A choice looks the same wherever it stands.
  if (ref !== undefined && ids[0] === idOf(ref, "pick")) return <InExos.Provider value={false}>{inExos && !example ? <InnerLine id={id}><Drawn {...held} /></InnerLine> : <Drawn {...held} />}</InExos.Provider>;
  if (ref !== undefined && ids[0] === idOf(ref, "title") && inExos && !example) return <InnerLine id={id}><Drawn {...held} /></InnerLine>;
  if (inExos) {
    const [first, ...rest] = ids;
    return <div className="stack">{first !== undefined && held.buildChild(first)}<Bullet.Provider value={false}>{rest.map((one) => held.buildChild(one))}</Bullet.Provider></div>;
  }
  return <Pane {...held} />;
}
/** A block with a drawing under its line: the first child holds the line's words. */
function Drawn(held: Held) {
  const [first, ...rest] = useChildren(held);
  const bullet = useContext(Bullet);
  const exos = useContext(InExos);
  const [choice, setChoice] = useState<Choice>({ picked: [], options: [], chips: false });
  const ref = refOf(held.id) ?? "";
  useLine({ type: bullet ? "bullet" : "view" });
  // What stands in a bullet is no part of a drawing: each is a block in a frame of its own, as in a card.
  if (bullet)
    return (
      <>
        {first !== undefined && held.buildChild(first)}
        <div className="exo-canvas held"><Filled.Provider value={null}><Bullet.Provider value={false}><InExos.Provider value={true}>{rest.map((id) => held.buildChild(id))}</InExos.Provider></Bullet.Provider></Filled.Provider></div>
      </>
    );
  const inside = rest.map((id) => <Whole key={id} id={id}>{held.buildChild(id)}</Whole>);
  const picks = first === idOf(ref, "pick");
  return (
    <>
      <Choosing.Provider value={setChoice}>{first !== undefined && held.buildChild(first)}</Choosing.Provider>
      <Filled.Provider value={null}>
        {picks ? <Chosen.Provider value={{ ref, choice }}><div className={choice.chips ? "chips" : "panes"}>{inside}</div></Chosen.Provider> : <RowsOf metadata={held.metadata} exos={exos} draw={({ ref: one, form, now }, as, className) => <InnerLine key={one} id={idOf(one)} as={as} className={className} row={{ form, now }} />}>{inside}</RowsOf>}
      </Filled.Provider>
    </>
  );
}
const TODAYS = new Set([...OWN_LINE, "Column", "Row", "List", "Table", "Chart"]);
/** A part of a drawing; in Exo's theme where today's page has no look for it. */
function Whole({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  const type = useA2uiSurface()?.componentsModel.get(id)?.type ?? "";
  return TODAYS.has(type) ? children : <div className="exo-canvas">{children}</div>;
}
/** A group inside a drawing: columns of panes as they are, else one pane. */
function Pane(held: Held) {
  const surface = useA2uiSurface();
  const [title, ...ids] = useChildren(held);
  const type = (id: string) => surface?.componentsModel.get(id)?.type;
  const isNote = (id: string) => surface?.componentsModel.get(id)?.properties["variant"] === "caption";
  const heading = title !== undefined && held.buildChild(title);
  if (ids.some((id) => ["Row", "Table", "Chart"].includes(type(id) ?? "")) || ids[0]?.startsWith("source_"))
    return <>{heading}{ids.map((id) => <Whole key={id} id={id}>{held.buildChild(id)}</Whole>)}</>;
  return (
    <div className="pane">
      {heading}
      <div className="sk">{ids.filter((id) => !isNote(id)).map((id) => held.buildChild(id))}</div>
      {ids.filter(isNote).map((id) => held.buildChild(id))}
    </div>
  );
}
/** An option of a choice, with what it holds and the button that picks it. */
function Option(held: Held) {
  const { picked, mayChange } = useDrawing();
  const chosen = useContext(Chosen);
  const example = useContext(InExample);
  const ids = useChildren(held);
  const own = refOf(held.id) ?? "";
  if (chosen === null) return null;
  const { ref, choice } = chosen;
  const label = choice.options.find(({ value }) => value === own)?.label ?? "";
  const on = choice.picked.includes(own);
  const pick = { "aria-label": `${on ? "Picked: " : "Pick: "}${withoutMarks(label)}`, "aria-pressed": on, disabled: !mayChange, onClick: () => { picked(ref, own); } };
  // An option that holds more than its words has the room for it.
  if (choice.chips && ids.length === 0) return example ? <span className="chip"><Look words={label} /></span> : <button type="button" className={`chip pick${on ? " main" : ""}`} {...pick}><Look words={label} /></button>;
  return (
    <div className={`pane${on ? " sel" : choice.picked.length > 0 ? " unsel" : ""}`}>
      <h4><Look words={label} /></h4>
      <Chosen.Provider value={null}>{ids.map((id) => held.buildChild(id))}</Chosen.Provider>
      {!example && <button type="button" className={`pick${on ? " main" : ""}`} {...pick}>
        {on ? "Picked" : "Pick this"}
      </button>}
    </div>
  );
}
function ChoicePickerView({ props: { label = "", options, value, displayStyle } }: ViewProps<{ readonly label?: string; readonly displayStyle?: string; readonly options: Choice["options"]; readonly value: readonly string[] }>) {
  const choosing = useContext(Choosing);
  const choice = JSON.stringify({ picked: value, options: options.map((one) => ({ label: one.label, value: one.value })), chips: displayStyle === "chips" } satisfies Choice);
  useLine({ words: label });
  useLayoutEffect(() => {
    choosing(JSON.parse(choice) as Choice);
  }, [choosing, choice]);
  return useContext(Filled) || label === "" ? null : <h4><Look words={label} /></h4>;
}

type TextHeld = ViewProps<{ readonly text?: string; readonly variant?: string }>;
function TextView({ props: { text = "", variant }, id, metadata }: TextHeld) {
  const filled = useContext(Filled);
  const bullet = useContext(Bullet);
  const level = extended(metadata, "exosurface_heading");
  const type = typeof level === "number" ? `h${String(level)}` : bullet ? "bullet" : variant === "caption" ? "small" : "text";
  useLine(id.startsWith("title_") ? { words: text, ...(bullet && { type }) } : { type, words: text });
  if (filled) return null;
  const sketched = extended(metadata, "exosurface_sketched") as { readonly line: string; readonly width: number } | undefined;
  if (sketched) return <SketchedLine {...sketched} words={text} />;
  if (id.startsWith("title_")) return text === "" ? null : <h4><Look words={text} /></h4>;
  if (id.startsWith("source_")) return <Diagram source={text} other={<OtherDiagram id={id} source={text} />} />;
  return variant === "caption" ? <div className="note"><Look words={text} /></div> : <div data-heading={typeof level === "number" ? refOf(id) : undefined}><Look words={text} /></div>;
}
/** A diagram the page draws, where it does. */
function OtherDiagram({ id, source }: { readonly id: string; readonly source: string }) {
  const place = useRef<HTMLDivElement>(null);
  const { diagram } = useDrawing();
  useLayoutEffect(() => {
    if (place.current) diagram?.(id, { place: place.current, source });
  }, [id, source, diagram]);
  useLayoutEffect(() => () => { diagram?.(id, null); }, [id, diagram]);
  return diagram ? <div ref={place} /> : <pre>{source}</pre>;
}
function CalloutView({ props: { text = "", title = "", tone = "note" } }: ViewProps<{ readonly text?: string; readonly title?: string; readonly tone?: string }>) {
  useLine({ type: "callout", words: text, title, tone });
  return useContext(Filled) ? null : <div className="put">{title && <h4><Look words={title} /></h4>}<Look words={text} /></div>;
}
function DividerView() {
  useLine({ type: "divider", words: "" });
  return useContext(Filled) ? null : <div className="fold1" />;
}
type CheckBoxHeld = ViewProps<{ readonly label?: string; readonly value?: boolean }>;
function CheckBoxView({ props: { label = "", value = false } }: CheckBoxHeld) {
  useLine({ type: "todo", words: label, done: value });
  return null;
}
const SampleCheckBox = ({ props: { label = "", value = false } }: CheckBoxHeld) => <div>{value && "✓ "}<Look words={label} /></div>;
/** The place of a field's editor. */
function TypedField({ of, field }: { readonly of: Ref; readonly field: NonNullable<DrawingOptions["field"]> }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    field(of, place.current);
    return () => { field(of, null); };
  }, [of, field]);
  return <div className="exo-canvas exo-words"><div data-words={of} ref={place} /></div>;
}
type FieldHeld = ViewProps<{ readonly label?: string; readonly value?: string | number }>;
const numberOf = ({ metadata }: FieldHeld) => extended(metadata, "exosurface_number") as { readonly unit: string; readonly as?: string; readonly unset?: true } | undefined;
const isTime = ({ metadata }: FieldHeld) => extended(metadata, "exosurface_time") === true;
/** A value that is only to be read. */
function ReadValue(held: FieldHeld) {
  const { props: { label = "", value = "" } } = held;
  const number = numberOf(held);
  const shown = number?.unset ? "" : number && value !== "" ? money({ ...number, value: Number(value) }) : String(value);
  return <div className="read"><span className="note"><Look words={label} /></span> <span>{shown}</span></div>;
}
function ValueView(held: FieldHeld) {
  const { props: { label = "", value = "" } } = held;
  const number = numberOf(held);
  useLine({ words: label, ...(number ? { type: "amount", amount: { ...number, value: Number(value) } } : { type: "time", when: String(value) }) });
  return null;
}
function WordsView(held: FieldHeld) {
  const { props: { label = "", value = "" }, id, exo } = held;
  useLine({ type: "view", words: label });
  const { field } = useDrawing();
  const ref = refOf(id);
  if (field && ref !== undefined) return <TypedField of={ref} field={field} />;
  return exo ? <div className="exo-canvas">{exo}</div> : <div><Look words={label} />{` ${String(value)}`}</div>;
}
const TextFieldView = settable((held: FieldHeld) => (numberOf(held) || isTime(held) ? <ValueView {...held} /> : <WordsView {...held} />), ReadValue);
type SliderHeld = ViewProps<{ readonly label?: string; readonly value?: number; readonly min?: number; readonly max: number }>;
/** A slider follows the hand; where the person leaves it is what they set: once a move, by the mouse, a finger or a key held down. */
function SliderView(held: SliderHeld) {
  const { props: { label = "", value = 0, min = 0, max }, id } = held;
  const { mayChange, moved } = useDrawing();
  const [hand, setHand] = useState<number>();
  const input = useRef<HTMLInputElement>(null);
  const byKey = useRef(false);
  const { unit, as, unset } = numberOf(held) ?? { unit: "" };
  const said = hand !== undefined ? money({ value: hand, unit }) : unset ? "" : money({ value, unit, ...(as !== undefined && { as }) });
  useLine({ type: "slider" });
  const leave = () => {
    byKey.current = false;
    if (hand === undefined) return;
    setHand(undefined);
    moved(refOf(id) ?? "", hand);
  };
  // The browser's own event, which React has not: at the end of a drag, but at each step of a key.
  useLayoutEffect(() => {
    const [one, left] = [input.current, () => { if (!byKey.current) leave(); }];
    one?.addEventListener("change", left);
    return () => { one?.removeEventListener("change", left); };
  });
  return (
    <label className="slides">
      <span><Look words={label} /></span> <output>{said}</output>
      <input ref={input} type="range" min={min} max={max} value={hand ?? value} aria-valuetext={said} disabled={!mayChange}
        onChange={({ target }) => { setHand(target.valueAsNumber); }} onKeyDown={() => { byKey.current = true; }} onKeyUp={leave} onBlur={leave} />
    </label>
  );
}
function ChartView({ props, exo }: ViewProps<ChartProps>) {
  return props.kind === "line" ? <div className="exo-canvas">{exo}</div> : <Bars {...props} />;
}

/** Exo's own, with the block's name on it: the outline opens it to lead to a heading inside. */
const ToggleView = ({ id, exo }: Held) => <div data-toggle={refOf(id)}>{exo}</div>;

const CATALOG = exoCatalog({
  Text: lineOr(TextView, isLineOfText),
  Column: todays(ColumnView),
  Row: todays(RowView),
  List: todays(ListView),
  Callout: lineOr(CalloutView, () => true),
  Divider: todays(DividerView),
  CheckBox: settable(CheckBoxView, SampleCheckBox),
  TextField: TextFieldView,
  Slider: settable(SliderView, ReadValue),
  ChoicePicker: todays(ChoicePickerView),
  Table: rowed(TableRows, todays(({ props }: ViewProps<TableProps>) => <TableView {...props} />)),
  Chart: rowed(BarRows, todays(ChartView)),
  Timeline: rowed(Steps, ({ exo }) => exo),
  Metric: rowed(AmountRow, ({ exo }) => exo),
  Disclosure: ToggleView,
});

// ---------- a frame ----------

const WRITE = "Write, / for blocks, @Exo to ask";
const HINTS: Readonly<Record<string, string>> = {
  view: "Caption", title: "Column title", text: WRITE, small: WRITE, h1: "Page title", h2: "Heading", bullet: "List item",
  todo: "To-do", time: "What happens?", amount: "What for?", callout: "Callout",
};
const NAMES: Readonly<Record<string, string>> = {
  view: "Caption", title: "Column title", text: "Text", h1: "Big heading", h2: "Heading", h3: "Heading", h4: "Heading", h5: "Heading", bullet: "Bullet", todo: "To-do", time: "Time and plan",
  amount: "Number or amount", callout: "Callout", divider: "Divider",
};
function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string): HTMLElementTagNameMap[Tag] {
  const made = document.createElement(tag);
  made.className = className;
  return made;
}

function newFrame(ref: Ref, layout?: "cols" | "col", form?: RowForm): Frame {
  const frame: Frame = element(form ? tagOf(form) : "div", layout ?? "b");
  frame.dataset["id"] = ref;
  if (layout !== undefined) {
    frame.layout = layout;
    return frame;
  }
  const parts: Parts = {
    ln: element("div", "ln"), title: element("div", ""), dot: element("span", "dotb"), ck: element("input", "ck"), when: element("input", "when"), t: element("div", "txt"),
    track: element("div", "track"), val: element("input", "val"), rule: element("div", "rule"), viz: element("div", "viz"),
  };
  const { ln, title, dot, ck, when, t, track, val, rule, viz } = parts;
  dot.textContent = "•";
  ck.type = "checkbox";
  when.placeholder = "00:00";
  val.placeholder = "$0";
  when.autocomplete = val.autocomplete = "off";
  t.contentEditable = "plaintext-only";
  t.spellcheck = true;
  t.setAttribute("role", "textbox");
  track.append(element("i", ""));
  if (form) {
    frame.row = rowIn(frame, parts, form);
    when.hidden = val.hidden = ck.hidden = true; // It has fields of its own.
  } else {
    ln.append(title, dot, ck, when, t, track, val, rule);
    frame.append(ln, viz);
  }
  frame.p = parts;
  frame.locked = false;
  return frame;
}

/** Puts words in a line. In the one being typed in, only the letters that differ, so that the browser keeps the cursor at its letter. */
function write(line: HTMLElement, words: string): void {
  const was = line.textContent;
  if (was === words) {
    showLook(line);
    return;
  }
  const isTypedIn = document.activeElement === line;
  if (isTypedIn) showLetters(line);
  const held = line.firstChild;
  if (!(held instanceof Text) || held.nextSibling) {
    line.textContent = words;
    showLook(line);
    return;
  }
  if (!isTypedIn) {
    // The text stays the same one: a press may just have looked up its place in it.
    held.nodeValue = words;
    showLook(line);
    return;
  }
  const selection = getSelection();
  const at = selection?.focusNode === held ? selection.focusOffset : 0;
  const now = placeIn(words, was, at);
  // What is behind the cursor first: the offsets before it still hold.
  replace(held, at, was.slice(at), words.slice(now));
  replace(held, 0, was.slice(0, at), words.slice(0, now));
}
/** Where the place `at` in `was` is in `words`: outside the letters that differ it moves with its own; among them it is where most letters on its two sides are the same. */
function placeIn(words: string, was: string, at: number): number {
  const start = sameStart(was, words);
  const end = sameEnd(was.slice(start), words.slice(start));
  if (at <= start) return at;
  if (at >= was.length - end) return at + words.length - was.length;
  const among = words.slice(start, words.length - end);
  const after = samesFrom(was.slice(at, was.length - end), among);
  const before = samesFrom(reversed(was.slice(start, at)), reversed(among));
  let best = { at: 0, same: -1 };
  for (let n = 0; n <= among.length; n++) {
    const same = (before[among.length - n] ?? 0) + (after[n] ?? 0);
    if (same > best.same) best = { at: n, same };
  }
  return start + best.at;
}
/** For each place in `words`, how many letters from there on are those `one` starts with. In one pass (the Z algorithm), so that a line of any length is quick. */
function samesFrom(one: string, words: string): readonly number[] {
  const all = one + words;
  const same = [0];
  let [from, to] = [0, 0];
  for (let at = 1; at < all.length; at++) {
    let n = at < to ? Math.min(to - at, same[at - from] ?? 0) : 0;
    while (at + n < all.length && all[n] === all[at + n]) n++;
    if (at + n > to) [from, to] = [at, at + n];
    same.push(n);
  }
  return one === "" ? [] : same.slice(one.length).map((n) => Math.min(n, one.length));
}
function reversed(words: string): string {
  return words.split("").reverse().join("");
}
function sameStart(one: string, other: string): number {
  let n = 0;
  while (n < one.length && n < other.length && one[n] === other[n]) n++;
  return n;
}
function sameEnd(one: string, other: string): number {
  let n = 0;
  while (n < one.length && n < other.length && one.at(-1 - n) === other.at(-1 - n)) n++;
  return n;
}
/** Replaces in `text`, from `from` on, the letters in which `was` and `words` differ. */
function replace(text: Text, from: number, was: string, words: string): void {
  if (was === words) return;
  const start = sameStart(was, words);
  const end = sameEnd(was.slice(start), words.slice(start));
  text.replaceData(from + start, was.length - start - end, words.slice(start, words.length - end));
}

function money({ value, unit, as }: NonNullable<Line["amount"]>): string {
  if (as !== undefined) return as;
  return unit === "$" ? `$${rounded(value)}` : unit === "%" ? `${rounded(value)}%` : `${rounded(value)}${unit && ` ${unit}`}`;
}

/** Drawn by one view whole, its words too. */
const WHOLE = new Set(["own", "slider"]);
/** Makes a frame show its line. */
function fill(frame: Frame): void {
  const { p, line } = frame;
  if (!p || !line) return;
  const { type, words, title = "", tone = "", done = false, when = "", amount } = line;
  if (frame.drawnAs !== type) {
    frame.drawnAs = type;
    frame.dataset["type"] = type;
    p.dot.hidden = type !== "bullet";
    p.ck.hidden = type !== "todo";
    p.when.hidden = type !== "time";
    p.track.hidden = p.val.hidden = type !== "amount";
    p.rule.hidden = type !== "divider";
    p.t.hidden = type === "divider" || WHOLE.has(type); // Such a view shows its words itself; here they name the comment button.
    p.viz.hidden = type !== "view" && type !== "bullet" && !WHOLE.has(type);
    p.t.contentEditable = "plaintext-only";
    frame.locked = false;
    p.t.dataset["ph"] = HINTS[type] ?? "";
    p.t.setAttribute("aria-label", NAMES[type] ?? "Text");
    p.t.role = WHOLE.has(type) ? null : "textbox";
  }
  write(p.t, words);
  // Unseen it is only a name for the buttons beside it, and in what is unseen a mark would be read too.
  if (WHOLE.has(type)) p.t.setAttribute("aria-label", withoutMarks(words));
  p.title.hidden = type !== "callout" || title === "";
  if (!p.title.hidden) {
    write(p.title, title);
    // The catalog's own look of a title, in its colour for the tone.
    p.title.className = `exo-canvas exo-callout-title exo-callout-${tone}`;
  }
  const name = withoutMarks(words) || "empty block";
  frame.classList.toggle("done", type === "todo" && done);
  if (type === "todo") {
    p.ck.checked = done;
    p.ck.setAttribute("aria-label", `Done: ${name}`);
  }
  if (type === "time") {
    if (!p.when.dirty) p.when.value = when;
    p.when.setAttribute("aria-label", `Time for ${name}`);
  }
  if (type === "amount" && amount) {
    if (!p.val.dirty) p.val.value = money(amount);
    p.val.setAttribute("aria-label", `Amount for ${name}`);
  }
}

/** The bars of amounts that follow each other share one scale, those of one unit; one alone has none, except a share of 100. */
function scale(frames: readonly Frame[]): void {
  let run: Frame[] = [];
  const draw = () => {
    for (const frame of run) {
      const { value, unit } = amountOf(frame);
      const like = run.map(amountOf).filter((one) => one.unit === unit);
      const bar = frame.p?.track.firstElementChild;
      if (!(bar instanceof HTMLElement) || !frame.p) continue;
      frame.p.track.style.visibility = unit === "%" || like.length > 1 ? "" : "hidden";
      bar.style.width = `${String(Math.min(100, (100 * value) / (unit === "%" ? 100 : Math.max(1, ...like.map((one) => one.value)))))}%`;
    }
    run = [];
  };
  for (const frame of frames)
    if (frame.line?.type === "amount") run.push(frame);
    else draw();
  draw();
}
const amountOf = (frame: Frame) => frame.line?.amount ?? { value: 0, unit: "" };

// ---------- the drawing ----------

const SURFACE = "surface";

/** A2UI's element of the button that an event is on; it may be in shadow roots. */
const buttonOf = (event: Event) =>
  event.composedPath().find((one): one is A2uiWebComponentElement => (one as Partial<A2uiWebComponentElement>).node?.type === "Button");

export function openDrawing({ box, words, framed, picked, moved = () => undefined, steadily = (draw) => { draw(); }, pressed, field, diagram }: DrawingOptions): SurfaceDrawing {
  const frames = new Map<Ref, Frame>();
  /** The button the last click was on. */
  let clicked: A2uiWebComponentElement | undefined;
  const newest = new WeakMap<A2uiWebComponentElement, Promise<void>>();
  const closed = new AbortController();
  const first = { capture: true, signal: closed.signal };
  // A double click on a button, or a key held down on it, is one press. The browser counts clicks by their place, not by button.
  box.addEventListener("click", (event) => {
    const on = buttonOf(event);
    if (on && event.detail > 1 && on.node?.componentId === clicked?.node?.componentId) event.stopPropagation();
    clicked = on;
  }, first);
  box.addEventListener("keydown", (event) => {
    if (event.repeat && event.key === "Enter" && buttonOf(event)) event.preventDefault();
  }, first);
  const processor = new MessageProcessor([CATALOG], ({ sourceComponentId }) => {
    const button = refOf(sourceComponentId);
    const on = clicked;
    if (button === undefined || !pressed || !on) return;
    const end = pressed(button);
    newest.set(on, end);
    on.ariaBusy = "true";
    on.style.opacity = ".55"; // Here, as the page's own style does not reach into shadow roots.
    void end.finally(() => {
      if (newest.get(on) !== end) return;
      on.ariaBusy = null;
      on.style.opacity = "";
    });
  }, { validationConfig: { ...STRICT_VALIDATION, allowOrphanComponents: true } });
  let blocks: readonly SurfaceBlock[] = [];
  let beside: readonly Beside[] = [];
  let page: SurfacePage = pageOf([], words);
  processor.processMessages(messagesOf(page, SURFACE, CATALOG.id));
  const made = processor.getSurfaces().get(SURFACE);
  if (!made) throw new Error("A2UI made no surface");
  const surface: SurfaceModel<ReactCatalogComponent> = made;

  const frameOf: Inside["frameOf"] = (ref, layout, form) => {
    const there = frames.get(ref);
    // A column that is left alone is a block like any other, and the other way round.
    if (there && there.layout === layout && there.row?.form === (form && formOf(form))) return there;
    const made = newFrame(ref, layout, form);
    frames.set(ref, made);
    if (layout === undefined) framed(ref, made);
    inCells(made);
    return made;
  };
  const root = createRoot(document.createElement("div"));
  let mayChange = true;
  let mayType: (ref: Ref, slot?: string) => boolean = () => true;
  /** Those of the lines inside drawings: React holds their places. */
  const inner = new Set<Frame>();
  /** Whether a button of the mouse is down: no line moves under it, or the press would miss. */
  let isPressed = false;
  /** The titles emptied by what the page does right now, which may put the cursor in them yet. */
  const emptied = new Set<Frame>();
  /** A title that is emptied keeps its line while the cursor is in it, and under a press. */
  const isHeaded = ({ head }: Frame) => head !== undefined && (head.line?.words.trim() !== "" || emptied.has(head) || head.contains(document.activeElement) || (isPressed && head.isConnected));
  const headsGo = () => {
    if (!closed.signal.aborted && [...frames.values()].some((frame) => frame.head && !isHeaded(frame))) steadily(arrange);
  };
  document.addEventListener("mousedown", () => { isPressed = true; }, first);
  // One that came up unheard, as after a drag, shows with the next move. The click comes before the line goes.
  for (const what of ["mouseup", "mousemove"] as const)
    document.addEventListener(what, ({ buttons }) => {
      if (!isPressed || buttons !== 0) return;
      isPressed = false;
      setTimeout(headsGo);
    }, first);
  /** Makes a column show its title in a line, the first time that it has one. */
  const settleHead = (column: Frame) => {
    const ref = column.dataset["id"] ?? "";
    const title = words(ref, "");
    let { head } = column;
    if (head === undefined) {
      if (title.trim() === "") return;
      head = newFrame(ref);
      column.head = head;
      if (head.p) column.p = head.p;
      head.addEventListener("focusout", () => { queueMicrotask(headsGo); });
      framed(ref, head);
    }
    if (title.trim() === "" && (head.line?.words.trim() ?? "") !== "") {
      if (emptied.size === 0) queueMicrotask(() => { emptied.clear(); headsGo(); });
      emptied.add(head);
    }
    head.line = { type: "title", words: title };
    settle(head);
  };
  const settle = (frame: Frame) => {
    if (frame.layout === "col") {
      settleHead(frame);
      return;
    }
    if (frame.row) {
      const ref = frame.dataset["id"] ?? "";
      if (frame.line?.row) fillRow(frame.row, frame.line.row, { words: (slot) => words(ref, slot), write, mayType: (slot) => mayType(ref, slot), mayChange });
      return;
    }
    if (frame.line && WHOLE.has(frame.line.type)) frame.line = { ...frame.line, words: words(frame.dataset["id"] ?? "", "") };
    fill(frame);
    if (!frame.p) return;
    const { t, ck, when, val } = frame.p;
    const typed = !t.hidden && mayType(frame.dataset["id"] ?? "");
    if (typed === frame.locked) {
      t.contentEditable = typed ? "plaintext-only" : "false";
      t.ariaReadOnly = String(!typed);
    }
    frame.locked = !typed;
    if (ck.disabled === mayChange) ck.disabled = when.readOnly = val.readOnly = !mayChange;
    if (inner.has(frame)) scale([frame]);
  };
  const settleAll = () => {
    for (const frame of frames.values()) settle(frame);
  };
  const hold: Inside["hold"] = (frame) => {
    inner.add(frame);
    return () => { inner.delete(frame); };
  };
  const render = () => {
    flushSync(() => {
      root.render(
        <Drawing.Provider value={{ frameOf, picked, moved, field, diagram, mayChange, hold, settle }}>
          <MarkdownContext.Provider value={renderMarkdown}>
            <A2uiSurface surface={surface} />
          </MarkdownContext.Provider>
        </Drawing.Provider>,
      );
    });
  };
  render();

  /** What stands among the rows of a drawing, under one of them. */
  let shell: HTMLElement | undefined;
  /** Puts every frame where A2UI's surface says, and takes away those of blocks it no longer has. */
  function arrange(): void {
    const plan: (readonly [HTMLElement, readonly HTMLElement[]])[] = [];
    const was = shell;
    shell = undefined;
    const outside: Beside[] = [];
    for (const one of beside) {
      const row = "under" in one ? frames.get(one.under) : undefined;
      const put = row?.row && box.contains(row) ? underRow(row, one.element, was) : undefined;
      if (put) {
        plan.push(...put.plan);
        shell = put.shell;
      } else outside.push(one);
    }
    const stand = new Set<Ref>();
    const at = (where: "before" | "after" | "in", ref: Ref | null) => outside.filter((one) => Object.entries(one).some(([key, value]) => key === where && value === ref)).map(({ element: own }) => own);
    const walk = (into: HTMLElement, id: string, ref: Ref | null) => {
      const ids = childrenOf(surface, id);
      const held = ids.flatMap((one) => (one.startsWith("list_") ? childrenOf(surface, one) : [one])).flatMap((one) => refOf(one) ?? []);
      const own = (one: Ref) => frames.get(one) ?? [];
      const column = ref === null ? undefined : frames.get(ref);
      const head = column?.head && isHeaded(column) ? [column.head] : [];
      plan.push([into, [...head, ...(held.length === 0 ? at("in", ref) : held.flatMap((one) => [...at("before", one), own(one), ...at("after", one)].flat()))]]);
      scale(held.flatMap(own));
      for (const one of held) {
        stand.add(one);
        const frame = frames.get(one);
        if (frame && (!frame.p || frame.head)) walk(frame, idOf(one), one);
      }
    };
    walk(box, "root", null);
    for (const [ref, frame] of frames) if (!stand.has(ref) && !inner.has(frame)) frames.delete(ref);
    place(plan);
    // A title that comes back has a new line: who draws in a line lets go of one that left the page.
    for (const frame of frames.values())
      if (frame.head && !isHeaded(frame)) {
        delete frame.head;
        delete frame.p;
      }
    if (was !== shell && outside.every(({ element: own }) => own !== was)) was?.remove();
  }

  function draw(messages: readonly unknown[]): void {
    if (messages.length > 0)
      flushSync(() => {
        processor.processMessages(messages as never[]);
      });
  }
  return {
    frames,
    show(now, near = []) {
      blocks = now;
      beside = near;
      const next = pageOf(blocks, words);
      // React may build a card's list anew around the line that is typed in.
      keepingFocus(() => {
        draw(changesOf(page, next, SURFACE));
        page = next;
        settleAll();
        arrange();
      });
    },
    reworded(ref, slot) {
      const row = frames.get(ref);
      // Its frame shows its words by itself. A2UI has them with the next draw, not the whole table at each letter.
      if (row?.row) {
        settle(row);
        return;
      }
      const path = pathOf(page, ref, slot);
      if (path === undefined) {
        this.show(blocks, beside);
        return;
      }
      const value = words(ref, slot);
      const [, , name = ""] = path.split("/");
      page = { ...page, data: { ...page.data, [ref]: { ...page.data[ref], [name]: value } } };
      draw([{ version: "1.0", updateDataModel: { surfaceId: SURFACE, path, value } }]);
      const frame = frames.get(ref);
      if (!frame) return;
      settle(frame);
      if (frame.head && frame.head.isConnected !== isHeaded(frame)) arrange();
    },
    allow({ line, values }, only) {
      mayType = line;
      if (values !== mayChange) {
        mayChange = values;
        render();
      } else if (only !== undefined) {
        const frame = frames.get(only);
        if (frame) settle(frame);
        return;
      }
      settleAll();
    },
    close() {
      closed.abort();
      // Its host may be drawing now, and React takes no root down then.
      queueMicrotask(() => { root.unmount(); });
    },
  };
}

/** Puts in each box its elements, in order. The one with the focus stays where it is and the others go around it; only when its box changes is it moved, once. */
function place(plan: readonly (readonly [HTMLElement, readonly HTMLElement[]])[]): void {
  const active = document.activeElement;
  const focused = (one: HTMLElement) => active !== document.body && one.contains(active);
  for (const [box, elements] of plan) {
    const still = elements.find((one) => one.parentNode === box && focused(one));
    const ours = new Set<Node>(elements);
    const next = (from: Node | null) => {
      let node = from;
      while (node && !ours.has(node)) node = node.nextSibling;
      return node;
    };
    let at = next(box.firstChild);
    for (const one of elements)
      if (one === at || one === still) at = next(one.nextSibling);
      else if (one.isConnected && focused(one)) moveFocused(box, one, at);
      else box.insertBefore(one, at);
  }
  for (const [box, elements] of plan) {
    const ours = new Set<Node>(elements);
    for (const one of [...box.childNodes]) if (!ours.has(one)) one.remove();
  }
}
/** Does what may take the element with the focus out of the page and put it in again: focus and cursor are where they were. */
function keepingFocus(move: () => void): void {
  const active = document.activeElement;
  const { anchorNode, anchorOffset = 0, focusNode, focusOffset = 0 } = getSelection() ?? {};
  const words = active?.textContent;
  move();
  if (!(active instanceof HTMLElement) || active === document.body || !active.isConnected) return;
  if (document.activeElement !== active) active.focus({ preventScroll: true });
  else {
    // React may have given the focus back by itself, with the cursor at the start. Where the words changed the cursor went with its letter.
    const now = getSelection();
    if (active.textContent !== words || (now?.anchorNode === anchorNode && now?.anchorOffset === anchorOffset && now.focusNode === focusNode && now.focusOffset === focusOffset)) return;
  }
  if (anchorNode && focusNode && active.contains(anchorNode)) {
    const within = (node: Node, at: number) => Math.min(at, node instanceof Text ? node.length : node.childNodes.length);
    getSelection()?.setBaseAndExtent(anchorNode, within(anchorNode, anchorOffset), focusNode, within(focusNode, focusOffset));
  }
}
function moveFocused(box: HTMLElement, one: HTMLElement, before: Node | null): void {
  keepingFocus(() => {
    if ("moveBefore" in box) box.moveBefore(one, before);
    else (box as HTMLElement).insertBefore(one, before);
  });
}
