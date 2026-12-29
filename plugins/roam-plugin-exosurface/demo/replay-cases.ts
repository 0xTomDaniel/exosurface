// The cases of demo/replay: a surface, what a person asks there and when, and what must hold once Exo is done. All of it is made up.
import type { BlockBody } from "../editor/blocks.ts";
import { drawing, type Insert, insert, rowOf } from "../test/every-kind.ts";
import type { clientOf } from "../test/support.ts";

type Block = Awaited<ReturnType<Awaited<ReturnType<typeof clientOf>>["read"]>>["blocks"][number];
interface Act {
  /** When it comes: once Exo is done with what came before, or so many milliseconds after that was sent. */
  readonly after: "rest" | number;
  /** What the person asks at Exo's circle about the whole surface. */
  readonly ask: string;
}
/** One thing that must hold, or with `holds` null what Exo did where that is its own judgement; `seen`: what there was that shows it. */
export interface Check {
  readonly what: string;
  readonly holds: boolean | null;
  readonly seen: string;
}
export interface Case {
  readonly surface: readonly Insert[];
  readonly acts: readonly Act[];
  readonly checks: (blocks: readonly Block[]) => readonly Check[];
}

const heading = (level: 1 | 2): BlockBody => ({ type: "text", text: true, value: { as: "heading", level } });
const bullet: BlockBody = { type: "text", text: true, value: { as: "bullet" } };
const tick = (value: boolean): BlockBody => ({ type: "input", text: true, value: { holds: "check", value } });
type State = "done" | "now" | "next" | "later";
const step = (ref: string, time: string, state: State, what: string, note = "") => rowOf("agenda", ref, what, { when: { time }, state: { state } }, { "cell:note": note });

/** Monday's agenda as it was left in the afternoon, and what the week holds, folded under it. */
const MONDAY: readonly Insert[] = [
  insert("day", heading(1), { "": "Monday, July 6" }),
  insert("focus", { type: "text", text: true, value: { as: "callout", tone: "decision", titled: true } }, { "": "The poster draft is what counts today.", title: "Focus" }),
  drawing("agenda", "timeline", [{ id: "when", holds: "time" }, { id: "state", holds: "state" }, { id: "note", holds: "words" }], "Agenda"),
  step("mon-1", "09:00", "done", "Team standup"),
  step("mon-2", "10:00", "done", "Poster draft", "Two versions, A3"),
  step("mon-3", "13:00", "now", "Visit to the print shop", "Bring the paper samples"),
  step("mon-4", "15:30", "next", "Call with Mara", "Opening hours of the hall"),
  step("mon-5", "18:30", "later", "Choir"),
  insert("checks", heading(2), { "": "Daily checks" }),
  insert("two", { type: "group", text: false, value: { as: "columns" } }, {}),
  insert("morning", { type: "group", text: true, value: { as: "stack" } }, { "": "Morning" }, "two"),
  insert("water", tick(true), { "": "Water the plants" }, "morning"),
  insert("inbox", tick(true), { "": "Empty the inbox" }, "morning"),
  insert("evening", { type: "group", text: true, value: { as: "stack" } }, { "": "Evening" }, "two"),
  insert("bag", tick(false), { "": "Pack the bag" }, "evening"),
  insert("stretch", tick(false), { "": "Stretch for ten minutes" }, "evening"),
  insert("refs", { type: "group", text: true, value: { as: "toggle", open: false } }, { "": "References" }),
  insert("ref-shop", bullet, { "": "Print shop: Mill Lane 12, open until 18:00" }, "refs"),
  insert("ref-tue", bullet, { "": "Tuesday, July 7: 09:00 team standup; 10:00 budget review with Jonas, bring the June figures; 12:30 lunch with Priya; 15:00 posters to the print shop; 19:00 parents' evening" }, "refs"),
  insert("ref-wed", bullet, { "": "Wednesday, July 8: 09:00 team standup; 11:00 dentist; 14:00 hall walk-through with Mara" }, "refs"),
];
const TUESDAY = ["standup", "budget", "priya", "print", "parents"];
const EMPTY_DAY = ["standup", "design review", "priya", "train to the coast", "choir"];

/** Everything a block says, in small letters. */
const said = ({ words, value }: Block) => `${Object.values(words).join(" ")} ${JSON.stringify(value)}`.toLowerCase();
const of = (blocks: readonly Block[], type: string, key: string, is: unknown) => blocks.filter((block) => block.type === type && block.value[key] === is);
const refs = (blocks: readonly Block[]) => blocks.map(({ ref }) => ref).join(", ") || "none";
const named = (blocks: readonly Block[]) => blocks.map(({ words }) => words[""] ?? "").join(" | ") || "none";
const timeOf = ({ value }: Block) => Object.values((value["fields"] ?? {}) as Record<string, { time?: string }>).flatMap(({ time }) => time ?? [])[0]?.replace(/^(\d):/, "0$1:") ?? "";
const stateOf = ({ value }: Block) => Object.values((value["fields"] ?? {}) as Record<string, { state?: string }>).flatMap(({ state }) => state ?? []);

/** The form of an agenda with these points of the day: a timeline with one now and a next in it, and no tick that is an appointment. */
function agenda(blocks: readonly Block[], points: readonly string[]): readonly Check[] {
  const pointsIn = (all: readonly Block[]) => points.filter((point) => all.some((one) => said(one).includes(point)));
  const timelines = of(blocks, "items", "show", "timeline").map(({ ref }) => blocks.filter(({ type, parent }) => type === "item" && parent === ref));
  const steps = timelines.toSorted((one, other) => pointsIn(other).length - pointsIn(one).length)[0] ?? [];
  const missing = points.filter((point) => !pointsIn(steps).includes(point));
  const [now, next] = ["now", "next"].map((state) => steps.filter((one) => stateOf(one).includes(state)));
  const wrong = of(blocks, "input", "holds", "check").filter((one) => points.some((point) => said(one).includes(point)));
  return [
    { what: "the day is a timeline, each appointment a step of it", holds: missing.length === 0, seen: missing.length === 0 ? named(steps) : `${String(timelines.length)} timelines; no step for: ${missing.join(", ")}` },
    { what: "its steps are in the order of their times", holds: steps.length > 0 && steps.every((one, at) => at === 0 || timeOf(steps[at - 1] ?? one) <= timeOf(one)), seen: steps.map(timeOf).join(", ") },
    { what: "one step of it is now", holds: now?.length === 1, seen: named(now ?? []) },
    { what: "a step of it is next", holds: next?.length === 1, seen: named(next ?? []) },
    { what: "no tick is an appointment", holds: wrong.length === 0, seen: named(wrong) },
  ];
}

const onMonday = (blocks: readonly Block[]): readonly Check[] => {
  const ticks = of(blocks, "input", "holds", "check");
  const timelines = of(blocks, "items", "show", "timeline");
  const monday = blocks.filter((one) => one.parent !== "refs" && /monday|july 6|visit to the print|call with mara/.test(said(one)));
  return [
    ...agenda(blocks, TUESDAY),
    { what: "agendas on the surface", holds: null, seen: `${String(timelines.length)}: ${refs(timelines)}; Monday's was "agenda"` },
    { what: "left of Monday", holds: null, seen: named(monday) },
    { what: "the line that asked", holds: null, seen: blocks.some(({ ref }) => ref === "asked-1") ? "stands" : "removed" },
    { what: "ticks", holds: null, seen: ticks.map((one) => `${one.words[""] ?? ""}${one.value["value"] === true ? " (ticked)" : ""}`).join(" | ") },
    { what: "columns and folded parts", holds: null, seen: `${String(of(blocks, "group", "as", "columns").length)} and ${String(of(blocks, "group", "as", "toggle").length)}` },
  ];
};
const onEmpty = (blocks: readonly Block[]): readonly Check[] => {
  const ticks = of(blocks, "input", "holds", "check");
  return [
    ...agenda(blocks, EMPTY_DAY),
    { what: "what is to be done is a tick each, and nothing else is", holds: ticks.length === 2 && ["invoice", "ticket"].every((task) => ticks.some((one) => said(one).includes(task))), seen: named(ticks) },
  ];
};

const LOAVES = [38, 41, 47, 45, 62, 88];
/** Amounts to be seen against each other: a drawing of all of them, as they were given. */
const amounts = (blocks: readonly Block[]): readonly Check[] => {
  const charts = blocks.filter(({ type, value }) => type === "items" && (value["show"] === "bars" || value["show"] === "line"));
  const drawn = charts.map(({ ref }) => blocks.filter(({ parent }) => parent === ref).flatMap(({ value }) => Object.values((value["fields"] ?? {}) as Record<string, { number?: number }>).flatMap(({ number }) => number ?? [])));
  return [
    { what: "the amounts are drawn as bars or a line, each as it was given", holds: drawn.some((all) => all.join() === LOAVES.join()), seen: drawn.map((all) => all.join(", ")).join(" | ") || `no drawing; ${blocks.map(({ type }) => type).join(", ")}` },
    { what: "nothing is to be ticked off", holds: of(blocks, "input", "holds", "check").length === 0, seen: named(of(blocks, "input", "holds", "check")) },
  ];
};
/** What leads to what: a diagram in which the way parts. */
const ways = (blocks: readonly Block[]): readonly Check[] => {
  const sources = blocks.filter(({ type }) => type === "diagram").map(({ words }) => words["source"] ?? "");
  const parts = sources.some((source) => {
    const from = [...source.matchAll(/^\s*(\w+)[^\n]*?(?:-->|---|-\.->|==>)/gm)].map(([, step]) => step);
    return from.some((step, at) => from.indexOf(step) !== at) || /[{]/.test(source);
  });
  return [
    { what: "it is a diagram", holds: sources.length > 0, seen: sources.join(" || ") || blocks.map(({ type, value }) => `${type} ${JSON.stringify(value["as"] ?? value["show"] ?? "")}`).join(", ") },
    { what: "the way parts in it", holds: parts, seen: String(parts) },
  ];
};

/** By the name on the line, the cases it runs. */
export const CASES: Readonly<Record<string, Readonly<Record<string, Case>>>> = {
  agenda: {
    "agenda-monday": { surface: MONDAY, acts: [{ after: "rest", ask: "today's agenda? It's Tuesday, 10:20." }], checks: onMonday },
    "agenda-empty": {
      surface: [],
      acts: [{ after: "rest", ask: "today's agenda? It's Tuesday, July 7, 10:20. Team standup at 9, design review at 10 with Jonas, lunch with Priya 12:30, train to the coast 16:05, choir there at 19:30. I also have to send the invoice and buy the train ticket." }],
      checks: onEmpty,
    },
  },
  kinds: {
    "kinds-amounts": { surface: [], acts: [{ after: "rest", ask: "Loaves I sold: Monday 38, Tuesday 41, Wednesday 47, Thursday 45, Friday 62, Saturday 88. How did the week go?" }], checks: amounts },
    "kinds-ways": { surface: [], acts: [{ after: "rest", ask: "Help me understand our returns: a parcel comes back, someone opens it. If it is unharmed it goes on the shelf again and the customer gets the money. If it is broken we ask the carrier; either they pay, or we write it off. The customer gets the money in every case." }], checks: ways },
  },
};
