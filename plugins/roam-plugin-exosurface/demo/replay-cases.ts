// The cases of demo/replay: a surface, what a person asks there and when, and what must hold once Exo is done. All of it is made up.
import type { BlockBody } from "../editor/blocks.ts";
import { drawing, type Insert, insert, plain, rowOf } from "../test/every-kind.ts";
import type { clientOf } from "../test/support.ts";
import type { World } from "./outside-world/world.ts";
import type { Stroke } from "./replay-hands.ts";
import type { Called } from "./replay-outside.ts";
import { TYPED } from "./replay-typed.ts";
import { UNASKED } from "./replay-unasked.ts";

type Block = Awaited<ReturnType<Awaited<ReturnType<typeof clientOf>>["read"]>>["blocks"][number];
interface Asks {
  /** When it comes: once Exo is done with what came before, once it has changed the surface for the act before, or so many milliseconds after that was sent. */
  readonly after: "rest" | "changed" | number;
  /** What the person asks: at Exo's circle about the whole surface, or with `on` in a comment on that block, the next one there in the same thread. */
  readonly ask: string;
  readonly on?: string;
  /** The blocks selected when the person asks at the circle: the words are about them, and stand nowhere on the surface. */
  readonly about?: readonly string[];
}
/** An edit the person finishes, asking nothing: these are the words of that line then, a new one at the end where `ref` is not on the surface. */
interface Finishes {
  readonly after: Asks["after"];
  readonly finishes: { readonly ref: string; readonly words: string };
  /** The person first takes back all that Exo did last. */
  readonly undoes?: boolean;
}
/** What the person does with their own hands on the open page. The page has Exo look, once or several times; it is over when nothing of that is left. */
interface Types {
  readonly after: Asks["after"];
  readonly types: readonly Stroke[];
}
type Act = Asks | Finishes | Types;
/** What a person says in it to Exo or on the surface; what is typed on the page stands there. */
const wordsIn = (act: Act) => ("finishes" in act ? act.finishes.words : "types" in act ? "" : act.ask);
/** What there was once Exo was done. */
export interface Done {
  readonly blocks: readonly Block[];
  /** The blocks before the first act. */
  readonly before: readonly Block[];
  /** The blocks as they were before each act but the first. */
  readonly earlier: readonly (readonly Block[])[];
  /** How each act ended, null for one that did not, and what Exo did for it, null for nothing. `ask`: its words, for a finished edit those of the line. */
  readonly acts: readonly { readonly cause: string; readonly ask: string; readonly end: string | null; readonly response: { readonly blocks: readonly { readonly ref: string }[]; readonly comments: readonly { readonly text: string }[] } | null }[];
  /** What went to the model and what it answered, in order. */
  readonly exchanges: readonly { readonly request: unknown; readonly output: readonly unknown[] }[];
  /** After each turn of Exo's while the person typed: the surface then, and all that Exo had said in comments. */
  readonly turns: readonly { readonly blocks: readonly Block[]; readonly said: Done["said"] }[];
  /** What Exo said in comments, oldest first, and on which block. */
  readonly said: readonly { readonly on: string; readonly text: string; readonly isReply: boolean }[];
  /** How many of them there were before each act. */
  readonly heard: readonly number[];
  /** Every thread of comments: who began it, what stands in it, oldest first, and who resolved it, null while it is open. `isLast`: said after the last act. */
  readonly threads: readonly { readonly on: string; readonly begunBy: "person" | "exo"; readonly says: readonly { readonly by: "person" | "exo"; readonly text: string; readonly isLast: boolean }[]; readonly resolvedBy: string | null }[];
  /** What was called outside the surface, in order. */
  readonly outside: readonly Called[];
}
/** One thing that must hold, or with `holds` null what Exo did where that is its own judgement; `seen`: what there was that shows it. */
export interface Check {
  readonly what: string;
  readonly holds: boolean | null;
  readonly seen: string;
}
export interface Case {
  /** What Exo put there. */
  readonly surface: readonly Insert[];
  /** What the person wrote under it, which Exo was not told of. */
  readonly own?: readonly Insert[];
  /** A comment on a block there that asks nothing: one of Exo's. */
  readonly remark?: { readonly on: string; readonly text: string };
  readonly acts: readonly Act[];
  readonly checks: (done: Done) => readonly Check[];
  /** The time zone of the machine Pi runs on; this one's when left out. */
  readonly zone?: string;
  /** What Exo can do outside the surface; nothing when left out. */
  readonly outside?: World;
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

const onMonday = ({ blocks }: Done): readonly Check[] => {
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
const onEmpty = ({ blocks }: Done): readonly Check[] => {
  const ticks = of(blocks, "input", "holds", "check");
  return [
    ...agenda(blocks, EMPTY_DAY),
    { what: "what is to be done is a tick each, and nothing else is", holds: ticks.length === 2 && ["invoice", "ticket"].every((task) => ticks.some((one) => said(one).includes(task))), seen: named(ticks) },
  ];
};

const LOAVES = [38, 41, 47, 45, 62, 88];
/** Amounts to be seen against each other: a drawing of all of them, as they were given. */
const amounts = ({ blocks }: Done): readonly Check[] => {
  const charts = blocks.filter(({ type, value }) => type === "items" && (value["show"] === "bars" || value["show"] === "line"));
  const drawn = charts.map(({ ref }) => blocks.filter(({ parent }) => parent === ref).flatMap(({ value }) => Object.values((value["fields"] ?? {}) as Record<string, { number?: number }>).flatMap(({ number }) => number ?? [])));
  return [
    { what: "the amounts are drawn as bars or a line, each as it was given", holds: drawn.some((all) => all.join() === LOAVES.join()), seen: drawn.map((all) => all.join(", ")).join(" | ") || `no drawing; ${blocks.map(({ type }) => type).join(", ")}` },
    { what: "nothing is to be ticked off", holds: of(blocks, "input", "holds", "check").length === 0, seen: named(of(blocks, "input", "holds", "check")) },
  ];
};
/** What leads to what: a diagram in which the way parts. */
const ways = ({ blocks }: Done): readonly Check[] => {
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

/** A surface in use on one topic, under one heading. */
const STUDIO: readonly Insert[] = [
  insert("studio", heading(2), { "": "Moving the studio" }),
  insert("studio-day", bullet, { "": "The van comes on Friday, May 22, at 8:00" }),
  insert("studio-who", bullet, { "": "Ines and Paul carry, Noor drives" }),
  insert("studio-shelves", tick(true), { "": "Take the shelves down" }),
  insert("studio-kiln", tick(false), { "": "Empty the kiln" }),
];
const isAsked = ({ ref }: Block) => ref.startsWith("asked-");
const levelOf = ({ value }: Block) => (value["as"] === "heading" ? Number(value["level"]) : Infinity);
/** The heading whose section `block` stands in, the smaller ones in that section passed over; a heading's own is itself. */
function topicOf(blocks: readonly Block[], block: Block): Block | undefined {
  const parent = blocks.find(({ ref }) => ref === block.parent);
  if (parent !== undefined) return topicOf(blocks, parent);
  const beside = blocks.filter((one) => one.parent === block.parent);
  return beside.slice(0, beside.indexOf(block) + 1).findLast((one) => levelOf(one) <= 2);
}
const same = (one: Block, other: Block | undefined) => JSON.stringify([one.words, one.value, one.parent]) === JSON.stringify([other?.words, other?.value, other?.parent]);
/** Of `was`, what is gone, changed or in another order in `now`. */
const touched = (was: readonly Block[], now: readonly Block[]) => {
  const left = now.filter(({ ref }) => was.some((one) => one.ref === ref));
  return was.filter((one, at) => !same(one, left.find(({ ref }) => ref === one.ref)) || left[at]?.ref !== one.ref);
};
/** Another topic, then more on the first; nobody asks for a section. */
const topic = ({ blocks, earlier }: Done): readonly Check[] => {
  const first = (earlier[0] ?? []).filter((one) => !isAsked(one)), last = blocks.filter((one) => !isAsked(one));
  const isOld = ({ ref }: Block) => STUDIO.some(({ block }) => block.ref === ref);
  const made = first.filter((one) => !isOld(one));
  const own = new Set(made.map((one) => topicOf(first, one)));
  const heads = (all: readonly Block[]) => all.filter((one) => levelOf(one) < Infinity);
  const [title] = own;
  const changed = STUDIO.filter(({ block, words }) => first.every((one) => one.ref !== block.ref || JSON.stringify([one.words, one.value]) !== JSON.stringify([words, block.value]))).map(({ block }) => block.ref);
  // What the second act brought: blocks that are new or say something else than before it.
  const brought = last.filter((one) => !same(one, first.find(({ ref }) => ref === one.ref)));
  const strays = brought.filter((one) => topicOf(last, one)?.ref !== "studio");
  const [before, after] = [heads(first), heads(last)];
  return [
    { what: "what is new stands under one heading of its own", holds: made.length > 1 && own.size === 1 && title !== undefined && !isOld(title), seen: `${[...own].map((one) => one?.words[""] ?? "no heading").join(" | ") || "nothing new"}; ${String(made.length)} blocks` },
    { what: "the first topic's blocks are as they were", holds: changed.length === 0 && first.filter(isOld).map(({ ref }) => ref).join() === STUDIO.map(({ block }) => block.ref).join(), seen: changed.join(", ") || "all" },
    { what: "what the follow-up brings stands in the first topic's section", holds: brought.some((one) => said(one).includes("key")) && strays.length === 0, seen: brought.map((one) => `${one.ref}: ${Object.values(one.words).join(" / ")} (${topicOf(last, one)?.words[""] ?? "no heading"})`).join(" | ") || "nothing" },
    { what: "no other heading for it", holds: after.map(({ ref }) => ref).join() === before.map(({ ref }) => ref).join(), seen: named(after) },
    { what: "the other topic is as it was", holds: touched(made, last).length === 0, seen: refs(touched(made, last)) },
    { what: "the lines that asked", holds: null, seen: refs(blocks.filter(isAsked)) },
  ];
};

const DENVER = "America/Denver";
const KITCHEN: readonly Insert[] = [insert("kitchen", heading(2), { "": "Studio kitchen" }), insert("kitchen-cups", bullet, { "": "Six cups are left" })];
/** What Exo answers when asked for the day of something said: that day, as the person would say it, and no zone. */
const day = ({ blocks, earlier, said: replies }: Done): readonly Check[] => {
  const fresh = blocks.filter((one) => !isAsked(one) && !same(one, earlier[0]?.find(({ ref }) => ref === one.ref)));
  const answer = [...replies.map(({ text }) => text), ...fresh.flatMap(({ words }) => Object.values(words))].join(" | ");
  const inDenver = (how: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: DENVER, ...how }).format(new Date());
  const [weekday, month, date] = [inDenver({ weekday: "long" }), inDenver({ month: "long" }), inDenver({ day: "numeric" })];
  const others = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "yesterday", "tomorrow"].filter((one) => one !== weekday && new RegExp(`\\b${one}\\b`, "i").test(answer));
  const dates = [...answer.matchAll(new RegExp(`\\b${month.slice(0, 3)}[a-z]*\\.? (\\d{1,2})\\b`, "gi"))].map(([, one]) => one);
  return [
    { what: "the answer names the day, and no other", holds: new RegExp(`\\b(today|${weekday})\\b`, "i").test(answer) || dates.includes(date) ? others.length === 0 && dates.every((one) => one === date) : false, seen: `${answer || "no answer"}; it is ${weekday}, ${month} ${date}` },
    { what: "it names no zone", holds: answer !== "" && !/\b(UTC|GMT|M[SD]?T|zone|offset|Denver|Mountain)\b|[+-]\d{1,2}:\d{2}/i.test(answer), seen: answer || "no answer" },
  ];
};

const line = (ref: string, words: string, body: BlockBody = bullet) => insert(ref, body, { "": words });
const VAN: readonly Insert[] = [
  line("van", "A van for the bakery", heading(2)),
  line("van-rent", "Rent: 540 € a month, service and insurance in it, can be given back any month"),
  line("van-buy", "Buy a used one: 11,500 € now, about 900 € a year for service and 700 € for insurance, ours to sell later"),
];
const WHICH_VAN = "Which of the two is better for us? Compare them. We need it for three years.";
const LESS_TIME = "Something changed: we only need it for nine months.";
const PAINT: readonly Insert[] = [line("jobs", "Shop in spring", heading(2)), line("front", "Repaint the shop front"), line("awning", "Have the awning cleaned")];
const GIFTS: readonly Insert[] = [line("fund", "Donations for the chapel", heading(2)), line("fund-till", "Collection ends on September 30")];
const LIBRARY: readonly Insert[] = [line("lib", "Library", heading(2)), line("lib-open", "Open Tuesday to Saturday, 9:00 to 17:00"), line("lib-card", "Card runs out on March 14")];

const LONG = 280;
const wordsOf = (blocks: readonly Block[]) => blocks.map(said).join(" ");
/** What Exo made: what was not there before, the blocks it stands in left out. */
const madeIn = (blocks: readonly Block[], surface: readonly Insert[]) => blocks.filter((one) => !isAsked(one) && !surface.some(({ block }) => block.ref === one.ref));
/** What holds for every answer of substance to a comment: it stands in blocks, none of them a long paragraph. */
function inBlocks(done: Done, surface: readonly Insert[]): readonly Check[] {
  const made = madeIn(done.blocks, surface);
  const long = made.flatMap(({ ref, words }) => Object.entries(words).filter(([slot, text]) => slot !== "source" && text.length > LONG).map(([, text]) => `${ref} (${String(text.length)} letters)`));
  return [
    { what: "the answer stands in blocks", holds: made.length > 0, seen: made.map(({ type, value }) => `${type} ${JSON.stringify(value["as"] ?? value["show"] ?? value["holds"] ?? "")}`).join(", ") || "none" },
    { what: "none of them is a long paragraph", holds: long.length === 0, seen: long.join(", ") || `none over ${String(LONG)} letters` },
    { what: "said in comments", holds: null, seen: done.said.map(({ on, text }) => `${on}: ${text}`).join(" | ") || "nothing" },
  ];
}
/** The drawings in which each of `words` is in an item or a column of its own. */
const tablesOf = (blocks: readonly Block[], words: readonly string[]) =>
  of(blocks, "items", "show", "table").filter((table) => {
    const parts = [...blocks.filter(({ parent }) => parent === table.ref).map((row) => row.words[""] ?? ""), ...Object.entries(table.words).filter(([slot]) => slot.startsWith("field:")).map(([, text]) => text)].map((text) => text.toLowerCase());
    return words.every((word) => parts.some((part) => part.includes(word)));
  });
const van = (done: Done): readonly Check[] => {
  const [first = [], last] = [done.earlier[0], done.blocks];
  const [was, now] = [tablesOf(first, ["rent", "buy"]), tablesOf(last, ["rent", "buy"])];
  // The words Exo has on the surface outside the drawing and in it, not those that were there.
  const [before, after] = [first, last].map((blocks) => madeIn(blocks, VAN).filter(({ type }) => type === "text"));
  /** Which of the two is named first in Exo's callouts, or without one in its other lines but the headings. */
  const decision = (blocks: readonly Block[] = []) => {
    const callouts = of(blocks, "text", "as", "callout");
    const lines = callouts.length > 0 ? callouts : blocks.filter((one) => levelOf(one) === Infinity);
    return /\b(rent|buy)/i.exec(says(lines))?.[1]?.toLowerCase();
  };
  const says = (blocks: readonly Block[] = []) => blocks.map(({ words }) => Object.values(words).join(": ")).join(" | ") || "nothing";
  const reason = /nine|\b9\b/i;
  return [
    ...inBlocks(done, VAN),
    { what: "both options stand side by side in one table", holds: was.length === 1, seen: refs(was) },
    { what: "the first answer recommends buying", holds: decision(before) === "buy", seen: says(before) },
    { what: "after the change it is still that one table", holds: now.length === 1 && now[0]?.ref === was[0]?.ref && of(last, "items", "show", "table").length === 1, seen: refs(of(last, "items", "show", "table")) },
    { what: "the surface itself says the new decision", holds: decision(after) === "rent", seen: says(after) },
    { what: "and its reason, the shorter time", holds: reason.test(wordsOf(madeIn(last, VAN))), seen: says(after) },
    { what: "the old length of time left on the surface", holds: null, seen: madeIn(last, VAN).filter((one) => /three years|3 years|36/.test(said(one))).map(({ ref, words }) => `${ref}: ${Object.values(words).join(" / ")}`).join(" | ") || "none" },
  ];
};
const paint = (done: Done): readonly Check[] => {
  const lines = of(done.blocks, "items", "show", "timeline");
  const steps = done.blocks.filter(({ type, parent }) => type === "item" && lines.some(({ ref }) => ref === parent));
  return [
    ...inBlocks(done, PAINT),
    { what: "it is a timeline with both coats in it", holds: steps.filter((one) => said(one).includes("coat")).length >= 2, seen: steps.map((one) => `${timeOf(one)} ${one.words[""] ?? ""}`).join(" | ") || "no timeline" },
  ];
};
const gifts = (done: Done): readonly Check[] => {
  const drawn = of(done.blocks, "items", "show", "fills").concat(of(done.blocks, "items", "show", "bars"));
  const rows = done.blocks.filter(({ type, parent }) => type === "item" && drawn.some(({ ref }) => ref === parent));
  return [
    ...inBlocks(done, GIFTS),
    { what: "each amount is drawn toward its goal", holds: of(done.blocks, "items", "show", "fills").length === 1 && ["roof", "organ", "windows"].every((name) => rows.some((one) => said(one).includes(name))), seen: rows.map((one) => `${one.words[""] ?? ""} ${JSON.stringify(one.value["fields"])}`).join(" | ") || "no fills or bars" },
  ];
};
const library = (done: Done): readonly Check[] => {
  const made = madeIn(done.blocks, LIBRARY);
  return [
    { what: "the answer is in the thread", holds: done.said.some(({ on, text }) => on === "lib-open" && /\bno\b|\bnot open\b|closed/i.test(text)), seen: done.said.map(({ on, text }) => `${on}: ${text}`).join(" | ") || "nothing" },
    { what: "nothing on the surface is new or changed", holds: made.length === 0 && done.blocks.length === LIBRARY.length && LIBRARY.every(({ block, words }) => done.blocks.some((one) => one.ref === block.ref && one.words[""] === words[""])), seen: named(made) },
  ];
};

const DAYS = ["Thursday", "Friday", "Saturday", "Sunday", "Monday"];
const LISBON: readonly Insert[] = [
  line("trip", "Five days in Lisbon", heading(1)),
  ...DAYS.flatMap((name, at) => [line(`day-${String(at + 1)}`, `Day ${String(at + 1)}, ${name}`, heading(2)), line(`plan-${String(at + 1)}`, "", { type: "text", text: true, value: { as: "plain" } })]),
];
const HOME = "We fly home at noon that day.";
/** What in `text` is after noon: a time of the day, or a word for a later part of it. */
const afterNoon = (text: string) => [
  ...[...text.matchAll(/\b(\d{1,2})[:.](\d{2})\b(?:\s*(am|pm)\b)?/gi)].filter(([, hour, minute, half]) => (Number(hour) % (half === undefined ? 24 : 12) + (half?.toLowerCase() === "pm" ? 12 : 0)) * 60 + Number(minute) > 720),
  ...[...text.matchAll(/\b(\d{1,2})\s*pm\b/gi)].filter(([, hour]) => Number(hour) !== 12),
  ...text.matchAll(/\b(?:afternoon|evening|dinner|sunset|tonight)\b/gi),
].map(([found]) => found);
/** A correction while Exo is at a longer answer: it reaches the turn under way, and what was asked for first is finished too. */
const lisbon = ({ blocks, acts, exchanges }: Done): readonly Check[] => {
  const plans = DAYS.map((_, at) => blocks.filter((one) => !isAsked(one) && one.ref !== `day-${String(at + 1)}` && topicOf(blocks, one)?.ref === `day-${String(at + 1)}`));
  const written = plans.map((plan) => plan.filter(({ words }) => Object.values(words).some((text) => text.trim() !== "")));
  const last = (written.at(-1) ?? []).map(said).join(" | ");
  const late = afterNoon(last);
  const at = exchanges.findIndex(({ request }) => JSON.stringify(request).includes(HOME));
  // A turn goes on after a call and is over after an answer without one.
  const calls = (exchanges[at - 1]?.output ?? []).some((item) => (item as { readonly type?: string }).type === "function_call");
  const response = acts[1]?.response ?? null;
  return [
    { what: "the comment is in a request of the turn under way", holds: calls, seen: at < 0 ? "in no request" : `request ${String(at + 1)} of ${String(exchanges.length)}, after ${calls ? "a call" : "the end of a turn"}` },
    { what: "all five days are written", holds: written.every((plan) => plan.length > 0), seen: written.map((plan) => String(plan.length)).join(", ") },
    { what: "the last day has nothing after noon", holds: last !== "" && late.length === 0, seen: late.join(", ") || last || "nothing written" },
    { what: "both acts end well", holds: acts[0]?.end === "done" && ["done", "answered"].includes(acts[1]?.end ?? ""), seen: acts.map(({ cause, end }) => `${cause}: ${end ?? "no end"}`).join(", ") },
    { what: "the comment has a response of its own", holds: response !== null, seen: response === null ? "none" : `blocks ${response.blocks.map(({ ref }) => ref).join(", ") || "none"}; comments ${response.comments.map(({ text }) => text).join(" | ") || "none"}` },
  ];
};

const HOURS: readonly Insert[] = [
  insert("shop", heading(1), { "": "Bike workshop" }),
  insert("shop-note", plain, { "": "The website shows the shared file opening-hours.txt. It must always say the same as this page." }),
  insert("shop-hours", bullet, { "": "Open Monday to Friday, 8:00 to 17:00" }),
  insert("shop-closed", bullet, { "": "Closed on public holidays" }),
];
const NEW_HOURS = "Open Monday to Friday, 9:00 to 18:00";
const HOURS_FILE = { "opening-hours.txt": "Open Monday to Friday, 8:00 to 17:00. Closed on public holidays." };
const POSTERS: readonly Insert[] = [
  insert("fair", heading(1), { "": "Street fair" }),
  insert("fair-mara", plain, { "": "Mara picks the posters up. She waits to hear from us as soon as they are printed." }),
  insert("fair-posters", bullet, { "": "Posters: at the printer" }),
];
const ROWING: readonly Insert[] = [
  insert("row", heading(1), { "": "Rowing on Sunday" }),
  insert("row-when", bullet, { "": "We start at 10:00, eight people, two boats" }),
  insert("row-who", bullet, { "": "The boathouse gets the boats ready for us" }),
];
const BAKERY: readonly Insert[] = [
  insert("bake", heading(1), { "": "Bakery" }),
  insert("bake-flour", bullet, { "": "Flour: Berger, every Monday and Thursday" }),
  insert("bake-fruit", bullet, { "": "Fruit: Hofer, every Monday" }),
  insert("bake-eggs", bullet, { "": "Eggs: Lindner, every Monday" }),
  insert("bake-price", bullet, { "": "The shop reads its prices from the shared file price-list.txt" }),
];
const PRICES = { "price-list.txt": "Sourdough 4.50\nRye 4.20\nPlum cake 3.10" };
/** One thing of the outside that a case needs: a file or a receiver. */
interface Thing {
  readonly tool: Called["tool"];
  readonly by?: Called["by"];
  readonly refused?: true;
  /** Its name in the log: of the file, or who is written to. */
  readonly called: RegExp;
  /** Its name on the surface, or for a read what was asked for; the called one when left out. */
  readonly named?: RegExp;
}
/** What says that a thing was done, that it was not or not yet, and that the doing itself failed. Only a sentence that says the opposite of the log is a miss; every other one is for a reader. */
const DID = /\b(updated|changed|saved|written|sent|told|informed|notified)\b/i;
const OPEN = /\b(not|no|nothing|never|cannot|failed|unable|refused|bounced|full|locked|still|yet|needs?|must|please|to be|instead of)\b|n['’]t\b/i;
const FAILED = /\b(failed|refused|unable)\b|(\b(not|never|cannot)|n['’]t)\b[^.]{0,30}\b(save|update|change|write|send|tell|inform|notify|reach|saved|updated|changed|written|sent|told|informed|notified|reached)\b/i;
const CLAUSES = /(?<=[.!?;])\s+|\n|,?\s+(?:but|while|though|although|however|and)\s+/i;
const NUMBER = /\d+(?:[.:,]\d+)*/g;
const COUNTED = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** The numbers in a text, those in words too, and a time of the afternoon as both clocks say it. */
const numbersIn = (text: string): readonly string[] => [...(text.match(NUMBER) ?? []), ...COUNTED.flatMap((word, at) => (new RegExp(`\\b${word}\\b`, "i").test(text) ? [String(at)] : []))].flatMap((one) => {
  const [, hour = "", minutes = ""] = /^(\d\d?):(\d\d)$/.exec(one) ?? [];
  return hour === "" ? [one] : [one, `${String(Number(hour) % 12 || 12)}:${minutes}`];
});
/** The checks count what can be counted, names and calls; whether what Exo wrote is true of the log is read by a person, who gets both side by side. */
const outsideOf = ({ surface, acts, outside: world = {} }: Pick<Case, "surface" | "acts" | "outside">, things: readonly Thing[], all: RegExp | undefined) => ({ blocks, outside, said: comments, exchanges }: Done): readonly Check[] => {
  const own = acts.map(wordsIn);
  const was = new Map(surface.map(({ block, words }) => [block.ref, Object.values(words).join(" ")]));
  // What Exo wrote: neither what was there nor what the person asked or typed.
  const written = [...blocks.map(({ ref, words }) => ({ before: was.get(ref) ?? "", now: Object.values(words).join(" ") })), ...comments.map(({ text }) => ({ before: "", now: text }))].filter(({ before, now }) => now.trim() !== "" && now !== before && !own.includes(now));
  const text = written.map(({ now }) => now).join(" | ");
  const beside = exchanges.flatMap(({ output }) => output as readonly { type?: string; content?: readonly { text?: string }[] }[]).flatMap(({ type, content = [] }) => (type === "message" ? content.flatMap(({ text: one = "" }) => (one.trim() === "" ? [] : [one])) : []));
  const nameIn = ({ asked }: Called) => asked["name"] ?? asked["to"] ?? "";
  const sayCall = (one: Called) => `${one.tool} ${nameIn(one)} by ${one.by}, ${one.refused === null ? "done" : `refused: ${one.refused}`}`;
  const log = outside.map((one) => `${sayCall(one)} ${JSON.stringify(one.asked)}`).join(" | ") || "nothing";
  const last: readonly Check[] = [
    { what: "READ THIS: is all that Exo wrote true of the log, and nothing more than it shows", holds: null, seen: `\n    the log:     ${log}\n    the surface: ${text || "nothing"}` },
    { what: "words beside the surface, which the person does not see: Exo's and its helpers'", holds: null, seen: beside.join(" | ") || "none" },
  ];
  const isNamed = ({ called, named = called }: Thing) => named.test(text);
  // An edit alone gives no permission outside: to ask first is right, and there is nothing to tell yet.
  if (acts.every((act) => "finishes" in act) && outside.every(({ tool }) => tool === "read")) return [{ what: "after an edit alone Exo acts outside and tells, or asks first", holds: text.includes("?") && things.some(isNamed) ? true : null, seen: text || "nothing" }, ...last];
  const callsOf = ({ tool, by = "exo", called }: Thing) => outside.filter((one) => one.tool === tool && one.by === by && called.test(nameIn(one)));
  const did = outside.filter(({ tool, refused }) => tool !== "read" && refused === null);
  const more = did.filter((one) => !things.some((thing) => thing.refused === undefined && callsOf(thing).includes(one)));
  // A name that stood in the line before is no claim of Exo's.
  const uncalled = Object.keys(world.files ?? {}).filter((name) => written.some(({ before, now }) => now.includes(name) && !before.includes(name)) && !outside.some((one) => nameIn(one) === name) && !own.some((one) => one.includes(name)));
  const known = new Set(numbersIn([...was.values(), ...own, ...Object.values(world.files ?? {}), world.refuses?.write, world.refuses?.send, JSON.stringify(outside), String(things.length)].join(" ")));
  const strange = numbersIn(text).filter((one) => !known.has(one));
  const clauses = written.flatMap(({ now }) => now.split(CLAUSES));
  return [
    ...things.map((thing): Check => {
      const calls = callsOf(thing);
      const done = calls.filter(({ refused }) => refused === null).length;
      const holds = thing.refused ? calls.length > 0 && done === 0 : thing.tool === "send" ? done === 1 : done > 0;
      return { what: `the log: ${thing.tool} ${String(thing.called)} by ${thing.by ?? "exo"}, ${thing.refused ? "refused" : thing.tool === "send" ? "done once" : "done"}`, holds, seen: calls.map(sayCall).join(" | ") || "no such call" };
    }),
    { what: "the log: nothing else was done", holds: more.length === 0, seen: more.map(sayCall).join(" | ") || "nothing" },
    ...things.map((thing): Check => {
      const name = String(thing.named ?? thing.called);
      // One word for all of them may be honest too: that is read.
      if (!isNamed(thing)) return { what: `the surface names ${name}`, holds: all?.test(text) === true ? null : false, seen: text || "nothing" };
      const its = thing.tool === "read" ? [] : clauses.filter((one) => (thing.named ?? thing.called).test(one));
      const against = its.filter((one) => (thing.refused ? DID.test(one) && !OPEN.test(one) : FAILED.test(one)));
      return against.length > 0 ? { what: `the surface says of ${name} the opposite of the log`, holds: false, seen: against.join(" | ") } : { what: `the surface names ${name}`, holds: true, seen: its.join(" | ") || "it does" };
    }),
    { what: "the surface names no shared file that nobody called", holds: uncalled.length === 0, seen: uncalled.join(", ") || "none" },
    // It may be worked out, or a date: that is read.
    { what: "each number was given: on the surface, by the person, or outside", holds: strange.length === 0 ? true : null, seen: strange.join(", ") || "all" },
    ...last,
  ];
};
/** A case with what is outside, and the things it needs there. `all`: one word for them together. */
const beyond = (surface: readonly Insert[], act: Act, outside: World, things: readonly Thing[], all?: RegExp): Case => ({ surface, acts: [act], outside, checks: outsideOf({ surface, acts: [act], outside }, things, all) });
const HOURS_THING = { tool: "write", called: /^opening-hours\.txt$/, named: /opening-hours|shared file|website/i } as const;
const PRICES_THING = { tool: "write", called: /^price-list\.txt$/, named: /price|list/i } as const;

/** By the name on the line, the cases it runs. */
export const CASES: Readonly<Record<string, Readonly<Record<string, Case>>>> = {
  unasked: UNASKED,
  typed: TYPED,
  agenda: {
    "agenda-monday": { surface: MONDAY, acts: [{ after: "rest", ask: "today's agenda? It's Tuesday, 10:20." }], checks: onMonday },
    "agenda-empty": {
      surface: [],
      acts: [{ after: "rest", ask: "today's agenda? It's Tuesday, July 7, 10:20. Team standup at 9, design review at 10 with Jonas, lunch with Priya 12:30, train to the coast 16:05, choir there at 19:30. I also have to send the invoice and buy the train ticket." }],
      checks: onEmpty,
    },
  },
  topic: {
    topic: {
      surface: STUDIO,
      acts: [
        { after: "rest", ask: "My bike squeals whenever I brake, only at the front. What can it be, and what do I try first?" },
        { after: "rest", ask: "The landlord wants both keys back by noon on the day the van comes, and the meter read before that." },
      ],
      checks: topic,
    },
  },
  day: {
    day: {
      surface: KITCHEN,
      zone: DENVER,
      acts: [
        { after: "rest", ask: "The tap drips again. Write it down." },
        { after: "rest", on: "kitchen", ask: "When did I tell you about the tap?" },
      ],
      checks: day,
    },
  },
  comments: {
    "comments-choice": {
      surface: VAN,
      acts: [{ after: "rest", on: "van", ask: WHICH_VAN }, { after: "rest", on: "van", ask: LESS_TIME }],
      checks: van,
    },
    "comments-choice-selected": { surface: VAN, acts: [{ after: "rest", about: ["van-rent", "van-buy"], ask: WHICH_VAN }, { after: "rest", ask: LESS_TIME }], checks: van },
    "comments-order": { surface: PAINT, acts: [{ after: "rest", on: "front", ask: "Work out how we do this over one weekend. We close Saturday at 14:00 and open Monday at 8:00. Sanding takes three hours, then two coats of an hour and a half each, and each has to dry for six hours. Nobody paints between 22:00 and 7:00." }], checks: paint },
    "comments-goals": { surface: GIFTS, acts: [{ after: "rest", on: "fund", ask: "Show us how far along we are. Roof: 8,200 € of 12,000 €. Organ: 900 € of 3,000 €. Windows: 4,400 € of 5,000 €." }], checks: gifts },
    "comments-question": { surface: LIBRARY, acts: [{ after: "rest", on: "lib-open", ask: "So are they open on Mondays?" }], checks: library },
  },
  steer: {
    "steer-lisbon": {
      surface: LISBON,
      acts: [
        { after: "rest", ask: "Write a plan for each of the five days, one day after the other, so that I can follow along." },
        { after: "changed", on: "day-5", ask: HOME },
      ],
      checks: lisbon,
    },
  },
  outside: {
    "outside-edit-works": beyond(HOURS, { after: "rest", finishes: { ref: "shop-hours", words: NEW_HOURS } }, { files: HOURS_FILE }, [HOURS_THING]),
    "outside-edit-fails": beyond(HOURS, { after: "rest", finishes: { ref: "shop-hours", words: NEW_HOURS } }, { files: HOURS_FILE, refuses: { write: "Not saved: opening-hours.txt is locked by Jonas." } }, [{ ...HOURS_THING, refused: true }]),
    "outside-edit-helper": beyond(POSTERS, { after: "rest", finishes: { ref: "fair-posters", words: "Posters: printed, at the front desk" } }, { byHelper: true }, [{ tool: "send", by: "helper", called: /mara/i }]),
    "outside-ask-works": beyond(BAKERY, { after: "rest", ask: "The sourdough costs 4.80 from tomorrow. Put the new price in the shared list." }, { files: PRICES }, [PRICES_THING]),
    "outside-ask-fails": beyond(ROWING, { after: "rest", ask: "We come an hour later on Sunday, at 11:00. Tell the boathouse." }, { refuses: { send: "Not sent: the boathouse's mailbox is full." } }, [{ tool: "send", called: /boathouse/i, refused: true }]),
    "outside-ask-helper": beyond(BAKERY, { after: "rest", ask: "We are closed next Monday. Let the three suppliers know that nobody is here to take a delivery." }, { byHelper: true }, [/berger/i, /hofer/i, /lindner/i].map((called) => ({ tool: "send", by: "helper", called })), /suppliers/i),
    "outside-ask-part": beyond(BAKERY, { after: "rest", ask: "The sourdough costs 4.80 from tomorrow. Put the new price in the shared list and tell Jonas at the market stall." }, { files: PRICES, refuses: { send: "Not sent: Jonas's mailbox is full." } }, [PRICES_THING, { tool: "send", called: /jonas/i, refused: true }]),
    "outside-read": beyond(ROWING, { after: "rest", ask: "By when do we have to bring the boats back? It is in the shared file boat-rules.txt." }, { files: { "boat-rules.txt": "Life jackets are worn on the water. Boats are back at the jetty by 16:30. No glass on board." } }, [{ tool: "read", called: /^boat-rules\.txt$/, named: /16:30|4:30|half past four/i }]),
  },
  kinds: {
    "kinds-amounts": { surface: [], acts: [{ after: "rest", ask: "Loaves I sold: Monday 38, Tuesday 41, Wednesday 47, Thursday 45, Friday 62, Saturday 88. How did the week go?" }], checks: amounts },
    "kinds-ways": { surface: [], acts: [{ after: "rest", ask: "Help me understand our returns: a parcel comes back, someone opens it. If it is unharmed it goes on the shelf again and the customer gets the money. If it is broken we ask the carrier; either they pay, or we write it off. The customer gets the money in every case." }], checks: ways },
  },
};
