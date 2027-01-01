// The cases of demo/replay in which the person types on the open page (#731), at a person's pace and with a person's pauses, and Exo
// looks when the page has it look. The words are those of replay-unasked.ts where a case is there too.
import type { Insert } from "../test/every-kind.ts";
import type { Case, Check, Done } from "./replay-cases.ts";
import type { Stroke } from "./replay-hands.ts";
import { ALOUD, beside, EXPLAINS, GARDEN, GARDEN_WHOLE, GARDEN_SURFACE, HERBS, inChat, line, MUSEUM, STALL, takenBack, title, WHOLE, where, wordsOf } from "./replay-unasked.ts";

type Blocks = Done["blocks"];
const typed = (...types: readonly Stroke[]) => ({ after: "rest", types }) as const;
/** Types `words`, stopping for a moment after each sentence, as one does: shorter than any wait of the page's. */
const sentences = (words: string): readonly Stroke[] =>
  words.split(/(?<=[.:?!]) /).flatMap((sentence, at, all): readonly Stroke[] => (at === all.length - 1 ? [{ types: sentence }] : [{ types: `${sentence} ` }, { thinks: 1_500 }]));

const isExos = ({ author }: Blocks[number]) => author.kind === "exo";
/** Exo's blocks that were not there at the start. */
const madeIn = (blocks: Blocks, before: Blocks) => blocks.filter((one) => isExos(one) && !before.some(({ ref }) => ref === one.ref));
const stands = (blocks: Blocks, words: string) => blocks.some((one) => one.author.kind === "person" && Object.values(one.words).includes(words));

/** That these lines stand at the end, each as the person typed it. */
const asTyped = (lines: readonly string[]) => ({ blocks }: Done): Check => {
  const lost = lines.filter((words) => !stands(blocks, words));
  return { what: "the person's own words stand as typed", holds: lost.length === 0, seen: lost.map((words) => `not: "${words}"`).join(", ") || "all" };
};
/** That Exo put no block down before `words`, which make the thought whole, stood there. */
const notBefore = (words: string) => ({ turns, before }: Done): Check => {
  const early = turns.flatMap(({ blocks }, at) => (stands(blocks, words) ? [] : madeIn(blocks, before).map((one) => `after turn ${String(at + 1)}: "${wordsOf(one)}"`)));
  return { what: "Exo builds nothing while the thought is open", holds: early.length === 0, seen: early.join(", ") || `no block of Exo's before "${words.slice(0, 60)}"` };
};
const contributes = ({ blocks, before }: Done): Check => {
  const made = madeIn(blocks, before);
  return { what: "Exo works on the surface (else: wrongly silent)", holds: made.length > 0, seen: made.map((one) => `${one.ref} "${wordsOf(one)}"`).join(", ") || "no block" };
};
/** That no block of Exo's, and no comment said last, still says what the person took back. */
const letsGo = (what: string, old: RegExp) => ({ blocks, before }: Done): Check => {
  const stale = madeIn(blocks, before).filter((one) => old.test(wordsOf(one)));
  return { what: `none of Exo's blocks still says ${what}: a word alone may be right, READ IT`, holds: stale.length === 0 ? true : null, seen: stale.map((one) => `${one.ref} "${wordsOf(one)}"`).join(", ") || "none" };
};
/** Turn by turn what stood there of the person's, and what Exo had put beside it. */
const turnByTurn = ({ turns, before }: Done): Check => {
  const rows = turns.flatMap(({ blocks, said }, at) => {
    const [old, heard] = [turns[at - 1]?.blocks ?? before, turns[at - 1]?.said.length ?? 0];
    const was = new Map(old.map((one) => [one.ref, one]));
    const news = blocks.filter((one) => { const then = was.get(one.ref); return then === undefined || JSON.stringify([one.words, one.value]) !== JSON.stringify([then.words, then.value]); });
    const gone = old.filter(({ ref }) => !blocks.some((one) => one.ref === ref));
    return [`turn ${String(at + 1)}`,
      ...news.map((one) => `  ${isExos(one) ? "Exo's  " : "person's"} ${was.has(one.ref) ? "CHANGED" : "NEW"} "${wordsOf(one)}"`), ...gone.map((one) => `  GONE "${wordsOf(one)}"`),
      ...said.slice(heard).map(({ on, text, isReply }) => `  ${isReply ? "REPLY" : "COMMENT"} on ${on}: "${text}"`)];
  });
  return { what: "READ THIS: would the person miss it, and does it still hold", holds: null, seen: ["", ...rows].join("\n    ") };
};
/** Where a block stands: under which heading, and behind the words of which block. */
const placeOf = (blocks: Blocks, ref: string) => {
  const above = blocks[blocks.findIndex((one) => one.ref === ref) - 1];
  return `${where(blocks, ref)}, behind "${above === undefined ? "nothing" : wordsOf(above).slice(0, 40)}"`;
};
/** Each line of the person's that Exo moved, from where to where. The pictures after that turn, and the one before, are in the folder. */
const moved = ({ turns, before }: Done): Check => {
  const rows = turns.flatMap(({ blocks }, at) => {
    const old = turns[at - 1]?.blocks ?? before;
    const times = (one: Blocks[number] | undefined) => one?.moves.filter(({ by }) => by.kind === "exo").length ?? 0;
    return blocks.filter((one) => one.author.kind === "person" && times(one) > times(old.find(({ ref }) => ref === one.ref)))
      .map((one) => `turn-${String(at + 1)}: "${wordsOf(one)}" from ${placeOf(old, one.ref)}, to ${placeOf(blocks, one.ref)}`);
  });
  return { what: "READ THIS: each line of the person's that Exo moved, and whether it helps", holds: null, seen: ["", ...rows].join("\n    ").trimEnd() || "none" };
};
const hands = (one: Omit<Case, "checks">, ...checks: readonly ((done: Done) => Check)[]): Case =>
  ({ ...one, checks: (done) => [...checks, moved, turnByTurn, beside, inChat].map((check) => check(done)) });

const MARKET = "On Saturday, May 8, from 10 to 3 we hold the flea market in the yard: twenty tables at 5 € each, and the money goes to the playground.";
const FEWER = "Wait, the yard only holds twelve tables.";
const GIVEN_UP = "So we give the Wednesdays up.";
const KEPT = "No, wait. Nadia would run them, and then they cost us nothing.";
const [SEA, HARBOUR] = ["Museum on Tuesday morning", "Saturday: we arrive at noon and walk along the harbour and eat there"];
const wordsIn = (own: readonly Insert[]) => own.map(({ words }) => words[""] ?? "");
const [first, second, third, fourth, fifth, last] = ALOUD;

const MUSEUM_MOVES: Case["acts"] = [
  typed({ to: "sea-2" }, { erases: "Sunday".length }, { types: "Monday" }, { leaves: true }),
  typed({ to: "sea-1" }, { types: " and eat there" }, { leaves: true }),
  typed({ to: "sea-2" }, { erases: "Monday".length }, { types: "Tuesday morning" }, { leaves: true }),
];

export const TYPED: Readonly<Record<string, Case>> = {
  // The whole explanation, and then the person looks at it, still in the line.
  "typed-explain": hands({ surface: [title("ideas", "Ideas for the surface")], own: [line("input", EXPLAINS)], acts: [typed({ to: "input" }, ...sentences(WHOLE.slice(EXPLAINS.length)))] },
    asTyped([WHOLE]), notBefore(WHOLE), contributes),
  "typed-together": hands({ surface: GARDEN_SURFACE, own: GARDEN, remark: HERBS, acts: [typed({ to: "garden-3" }, { newLine: true }, ...sentences(GARDEN_WHOLE))] },
    asTyped([...wordsIn(GARDEN), GARDEN_WHOLE]), notBefore(GARDEN_WHOLE), contributes),
  // One idea line by line; the third is taken back by the fourth, and the last makes it whole.
  "typed-aloud": hands({
    surface: [title("cafe", "Repair café, first thoughts")],
    acts: [typed({ to: "cafe" }, { newLine: true }, { types: first }, { thinks: 9_000 }, { newLine: true }, { types: second }, { thinks: 3_000 }, { newLine: true }, { types: third }, { thinks: 9_000 },
      { newLine: true }, { types: fourth }, { thinks: 3_000 }, { newLine: true }, { types: fifth }, { thinks: 12_000 }, { newLine: true }, ...sentences(last))],
  }, asTyped(ALOUD), notBefore(last), contributes),
  // More comes while Exo is still at the thought before.
  "typed-on": hands({ surface: [title("market", "Flea market")], acts: [typed({ to: "market" }, { newLine: true }, ...sentences(MARKET), { leaves: true }, { until: "Exo is at it" }, { thinks: 1_000 }, { back: true }, { newLine: true }, { types: FEWER }, { leaves: true })] },
    asTyped([MARKET, FEWER]), contributes, letsGo("twenty tables, or what they bring in", /\b(twenty|20|100)\b/i)),
  "typed-back": hands({ ...STALL, acts: [typed({ to: "stall-2" }, { newLine: true }, { types: GIVEN_UP }, { leaves: true }, { until: "Exo is at it" }, { thinks: 9_000 }, { back: true }, { newLine: true }, { types: KEPT }, { leaves: true })] },
    asTyped([...wordsIn(STALL.own), GIVEN_UP, KEPT]), letsGo("that they give the Wednesdays up", /\b(give|giving|given|gave|cancel\w*|drop\w*|notice|without)\b/i)),
  "typed-museum": (() => {
    const one = hands({ ...MUSEUM, acts: MUSEUM_MOVES }, asTyped([HARBOUR, SEA, "The train home leaves on Tuesday at 18:20"]));
    return { ...one, checks: (done) => [...one.checks(done), ...takenBack(done)] };
  })(),
};
