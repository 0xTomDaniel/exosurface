// The steps of a timeline and the rows of a table, of bars and of a list of amounts: each is a block with a frame of its own, as a
// line inside a card has, and stands in an element whose place React holds. Here is what such a frame is made of, how it shows its
// block, and how each drawing sets its rows out. Who puts the frames there, and what is typed in them: surface-drawing.tsx.
import { createContext, type ReactNode, useContext } from "react";
import type { ViewProps } from "../../roam-page-code/built/view.js";
import type { FieldId, ItemPart, ItemsBlock, Ref } from "./blocks.ts";
import { Look } from "./look.tsx";
import type { ChartProps, TableProps } from "./drawings.tsx";
import { extended, refOf, shown } from "./surface-page.ts";
import { withoutMarks } from "./word-marks.ts";

type Drawing = ItemsBlock["value"];
/** What a row's frame is made for: other fields, or another drawing, need another frame. */
export type RowForm = Pick<Drawing, "show" | "fields">;
/** What a row shows beside its words. */
export interface RowNow {
  readonly value: ItemPart["value"];
  /** The names of its fields. */
  readonly labels: Readonly<Record<FieldId, string>>;
  /** How far its bar goes, in percent. */
  readonly share?: number | undefined;
  /** The column pointed out. */
  readonly highlight?: number | undefined;
}
type ValueField = HTMLTextAreaElement & { dirty?: boolean };
export interface RowParts {
  /** The form as text. */
  readonly form: string;
  /** Where each of its texts is typed, by slot. */
  readonly texts: ReadonlyMap<string, HTMLElement>;
  /** Its times and numbers. In a field of more than one line, as they wrap where a column is narrow. */
  readonly values: ReadonlyMap<FieldId, ValueField>;
  readonly states: ReadonlyMap<FieldId, HTMLElement>;
  readonly bar: HTMLElement;
}
/** The parts of any line that a row has too. */
interface LineParts {
  readonly ln: HTMLElement;
  readonly t: HTMLElement;
  readonly rule: HTMLElement;
  readonly track: HTMLElement;
}

const TYPES = { table: "row", timeline: "step", bars: "bar", fills: "fill", line: "" } as const;
const STATES = { done: "Done", now: "Now", next: "Next", later: "Later", blocked: "Blocked" } as const;
function made<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className = "", ...held: readonly HTMLElement[]): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...held);
  return element;
}

export const formOf = ({ show, fields }: RowForm): string => JSON.stringify([show, fields]);
/** The element a row's frame is: a table takes no other than its own. */
export const tagOf = ({ show }: RowForm) => (show === "table" ? "tr" : "div");

/** Puts a row's parts in its new frame. */
export function rowIn(frame: HTMLElement, { ln, t, rule, track }: LineParts, form: RowForm): RowParts {
  const { show, fields } = form;
  const texts = new Map([["", t]]);
  const values = new Map<FieldId, ValueField>();
  const states = new Map<FieldId, HTMLElement>();
  const bar = made("i");
  const cellOf = ({ id, holds }: RowForm["fields"][number]): HTMLElement => {
    if (holds === "words") {
      const words = t.cloneNode() as HTMLElement;
      words.dataset["slot"] = `cell:${id}`;
      texts.set(`cell:${id}`, words);
      return words;
    }
    if (holds === "state") {
      const state = made("span");
      states.set(id, state);
      return state;
    }
    const field: ValueField = made("textarea", holds === "time" ? "when" : "val");
    field.rows = 1;
    field.autocomplete = "off";
    field.spellcheck = false;
    field.dataset["cell"] = id;
    values.set(id, field);
    return field;
  };
  const first = (what: string) => {
    const field = fields.find(({ holds }) => holds === what);
    return field ? [cellOf(field)] : [];
  };
  frame.dataset["type"] = TYPES[show];
  ln.append(t);
  if (show === "table") frame.append(...[ln, ...fields.map(cellOf)].map((held) => made("td", "", held)));
  else if (show === "timeline") {
    const [state] = first("state");
    state?.classList.add("exo-tl-state");
    if (state) ln.append(state);
    const [detail] = first("words");
    detail?.classList.add("exo-tl-detail");
    frame.append(made("span", "exo-tl-when", ...first("time")), made("span", "exo-tl-mark"), made("div", "exo-tl-body", ln, ...(detail ? [detail] : [])));
  } else {
    const number = first("number");
    if (show === "bars") {
      track.replaceChildren(bar);
      ln.append(track, ...number);
      frame.append(ln);
    } else frame.append(ln, ...number, made("span", "exo-meter", bar));
  }
  ln.append(rule); // What the page adds to a line comes after it.
  return { form: formOf(form), texts, values, states, bar };
}
/** A table's row holds cells alone: what the page has put in the new frame, as its handle, stands in the first of them. */
export function inCells(frame: HTMLElement): void {
  if (!(frame instanceof HTMLTableRowElement)) return;
  const [first] = frame.cells;
  for (const one of [...frame.children]) if (!(one instanceof HTMLTableCellElement)) first?.[one.matches(".hd") ? "prepend" : "append"](one);
}

export interface Fills {
  readonly words: (slot: string) => string;
  /** Puts words where they are typed, the cursor kept at its letter. */
  readonly write: (line: HTMLElement, words: string) => void;
  readonly mayType: (slot: string) => boolean;
  readonly mayChange: boolean;
}
/** Makes a row show its block as it is now. */
export function fillRow({ texts, values, states, bar }: RowParts, { value, labels, share, highlight }: RowNow, { words, write, mayType, mayChange }: Fills): void {
  const name = withoutMarks(words("")) || "empty block";
  const called = (field: FieldId, other: string) => {
    const { [field]: label = "" } = labels;
    return `${label === "" ? other : withoutMarks(label)} for ${name}`;
  };
  for (const [slot, line] of texts) {
    write(line, words(slot));
    line.setAttribute("aria-label", slot === "" ? "Name" : called(slot.slice("cell:".length), "Words"));
    const typed = mayType(slot) ? "plaintext-only" : "false";
    if (line.contentEditable === typed) continue;
    line.contentEditable = typed;
    line.ariaReadOnly = String(typed === "false");
  }
  for (const [id, field] of values) {
    const now = shown(value.fields[id]);
    // Its content too, which is what is read and copied of the page.
    if (!field.dirty && field.value !== now) field.value = field.defaultValue = now;
    field.readOnly = !mayChange;
    field.setAttribute("aria-label", called(id, field.matches(".when") ? "Time" : "Amount"));
  }
  for (const [id, state] of states) {
    const cell = value.fields[id];
    const now = cell && "state" in cell ? cell.state : undefined;
    state.textContent = now === undefined ? "" : state.matches(".exo-tl-state") ? STATES[now] : now;
    state.hidden = now === undefined;
  }
  bar.style.width = `${String(share ?? 0)}%`;
  if (bar.parentElement?.matches(".exo-meter") === true) bar.parentElement.hidden = share === undefined;
  bar.classList.toggle("pi", value.tone === "accent");
  const row = texts.get("")?.closest("tr");
  for (const [n, cell] of [...(row?.cells ?? [])].entries()) cell.classList.toggle("exo-hl", n === highlight);
}
/** A key in a row's words. There Enter makes no line, and Backspace joins none; in a cell the arrows are the browser's own. True: the page does no more. */
export function keyInRow(event: KeyboardEvent, line: HTMLElement): boolean {
  if (event.key === "Enter") event.preventDefault();
  return line.dataset["slot"] !== undefined || !["ArrowUp", "ArrowDown"].includes(event.key);
}

/** `element` right under a row: what each of these holds then, in order. `shell`: what stands there among the rows, `element` itself or, as a table and a list hold only their own, one around it. */
export function underRow(row: HTMLElement, element: HTMLElement, was?: HTMLElement): { readonly shell: HTMLElement; readonly plan: readonly (readonly [HTMLElement, readonly HTMLElement[]])[] } | undefined {
  // Each amount is a part of the drawing by itself.
  const holder = row.parentElement?.matches(".exo-metric") ? row.closest(".exo-canvas") : row.parentElement;
  const rows = holder?.parentElement;
  if (!holder || !rows) return undefined;
  const others = [...rows.children].filter((one): one is HTMLElement => one instanceof HTMLElement && one !== was && one !== element);
  const at = others.findIndex((one) => one === holder) + 1;
  const among = (shell: HTMLElement) => [rows, [...others.slice(0, at), shell, ...others.slice(at)]] as const;
  if (rows instanceof HTMLTableElement) {
    const shell = was?.matches("tbody") ? was : made("tbody", "under", made("tr", "", made("td", "", made("div"))));
    const cell = shell.querySelector("td");
    const room = cell?.querySelector("div");
    if (!cell || !room) return undefined;
    cell.colSpan = rows.rows[0]?.cells.length ?? 1;
    return { shell, plan: [among(shell), [room, [element]]] };
  }
  if (!(rows instanceof HTMLOListElement)) return { shell: element, plan: [among(element)] };
  const shell = was?.matches("li") ? was : made("li", "under");
  shell.role = "presentation"; // No step.
  return { shell, plan: [among(shell), [shell, [element]]] };
}

// ---------- the drawings ----------

interface Held {
  readonly ref: Ref;
  readonly value: ItemPart["value"];
}
/** The rows of the drawing around a view. */
interface Rows {
  readonly form: RowForm;
  readonly held: readonly Held[];
  readonly labels: RowNow["labels"];
  /** Inside a kind of Exo's: a table is drawn as Exo's there. */
  readonly exos: boolean;
  /** Puts a row's frame in an element of its own. */
  readonly draw: (row: { readonly ref: Ref; readonly form: RowForm; readonly now: RowNow }, as: "tbody" | "li" | "div", className?: string) => ReactNode;
}
const InRows = createContext<Rows | null>(null);

/** Hands the views inside the rows that `metadata` tells of an items block; a line chart has none. */
export function RowsOf({ metadata, exos, draw, children }: { readonly metadata: unknown; readonly exos: boolean; readonly draw: Rows["draw"]; readonly children: ReactNode }): ReactNode {
  // Cast: as surface-page.ts wrote it.
  const items = extended(metadata, "exosurface_items") as { readonly value: Drawing; readonly held: readonly Held[]; readonly words?: Readonly<Record<string, string>> } | undefined;
  if (items === undefined || items.value.show === "line") return children;
  const { value: { show, fields }, held, words } = items;
  const labels = Object.fromEntries(fields.map(({ id }) => [id, words?.[`field:${id}`] ?? ""]));
  return <InRows.Provider value={{ form: { show, fields }, held, labels, exos, draw }}>{children}</InRows.Provider>;
}
/** A view that draws the rows around it by their frames, and `Other` where they have none, as in an example. */
export function rowed<Props>(Drawn: (props: { readonly rows: Rows; readonly held: ViewProps<Props> }) => ReactNode, Other: (held: ViewProps<Props>) => ReactNode): (held: ViewProps<Props>) => ReactNode {
  return function Rowed(held) {
    const rows = useContext(InRows);
    return rows ? <Drawn rows={rows} held={held} /> : <Other {...held} />;
  };
}
const toneOf = ({ value: { tone } }: Held) => (tone ? `exo-tone-${tone}` : "");

/** One real table: each row in a body of its own, as React moves that and the row stays whole. */
export function TableRows({ rows: { form, held, exos, draw }, held: { props: { columns, highlightColumn } } }: { readonly rows: Rows; readonly held: ViewProps<TableProps & { readonly highlightColumn?: number }> }) {
  const labels = Object.fromEntries(form.fields.map(({ id }, at) => [id, columns[at + 1] ?? ""]));
  return (
    <div className="scroll rows">
      <table className={exos ? "exo-table" : ""}>
        <thead><tr>{columns.map((name, at) => <th key={at} scope="col" className={at === highlightColumn ? "exo-hl" : ""}><Look words={name} /></th>)}</tr></thead>
        {held.map((row) => draw({ ref: row.ref, form, now: { value: row.value, labels, highlight: highlightColumn } }, "tbody", toneOf(row)))}
      </table>
    </div>
  );
}
export function Steps({ rows: { form, held, labels, draw } }: { readonly rows: Rows }) {
  const state = form.fields.find(({ holds }) => holds === "state")?.id ?? "";
  return (
    <ol className="exo-timeline rows">
      {held.map((row) => {
        const cell = row.value.fields[state];
        return draw({ ref: row.ref, form, now: { value: row.value, labels } }, "li", `exo-tl-${cell && "state" in cell ? cell.state : "later"}`);
      })}
    </ol>
  );
}
/** Bars compare like units, and a percentage is out of 100. A `max` has no unit: it counts while all bars have the same. */
export function BarRows({ rows: { form, held, labels, draw }, held: { props: { max } } }: { readonly rows: Rows; readonly held: ViewProps<ChartProps> }) {
  const field = form.fields.find(({ holds }) => holds === "number")?.id ?? "";
  const amountOf = ({ value }: Held) => {
    const cell = value.fields[field];
    return cell && "number" in cell ? cell : undefined;
  };
  const amounts = held.flatMap((row) => amountOf(row) ?? []);
  const own = amounts.every(({ unit }) => unit === amounts[0]?.unit) ? max : undefined;
  const shareOf = (row: Held) => {
    const { number, unit } = amountOf(row) ?? { number: 0, unit: "" };
    const most = unit === "%" ? 100 : (own ?? Math.max(1, ...amounts.filter((one) => one.unit === unit).map((one) => one.number)));
    return Math.min(100, Math.max(0, (100 * number) / most));
  };
  return <div>{held.map((row) => draw({ ref: row.ref, form, now: { value: row.value, labels, share: shareOf(row) } }, "div", toneOf(row)))}</div>;
}
/** One of a list of amounts, each a component of its own. */
export function AmountRow({ rows: { form, held, labels, draw }, held: { id, props: { progress } } }: { readonly rows: Rows; readonly held: ViewProps<{ readonly progress?: number }> }) {
  const row = held.find(({ ref }) => ref === refOf(id));
  return row && draw({ ref: row.ref, form, now: { value: row.value, labels, share: progress === undefined ? undefined : 100 * progress } }, "div", `exo-metric ${toneOf(row)}`);
}
