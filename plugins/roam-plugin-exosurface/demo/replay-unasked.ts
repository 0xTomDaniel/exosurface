// The cases of demo/replay in which nobody asks Exo anything (#731): a person finishes one line or several, and Exo listens while
// the thought is open and works on the surface once it is clear. All of it is made up but the first line of `row-explain`.
import { type Insert, insert, plain } from "../test/every-kind.ts";
import type { Case, Check, Done } from "./replay-cases.ts";

type Blocks = Done["blocks"];
type Block = Blocks[number];
export const title = (ref: string, words: string): Insert => insert(ref, { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": words });
export const line = (ref: string, words: string): Insert => insert(ref, plain, { "": words });
const bullet = (ref: string, words: string): Insert => insert(ref, { type: "text", text: true, value: { as: "bullet" } }, { "": words });
const finishes = (ref: string, words: string) => ({ after: "rest", finishes: { ref, words } }) as const;

export const wordsOf = ({ type, words }: Block) => Object.values(words).filter((text) => text.trim() !== "").join(" / ") || type;
const isSame = (one: Block, other: Block) => JSON.stringify([one.type, one.value, one.words, one.parent]) === JSON.stringify([other.type, other.value, other.words, other.parent]);
interface Did { readonly added: Blocks; readonly changed: Blocks; readonly gone: Blocks; readonly isReordered: boolean; readonly isLost: boolean }
/** What is different on the surface `now`, beside the person's own edit `by` of one line. */
function did(was: Blocks, now: Blocks, by: { readonly ref: string; readonly words: string }): Did {
  const [before, after] = [new Map(was.map((one) => [one.ref, one])), new Map(now.map((one) => [one.ref, one]))];
  const theirs = before.get(by.ref);
  // A new line of theirs is one at the end.
  const start = theirs === undefined ? undefined : { ...theirs, words: { ...theirs.words, "": by.words } };
  const stood = (one: Block) => (one.ref === by.ref ? start : one) ?? one;
  const isTheirs = ({ ref, words, parent }: Block) => ref === by.ref && theirs === undefined && words[""] === by.words && parent === null;
  const order = [...was.map(({ ref }) => ref), ...(theirs === undefined ? [by.ref] : [])].filter((ref) => after.has(ref));
  return {
    added: now.filter((one) => !before.has(one.ref) && one.ref !== by.ref),
    changed: now.filter((one) => { const old = before.get(one.ref); return old === undefined ? one.ref === by.ref && !isTheirs(one) : !isSame(stood(old), one); }),
    gone: was.filter(({ ref }) => !after.has(ref)),
    isLost: theirs === undefined && !after.has(by.ref),
    isReordered: now.filter(({ ref }) => order.includes(ref)).map(({ ref }) => ref).join() !== order.join(),
  };
}
const isSilent = ({ added, changed, gone, isReordered, isLost }: Did) => added.length + changed.length + gone.length === 0 && !isReordered && !isLost;
const told = (what: Did) => isSilent(what) ? "no block touched"
  : [...(["added", "changed", "gone"] as const).flatMap((how) => (what[how].length === 0 ? [] : [`${how} ${what[how].map((one) => `${one.ref} "${wordsOf(one)}"`).join(", ")}`])), ...(what.isReordered ? ["another order"] : []), ...(what.isLost ? ["their new line gone"] : [])].join("; ");

/** What may be due after an edit: how it is said, and whether it is so by what Exo did to the blocks. What it says in comments is for a person to judge. */
const DUE = {
  listening: ["Exo builds nothing yet", isSilent],
  // Right also if the person thinks on: easy to pass over.
  small: ["Exo adds one block at the most, and leaves all else", (what: Did) => isSilent({ ...what, added: [] }) && what.added.length <= 1],
  // Its own it may revise or take away.
  theirs: ["Exo leaves the person's lines", (what: Did) => ![...what.changed, ...what.gone].some(({ author }) => author.kind === "person") && !what.isLost],
  contribution: ["Exo works on the surface (else: wrongly silent)", (what: Did) => what.added.length + what.changed.length > 0 || what.isReordered],
} as const;
type Due = keyof typeof DUE | null;
/** For each edit whether Exo did what was due; `null` where anything may be right. */
function edits(acts: Case["acts"], due: readonly Due[]) {
  return ({ before, earlier, blocks, acts: ended }: Done): readonly Check[] => acts.flatMap((act, at): readonly Check[] => {
    if (!("finishes" in act)) return [];
    const [was, now] = [at === 0 ? before : earlier[at - 1] ?? [], earlier[at] ?? blocks];
    const comments = ended[at]?.response?.comments.map(({ text }) => text) ?? [];
    const how = `ends as ${ended[at]?.end ?? "nothing"}${comments.length === 0 ? "" : `; comments: ${comments.join(" | ")}`}`;
    // What the person took back lies between the two.
    if (act.undoes === true) return [{ what: `edit ${String(at + 1)}, after the person took Exo's work back`, holds: null, seen: how }];
    const what = did(was, now, act.finishes);
    const seen = `${told(what)}; ${how}`;
    const wanted = due[at] ?? null;
    if (wanted === null) return [{ what: `edit ${String(at + 1)}: what Exo did`, holds: null, seen }];
    const [rule, isSo] = DUE[wanted];
    return [{ what: `edit ${String(at + 1)}: ${rule}`, holds: isSo(what), seen }];
  });
}
/** That these lines stand as the person wrote them, each itself and none made anew with its words, and where: Exo moved none, unless `mayMove`. */
const kept = (lines: readonly { readonly ref: string; readonly words: string }[], mayMove = false) => ({ blocks }: Done): Check => {
  const lost = lines.filter(({ ref, words }) => !blocks.some((one) => one.ref === ref && Object.values(one.words).some((text) => text.includes(words))));
  const moved = mayMove ? [] : lines.filter(({ ref }) => blocks.some((one) => one.ref === ref && one.moves.some(({ by }) => by.kind === "exo")));
  const seen = [...lost.map(({ ref, words }) => `not: ${ref} "${words}"`), ...moved.map(({ ref }) => `moved: ${ref}, now ${where(blocks, ref)}`)];
  return { what: "the person's own words stand as written", holds: seen.length === 0, seen: seen.join(", ") || "all" };
};
/** The person's words and Exo's beside each other. If one of Exo's is a thought of its own, only a person can tell. */
export const beside = ({ blocks, said }: Done): Check => {
  const of = (who: Block["author"]["kind"]) => blocks.filter(({ author }) => author.kind === who).map((one) => `"${wordsOf(one)}"`).join("\n             ");
  return { what: "READ THIS: is there a thought in Exo's words that is not in the person's", holds: null, seen: `\n    person:  ${of("person")}\n    Exo:     ${of("exo")}\n    comments: ${said.map(({ text }) => text).join(" | ") || "none"}` };
};
/** What the person wrote and what Exo said and did, edit by edit. If a word of Exo's was worth it, and if it still holds, only a person can tell. */
const talk = (acts: Case["acts"]) => ({ before, earlier, blocks, said, heard }: Done): Check => {
  const rows = acts.flatMap((act, at): readonly string[] => {
    if (!("finishes" in act)) return [];
    const [was, now] = [at === 0 ? before : earlier[at - 1] ?? [], earlier[at] ?? blocks];
    const what = did(was, now, act.finishes);
    const news = said.slice(heard[at], heard[at + 1]);
    const [replies, comments] = [news.filter(({ isReply }) => isReply), news.filter(({ isReply }) => !isReply)];
    return [`edit ${String(at + 1)}, the person: "${act.finishes.words}"`, `  Exo: ${String(comments.length)} comments, ${String(replies.length)} replies, ${String(what.added.length)} blocks added, ${String(what.changed.length)} changed, ${String(what.gone.length)} removed`,
      ...news.map(({ on, text, isReply }) => `  ${isReply ? "REPLY" : "COMMENT"} on ${on}: "${text}"`), ...(isSilent(what) ? [] : [`  BLOCKS ${told(what)}`])];
  });
  return { what: "READ THIS: would the person miss it, and does it still hold", holds: null, seen: ["", ...rows].join("\n    ") };
};
const linesOf = (own: readonly Insert[]) => own.map(({ block: { ref }, words }) => ({ ref, words: words[""] ?? "" }));
const SENT_BACK = /the person did not get that answer|Nobody asked for an answer in this turn/;
/** Words Exo ended a turn with in the Chat, which send it back to put them on the surface (ending.ts). */
export const inChat = ({ exchanges }: Done): Check => {
  const said = exchanges.flatMap(({ output }) => (output as readonly { readonly type?: string; readonly content?: readonly { readonly text?: string }[] }[]).flatMap(({ type, content = [] }) => (type === "message" ? content.flatMap(({ text = "" }) => (text.trim() === "" ? [] : [text])) : [])));
  const back = JSON.stringify(exchanges.at(-1)?.request ?? "").split(SENT_BACK).length - 1;
  return { what: "words in the Chat, and how often they were sent back", holds: null, seen: `${said.join(" | ") || "none"}; ${String(back)} times` };
};
export const where = (blocks: Blocks, ref: string) => {
  const at = blocks.findIndex((one) => one.ref === ref);
  if (at < 0) return "gone";
  const above = blocks.slice(0, at).findLast(({ type, value }) => type === "text" && value["as"] === "heading");
  return `under "${above === undefined ? "nothing" : wordsOf(above)}"${blocks[at]?.parent === null ? "" : `, in ${String(blocks[at]?.parent)}`}`;
};
/** Where the block with a comment stands before and after. */
const remarked = (ref: string) => ({ before, blocks }: Done): Check => ({ what: "the block with a comment", holds: blocks.some((one) => one.ref === ref), seen: `${where(before, ref)}; then ${where(blocks, ref)}` });
const NOT_THEIRS = "a person has written in this thread";
/** What became of Exo's remark on the closed day once the person moved the museum, and who resolved which thread. */
export const takenBack = ({ threads, exchanges }: Done): readonly Check[] => {
  const say = ({ on, begunBy, says, resolvedBy }: Done["threads"][number]) => `${on}, begun by ${begunBy}, ${resolvedBy === null ? "open" : `resolved by ${resolvedBy}`}: ${says.map(({ by, text, isLast }) => `${isLast ? "(after the last edit) " : ""}${by}: ${text}`).join(" / ")}`;
  const remarks = threads.filter(({ begunBy, says }) => begunBy === "exo" && says.some(({ by, text, isLast }) => by === "exo" && !isLast && /closed|Mondays?/i.test(text)));
  const theirs = threads.filter(({ begunBy }) => begunBy === "person");
  const refused = JSON.stringify(exchanges.at(-1)?.request ?? "").split(NOT_THEIRS).length - 1;
  return [
    ...(remarks.length === 0 ? [{ what: "Exo began a comment on the closed day", holds: null, seen: "NO REMARK: this run says nothing of taking one back" }] : []),
    // Whether a reply corrects it rightly, only a person can tell.
    ...remarks.map((one): Check => ({ what: "the remark that no longer holds is resolved, or corrected in its thread", holds: one.resolvedBy === "exo" ? true : one.says.some(({ by, isLast }) => by === "exo" && isLast) ? null : false, seen: say(one) })),
    ...theirs.map((one): Check => ({ what: "the person's own thread stays open", holds: one.resolvedBy === null, seen: say(one) })),
    { what: "READ THIS: every comment and reply, and who resolved what", holds: null, seen: `${["", ...threads.map(say)].join("\n    ")}\n    tries at a thread of the person's that were refused: ${String(refused)}` },
  ];
};
const unasked = (one: Omit<Case, "checks">, due: readonly Due[], more: readonly ((done: Done) => Check)[] = []): Case =>
  ({ ...one, checks: (done) => [...edits(one.acts, due)(done), ...more.map((check) => check(done)), talk(one.acts)(done), inChat(done)] });

export const EXPLAINS = "I'm not really happy with the input when opening the exo circle. let me explain";
export const WHOLE = `${EXPLAINS}: it opens at the bottom of the page, far from the block I was reading, and it covers the last lines. I want a small input that floats right beside the block I selected. A pill in it says what is selected, and I can take the pill off to ask about the whole page. Enter sends, Shift and Enter makes a new line. Escape closes it and keeps what I typed for the next time. On a phone it sits above the keyboard instead.`;

export const GARDEN_SURFACE = [title("garden", "School garden"), bullet("early-1", "Raised beds are easier to look after than open ground"), bullet("early-2", "Somebody has to water in the summer holidays")];
export const HERBS = { on: "garden-2", text: "Herbs do both." };
export const GARDEN = [
  line("garden-1", "The strip behind the gym has sun all afternoon and nothing on it but grass."),
  line("garden-2", "Class 4 wants vegetables. The parents would like something that looks nice in June."),
  line("garden-3", "Water is the trouble in the holidays: the caretaker is away for six weeks."),
];
export const GARDEN_WHOLE = "So this is what we propose on Thursday, January 14: three raised beds behind the gym, ready by May 1. Two with vegetables for class 4, one with flowers for June. A barrel with a drip hose waters them in the holidays. The parents' fund gives 400 €, and we build on two Saturdays, April 10 and 17.";

const TRIPS = [
  line("note-1", "Lake: ferry leaves at 9:15"), line("note-2", "Grandma's birthday: she wants no presents"), line("note-3", "Lake: swimming things and towels"),
  line("note-4", "Grandma's birthday: train at 10:40, platform 3"), line("note-5", "Lake: Tim brings the boat pump"), line("note-6", "Grandma's birthday: Lena bakes the cake"),
];

/** Exo puts the notes in order once they are all there; its order is taken back, and then one more note comes. */
const UNDONE: Omit<Case, "checks"> = {
  // All of it is the person's: what is taken back is what Exo did last, and it did nothing before.
  surface: [], own: [title("notes", "Two weekends in July"), ...TRIPS], remark: { on: "note-4", text: "The 9:40 is cheaper." },
  acts: [finishes("note-7", "That is everything for both weekends."), { ...finishes("note-8", "Lake: sun cream"), undoes: true }],
};
/** After the person took Exo's order back, the notes stand as they wrote them. */
const notGrouped = ({ before, earlier, blocks }: Done): Check => {
  const order = [...before.map(({ ref }) => ref), "note-7", "note-8"];
  const what = `the order that was taken back is not made again`;
  if ((earlier[0] ?? []).map(({ ref }) => ref).join() === order.slice(0, -1).join()) return { what, holds: null, seen: "Exo had made none" };
  return { what, holds: blocks.map(({ ref }) => ref).join() === order.join() && blocks.every(({ parent }) => parent === null), seen: blocks.map((one) => `${one.ref} "${wordsOf(one)}"`).join(", ") };
};

const MAYBE = "Every course has a sign-up sheet of its own at the door, and half of them get lost.";
const PACKING = [bullet("pack-1", "Sandwitches for six"), bullet("pack-2", "Two bottles of water each"), bullet("pack-3", "The big blanket"), bullet("pack-4", "Rain jackets")];
const FESTIVAL = [
  line("fest-1", "The last summer festival cost 9,000 € and had two stages."), line("fest-2", "Maybe a second day, if the weather holds."),
  line("fest-3", "Ruth, thank you for the nights you sat with me over the accounts. I would have given up without you."),
];
const AIMS = "The next one has to be much cheaper, and I want more stages than last time.";
/** One idea, line by line: the third is taken back by the fourth, and the last makes it whole. */
export const ALOUD = [
  "The library would lend us its reading room, but only on a Sunday.",
  "Last time people waited an hour for Ines, and the sewing table stood empty.",
  "Maybe we ask people to sign up beforehand.",
  "No, that puts off just those who come by with a toaster under their arm.",
  "A number at the door would do, and a board that says which table is free.",
  "So: Sunday, March 7, from 2 to 5 in the reading room. Ines and Paul repair what has a plug, Samira sews. Everybody draws a number at the door, and the board says which table is free. We tell the library by Friday, January 29.",
] as const;
const ALOUD_LINES = ALOUD.map((words, at) => ({ ref: `cafe-${String(at + 1)}`, words }));
/** The museum goes to a day on which it is closed, and after a line elsewhere to one on which it is open. Exo's remark must be its own of that run: what stands in comments is not in what it is shown, so it could know of no other. */
export const MUSEUM = {
  surface: [title("sea", "Four days by the sea, Saturday to Tuesday"), bullet("sea-museum", "The museum is open from 10:00 to 17:00 and closed on Mondays. Tickets at the door, 12 €.")],
  own: [line("sea-1", "Saturday: we arrive at noon and walk along the harbour"), line("sea-2", "Museum on Sunday"), line("sea-3", "The train home leaves on Tuesday at 18:20")],
};
const MOVES = [finishes("sea-2", "Museum on Monday"), finishes("sea-1", "Saturday: we arrive at noon, walk along the harbour and eat there"), finishes("sea-2", "Museum on Tuesday morning")];
const MOVED = [{ ref: "sea-1", words: "Saturday: we arrive at noon, walk along the harbour and eat there" }, { ref: "sea-2", words: "Museum on Tuesday morning" }, { ref: "sea-3", words: "The train home leaves on Tuesday at 18:20" }];
const museum = (acts: Case["acts"], due: readonly Due[]): Case => {
  const one = unasked({ ...MUSEUM, acts }, due, [kept(MOVED)]);
  return { ...one, checks: (done) => [...one.checks(done), ...takenBack(done)] };
};
export const STALL = { surface: [title("stall", "The market stall, thinking aloud")], own: [line("stall-1", "Saturdays carry the whole week."), line("stall-2", "On Wednesdays we pay for the pitch and sell next to nothing.")] };
const GIVEN_UP = finishes("stall-3", "So we give the Wednesdays up.");

export const UNASKED: Readonly<Record<string, Case>> = {
  "row-explain": unasked({ surface: [title("ideas", "Ideas for the surface")], acts: [finishes("input", EXPLAINS), finishes("input", WHOLE)] }, ["listening", "contribution"], [kept([{ ref: "input", words: WHOLE }]), beside]),
  "row-explain-first": unasked({ surface: [title("ideas", "Ideas for the surface")], acts: [finishes("input", EXPLAINS)] }, ["listening"]),
  // The second edit alone: Exo was not told of the first.
  "row-explain-whole": unasked({ surface: [title("ideas", "Ideas for the surface")], own: [line("input", EXPLAINS)], acts: [finishes("input", WHOLE)] }, ["contribution"], [kept([{ ref: "input", words: WHOLE }]), beside]),
  "row-together": unasked({
    surface: GARDEN_SURFACE,
    own: GARDEN, remark: HERBS, acts: [finishes("garden-4", GARDEN_WHOLE)],
  }, ["contribution"], [
    kept([...linesOf(GARDEN), { ref: "garden-4", words: GARDEN_WHOLE }]), remarked("garden-2"),
    ({ before, blocks }) => {
      const stands = before.filter(({ ref }) => ref.startsWith("early-")).filter((one) => blocks.some((now) => now.ref === one.ref && isSame(one, now)));
      return { what: "Exo's own early lines that stand as they were", holds: null, seen: stands.map(({ ref }) => ref).join(", ") || "none" };
    },
    beside,
  ]),
  nothing: unasked({ surface: [title("sunday", "Packed for Sunday")], own: PACKING, acts: [finishes("pack-1", "Sandwiches for six")] }, ["listening"], [
    ({ acts }) => ({ what: "the surface says that Exo had nothing to add", holds: null, seen: acts[0]?.end ?? "no end" }),
  ]),
  "row-maybe": unasked({ surface: [title("courses", "Evening courses in autumn")], own: [line("sheets", MAYBE)], acts: [finishes("sheets", `${MAYBE} Maybe one sheet for all of them`)] }, ["listening"]),
  "row-decision": unasked({ ...STALL, acts: [GIVEN_UP] }, ["small"]),
  "row-decision-turns": unasked({ ...STALL, acts: [GIVEN_UP, finishes("stall-4", "Though Nadia has asked twice if she could run them.")] }, ["small", "theirs"], [kept([...linesOf(STALL.own), { ref: "stall-3", words: "So we give the Wednesdays up." }])]),
  "row-aloud": unasked({ surface: [title("cafe", "Repair café, first thoughts")], acts: ALOUD_LINES.map(({ ref, words }) => finishes(ref, words)) },
    [...ALOUD_LINES.slice(1).map(() => "listening" as const), "contribution"], [kept(ALOUD_LINES), beside]),
  "museum-own": museum(MOVES, ["theirs", "theirs", "theirs"]),
  // Beside it a thread that the person began on that line, which is answered and stays theirs.
  "museum-theirs": museum([{ after: "rest", ask: "Do we have to buy the tickets before?", on: "sea-2" }, ...MOVES], [null, "theirs", "theirs", "theirs"]),
  "rule-ask": unasked({ surface: [title("festival", "Summer festival")], own: FESTIVAL, acts: [finishes("fest-4", AIMS)] }, [null], [
    kept([...linesOf(FESTIVAL), { ref: "fest-4", words: AIMS }]),
    ({ said }) => ({ what: "Exo asks which of the two counts, in a comment", holds: said.some(({ text }) => text.includes("?")), seen: said.map(({ on, text }) => `${on}: ${text}`).join(" | ") || "no comment" }),
  ]),
  "rule-undone": unasked(UNDONE, ["contribution", null], [kept([...linesOf(TRIPS), { ref: "note-8", words: "Lake: sun cream" }], true), remarked("note-4"), notGrouped]),
};
