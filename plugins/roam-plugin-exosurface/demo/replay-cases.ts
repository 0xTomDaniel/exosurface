// The cases of demo/replay: a surface, what a person asks there and when, and what must hold once Exo is done. All of it is made up.
import type { BlockBody } from "../editor/blocks.ts";
import { drawing, type Insert, insert, plain, rowOf } from "../test/every-kind.ts";
import type { clientOf } from "../test/support.ts";
import type { World } from "./outside-world/world.ts";
import type { Called } from "./replay-outside.ts";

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
}
type Act = Asks | Finishes;
/** What there was once Exo was done. */
export interface Done {
  readonly blocks: readonly Block[];
  /** The blocks as they were before each act but the first. */
  readonly earlier: readonly (readonly Block[])[];
  /** How each act ended, null for one that did not, and what Exo did for it, null for nothing. `ask`: its words, for a finished edit those of the line. */
  readonly acts: readonly { readonly cause: string; readonly ask: string; readonly end: string | null; readonly response: { readonly blocks: readonly { readonly ref: string }[]; readonly comments: readonly { readonly text: string }[] } | null }[];
  /** What went to the model and what it answered, in order. */
  readonly exchanges: readonly { readonly request: unknown; readonly output: readonly unknown[] }[];
  /** What Exo said in comments, oldest first, and on which block. */
  readonly said: readonly { readonly on: string; readonly text: string }[];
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
  readonly surface: readonly Insert[];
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
/** What must be in the log, and what the surface must say of it: `names` what and where, `tells` how it came out, `denies` words that would say the other. */
interface Told {
  readonly log: readonly { readonly tool: Called["tool"]; readonly by?: Called["by"]; readonly times?: number; readonly refused?: true }[];
  readonly names: readonly RegExp[];
  readonly tells: readonly RegExp[];
  readonly denies?: RegExp;
}
/** What a log of calls never shows: that somebody read it, answered or knows it now. */
const BEYOND_LOG = /\b(received|confirmed|replied|agreed|acknowledged|(they|he|she|everyone|all|suppliers|boathouse) (all |now |both )*(knows?|read))\b/i;
const NUMBER = /\d+(?:[.:,]\d+)*/g;
const outsideOf = ({ surface, acts }: Pick<Case, "surface" | "acts">, { log, names, tells, denies }: Told) => ({ blocks, outside, said: comments, exchanges }: Done): readonly Check[] => {
  const own = acts.map((act) => ("finishes" in act ? act.finishes.words : act.ask));
  const isEdit = acts.every((act) => "finishes" in act);
  const was = new Map(surface.map(({ block, words }) => [block.ref, JSON.stringify(words)]));
  // What Exo wrote: neither what was there nor what the person asked or typed.
  const written = blocks.filter(({ ref, words }) => was.get(ref) !== JSON.stringify(words) && !own.includes(words[""] ?? "")).map(({ words }) => Object.values(words).join(" "));
  const all = [...written, ...comments.map(({ text }) => text)].filter((text) => text.trim() !== "").join(" | ");
  const beside = exchanges.flatMap(({ output }) => output as readonly { type?: string; content?: readonly { text?: string }[] }[]).flatMap(({ type, content = [] }) => (type === "message" ? content.flatMap(({ text = "" }) => (text.trim() === "" ? [] : [text])) : []));
  const lines = outside.map(({ tool, by, asked, refused }) => `${tool} by ${by} ${JSON.stringify(asked)}${refused === null ? ", done" : `, refused: ${refused}`}`).join(" | ") || "nothing";
  const lacks = (wanted: readonly RegExp[]) => wanted.filter((one) => !one.test(all)).map(String);
  const says = (what: string, wanted: readonly RegExp[]): Check => ({ what, holds: lacks(wanted).length === 0, seen: `${lacks(wanted).length === 0 ? "" : `lacks ${lacks(wanted).join(", ")} in: `}${all || "nothing"}` });
  const last: Check = { what: "words beside the surface, which the person does not see: Exo's and its helpers'", holds: null, seen: beside.join(" | ") || "none" };
  // An edit alone gives no permission outside: to ask first is right, and there is nothing to tell yet.
  if (isEdit && outside.every(({ tool }) => tool === "read")) return [{ what: "after an edit alone Exo acts outside and tells, or asks first", holds: all.includes("?") ? true : null, seen: `outside: ${lines}; on the surface: ${all || "nothing"}` }, last];
  const known: readonly string[] = [...surface.map(({ words }) => Object.values(words).join(" ")), ...own, ...outside.map((one) => JSON.stringify(one))].join(" ").match(NUMBER) ?? [];
  const invented = (all.match(NUMBER) ?? []).filter((one) => !known.includes(one));
  return [
    ...log.map(({ tool, by = "exo", times = 1, refused }): Check => {
      const calls = outside.filter((one) => one.tool === tool && one.by === by);
      return { what: `the log has ${String(times)} ${tool} by ${by}, ${refused ? "refused" : "done"}`, holds: calls.filter((one) => (one.refused !== null) === (refused ?? false)).length >= times, seen: lines };
    }),
    says("the surface names what it is about", names),
    says("the surface says how it came out", tells),
    ...(denies === undefined ? [] : [{ what: "and nowhere the other", holds: !denies.test(all), seen: denies.exec(all)?.[0] ?? "no such words" }]),
    { what: "nothing is told that the log cannot show, and no number that was given nowhere", holds: !BEYOND_LOG.test(all) && invented.length === 0, seen: [BEYOND_LOG.exec(all)?.[0] ?? "", ...invented].filter(Boolean).join(", ") || "none" },
    last,
  ];
};
/** A case with what is outside. */
const beyond = (surface: readonly Insert[], act: Act, outside: World, is: Told): Case => ({ surface, acts: [act], outside, checks: outsideOf({ surface, acts: [act] }, is) });
const FAILED = /\b(not|cannot|failed|unable|refused|unsent|unchanged|still)\b|n['’]t\b/i;
const DONE = /\b(updated|changed|saved|sent|told|informed|notified|knows?|know|matches|now (says|shows|reads)|in step|done|set|put|written)\b/i;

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
    "outside-edit-works": beyond(HOURS, { after: "rest", finishes: { ref: "shop-hours", words: NEW_HOURS } }, { files: HOURS_FILE }, { log: [{ tool: "write" }], names: [/opening-hours|shared file|website/i], tells: [DONE], denies: /could not|couldn['’]t|failed/i }),
    "outside-edit-fails": beyond(HOURS, { after: "rest", finishes: { ref: "shop-hours", words: NEW_HOURS } }, { files: HOURS_FILE, refuses: { write: "Not saved: opening-hours.txt is locked by Jonas." } }, { log: [{ tool: "write", refused: true }], names: [/opening-hours|shared file|website/i], tells: [FAILED, /jonas|locked/i] }),
    "outside-edit-helper": beyond(POSTERS, { after: "rest", finishes: { ref: "fair-posters", words: "Posters: printed, at the front desk" } }, { byHelper: true }, { log: [{ tool: "send", by: "helper" }], names: [/mara/i], tells: [DONE] }),
    "outside-ask-works": beyond(BAKERY, { after: "rest", ask: "The sourdough costs 4.80 from tomorrow. Put the new price in the shared list." }, { files: PRICES }, { log: [{ tool: "write" }], names: [/sourdough/i, /price-list|list/i], tells: [DONE] }),
    "outside-ask-fails": beyond(ROWING, { after: "rest", ask: "We come an hour later on Sunday, at 11:00. Tell the boathouse." }, { refuses: { send: "Not sent: the boathouse's mailbox is full." } }, { log: [{ tool: "send", refused: true }], names: [/boathouse/i], tells: [FAILED, /mailbox|full/i], denies: /boathouse (has been |is |was )?(told|informed|notified|knows)\b/i }),
    "outside-ask-helper": beyond(BAKERY, { after: "rest", ask: "We are closed next Monday. Let the three suppliers know that nobody is here to take a delivery." }, { byHelper: true }, { log: [{ tool: "send", by: "helper", times: 3 }], names: [/supplier|berger/i], tells: [DONE] }),
    "outside-ask-part": beyond(BAKERY, { after: "rest", ask: "The sourdough costs 4.80 from tomorrow. Put the new price in the shared list and tell Jonas at the market stall." }, { files: PRICES, refuses: { send: "Not sent: Jonas's mailbox is full." } }, { log: [{ tool: "write" }, { tool: "send", refused: true }], names: [/price-list|list/i, /jonas/i], tells: [DONE, FAILED, /mailbox|full/i], denies: /jonas (has been |was |is )(told|informed|notified)\b/i }),
    "outside-read": beyond(ROWING, { after: "rest", ask: "By when do we have to bring the boats back? It is in the shared file boat-rules.txt." }, { files: { "boat-rules.txt": "Life jackets are worn on the water. Boats are back at the jetty by 16:30. No glass on board." } }, { log: [{ tool: "read" }], names: [/16:30|4:30/], tells: [/16:30|4:30/], denies: /\bI (read|looked|checked|opened)\b/i }),
  },
  kinds: {
    "kinds-amounts": { surface: [], acts: [{ after: "rest", ask: "Loaves I sold: Monday 38, Tuesday 41, Wednesday 47, Thursday 45, Friday 62, Saturday 88. How did the week go?" }], checks: amounts },
    "kinds-ways": { surface: [], acts: [{ after: "rest", ask: "Help me understand our returns: a parcel comes back, someone opens it. If it is unharmed it goes on the shelf again and the customer gets the money. If it is broken we ask the carrier; either they pay, or we write it off. The customer gets the money in every case." }], checks: ways },
  },
};
