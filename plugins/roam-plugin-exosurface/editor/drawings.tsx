// What stands in a block's drawing area, as today's page draws it: bars, a table, steps in lanes, a sketch's lines. Each
// from the words and values A2UI hands it.
import { Fragment, type ReactNode } from "react";
import { Look } from "./look.tsx";

interface Point {
  readonly label: string;
  readonly value: number;
  readonly note?: string;
  readonly tone?: string;
}
export interface ChartProps {
  readonly kind: "bar" | "line";
  readonly unit?: string;
  readonly max?: number;
  readonly points: readonly Point[];
}
export interface TableProps {
  readonly columns: readonly string[];
  readonly rows: readonly { readonly cells: readonly string[] }[];
}

export const rounded = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(2));
const withUnit = (value: number, unit: string) => (unit === "$" ? `$${rounded(value)}` : `${rounded(value)}${unit && ` ${unit}`}`);

export function Bars({ points, unit = "", max }: ChartProps) {
  const most = max ?? Math.max(1, ...points.map(({ value }) => value));
  return (
    <div>
      {points.map(({ label, value, note, tone }, at) => (
        <div className={tone === "accent" ? "bar1 exo-tone-accent" : "bar1"} key={at}>
          <span><Look words={label} /></span>
          <div>
            <i style={{ width: `${String((100 * value) / most)}%` }} />
          </div>
          <span>{note ?? withUnit(value, unit)}</span>
        </div>
      ))}
    </div>
  );
}

export function TableView({ columns, rows }: TableProps) {
  return (
    <div className="scroll">
      <table>
        <tbody>
          <tr>{columns.map((name, at) => <th key={at}><Look words={name} /></th>)}</tr>
          {rows.map(({ cells }, at) => <tr key={at}>{cells.map((cell, of) => <td key={of}><Look words={cell} /></td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export interface Lane {
  readonly title?: string;
  readonly steps: readonly { readonly text: string; readonly note?: string; readonly tone?: string }[];
}
const escaped = (words: string) => words.replace(/[#"<\n]/g, (one) => `#${String(one.charCodeAt(0))};`);
const unescaped = (words: string) => words.replace(/#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));

/** Steps in lanes as a diagram's Mermaid source: one subgraph a lane, a step's tone as its class. */
function lanesSource(lanes: readonly Lane[]): string {
  const step = (lane: number, at: number) => `s${String(lane)}_${String(at)}`;
  return [
    "flowchart LR",
    ...lanes.flatMap(({ title, steps }, n) => [
      `  subgraph L${String(n)} ["${escaped(title ?? "")}"]`,
      ...steps.map(({ text, note, tone }, at) => `    ${step(n, at)}["${escaped(text)}${note ? `<br/>${escaped(note)}` : ""}"]${tone ? `:::${tone}` : ""}`),
      ...steps.slice(1).map((_, at) => `    ${step(n, at)} --> ${step(n, at + 1)}`),
      "  end",
    ]),
  ].join("\n");
}
/** The lanes of a source that `lanesSource` wrote; undefined for any other. */
function lanesOf(source: string): readonly Lane[] | undefined {
  const lanes: { title: string; steps: Lane["steps"][number][] }[] = [];
  for (const line of source.split("\n")) {
    const [, title] = /^ {2}subgraph L\d+ \["(.*)"\]$/.exec(line) ?? [];
    const [, text, note, tone] = /^ {4}s\d+_\d+\["(.*?)(?:<br\/>(.*))?"\](?::::(\w+))?$/.exec(line) ?? [];
    if (title !== undefined) lanes.push({ title: unescaped(title), steps: [] });
    else if (text !== undefined) lanes.at(-1)?.steps.push({ text: unescaped(text), ...(note && { note: unescaped(note) }), ...(tone && { tone }) });
  }
  return lanesSource(lanes) === source ? lanes : undefined;
}

/** A diagram: steps in lanes, and `other` for any other source. */
export function Diagram({ source, other }: { readonly source: string; readonly other: ReactNode }) {
  const lanes = lanesOf(source);
  if (lanes === undefined) return other;
  return (
    <div className="lanes">
      {lanes.map(({ title, steps }, n) => (
        <div className="lane" key={n}>
          {title && <h4>{title}</h4>}
          <div className="steps">
            {steps.map(({ text, note, tone }, at) => (
              <Fragment key={at}>
                {at > 0 && <span className="arr" aria-hidden="true">→</span>}
                <div className={`step${tone ? ` ${tone}` : ""}`}>
                  <span>{text}</span>
                  {note && <span className="note">{note}</span>}
                </div>
              </Fragment>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const LINES: Readonly<Record<string, string>> = { head: "ln1 head", cursor: "ln1 cur", off: "ln1 off", put: "put", under: "put in", ask: "put ask", edge: "fold1" };
/** A line of a sketch: a grey stroke of some width, or words in a frame. */
export function SketchedLine({ line, width, words }: { readonly line: string; readonly width: number; readonly words: string }) {
  const look = LINES[line] ?? "ln1";
  return look.startsWith("ln1") ? <div className={look} style={{ width: `${String(width)}%` }} /> : <div className={look}><Look words={words} /></div>;
}
