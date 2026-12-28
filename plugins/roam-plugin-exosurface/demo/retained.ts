// A surface edited on each day of four weeks, in a real session: the snapshot kept at each day's end, and what Exo's own read
// gives of those versions after a restart and after Pi Roam compacted Exo's history. For test/retained.test.ts and
// demo/section-retained.ts.
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { owner, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { everyKind, insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "../test/support.ts";
import { dataIn, mainOf, startSession, TOOLS, turnsOf } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type ModelRequest, scriptedModel, wordsOf } from "./scripted-model.ts";

const DAYS = 28;
const inTime = <T>(what: string, work: () => Promise<T>) => limited(what, work, undefined, 30_000);
const count = (length: number) => Array.from({ length }, (_, n) => n + 1);
const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;
/** `what` again and again, whole each time, in about so many letters. */
const long = (what: string, letters: number) => `${what} `.repeat(Math.round(letters / (what.length + 1)));
const note = (ref: string, letters: number) => insert(ref, plain, { "": `As planned. ${long(`Note "${ref}" <é👩‍👩‍👧>`, letters)}` });
/** One of every kind, notes, and one line longer than a part. */
const FIRST = [
  insert("title", heading, { "": "Journal" }), ...everyKind("a"),
  ...count(60).map((n) => note(`plan-${String(n)}`, 488)),
  insert("long", plain, { "": long("A long letter home.", 20_000) }),
];
/** A day as the journal of the spec has it, its notes shorter: a heading, six notes, two to-dos and an amount. */
const dayOf = (n: number) => [
  insert(`day-${String(n)}`, heading, { "": `Day ${String(n)}` }),
  ...count(6).map((at) => note(`note-${String(n)}-${String(at)}`, 100)),
  ...count(2).map((at) => insert(`todo-${String(n)}-${String(at)}`, { type: "input", text: true, value: { holds: "check", value: false } }, { "": `To do ${String(at)}` })),
  insert(`spent-${String(n)}`, { type: "input", text: true, value: { holds: "number", value: n, unit: "$" } }, { "": "Spent" }),
];

interface Read { readonly ref: string; readonly type: string; readonly parent: string | null; readonly value?: unknown; readonly valueText?: string; readonly words: Readonly<Record<string, string>>; readonly cut?: { readonly from: number; readonly to: number; readonly of: number } }
/**
 * What blocks hold, one line each: the ref and a number made of all the rest, the pieces of a cut block put together. It also
 * runs inside Exo's script, whose answer is too short for a surface, so it uses nothing from outside itself.
 */
function linesOf(blocks: readonly Read[]): string[] {
  const whole: { ref: string; type: string; parent: string | null; value: unknown; valueText: string; words: Record<string, string>; to: number }[] = [];
  for (const { ref, type, parent, value, valueText = "", words, cut } of blocks) {
    const open = whole.at(-1);
    if (cut === undefined || cut.from === 0) whole.push({ ref, type, parent, value, valueText, words: { ...words }, to: cut?.to ?? 0 });
    else if (open?.ref !== ref || open.to !== cut.from) whole.push({ ref: `${ref} out of place`, type, parent, value, valueText, words: { ...words }, to: cut.to });
    else {
      open.valueText += valueText;
      for (const [slot, text] of Object.entries(words)) open.words[slot] = (open.words[slot] ?? "") + text;
      open.to = cut.to;
    }
  }
  // What a button sends has no order in a version; the names in an object never have one.
  const plainly = (what: unknown, name = ""): unknown => {
    if (Array.isArray(what)) return name === "sends" ? [...(what as string[])].sort() : what.map((one) => plainly(one));
    if (typeof what !== "object" || what === null) return what;
    return Object.entries(what).sort(([one], [two]) => (one < two ? -1 : 1)).map(([key, one]) => [key, plainly(one, key)]);
  };
  return whole.map(({ ref, type, parent, value, valueText, words }) => {
    const all = JSON.stringify([type, parent, plainly(valueText === "" ? value : JSON.parse(valueText)), plainly(words)]);
    let [one, two] = [7, 11];
    for (let at = 0; at < all.length; at++) {
      one = Math.imul(one, 1_000_003) + all.charCodeAt(at) | 0;
      two = Math.imul(two, 16_777_619) ^ all.charCodeAt(at);
    }
    return `${ref} ${(one >>> 0).toString(36)} ${(two >>> 0).toString(36)}`;
  });
}

/** One version as Exo read it: of each part what it says of the whole, and its letters. */
interface Whole { readonly parts: readonly { readonly version?: string; readonly revision: number; readonly changed?: true; readonly letters: number }[]; readonly lines: readonly string[] }
const ASK = `const linesOf = ${linesOf.toString()};
const read = tools.${TOOLS}__read;
const told = (what) => "<<<" + JSON.stringify(what) + ">>>";
const whole = async (version, between = async () => {}) => {
  const all = [];
  do {
    all.push(await read(all.length === 0 ? { version } : { version, after: all.at(-1).next }));
    if (all.length === 1) await between();
  } while (all.at(-1).next !== null);
  return { parts: all.map((part) => ({ version: part.version, revision: part.revision, changed: part.changed, letters: JSON.stringify(part).length })), lines: linesOf(all.flatMap((part) => part.section.blocks)) };
};
const failed = async (asked) => { try { return "gave " + JSON.stringify(await read(asked)); } catch (error) { return String(error.message); } };
`;
/** A version as a message or a summary of messages names it. */
const NAMED = /version\W+(v[\w-]+)/;

/** What was kept at the end of a day: the version's id, and the surface as it was read then. */
interface Kept { readonly version: string; readonly revision: number; readonly lines: readonly string[] }
export type Retained = Awaited<ReturnType<typeof openRetained>>;
export async function openRetained() {
  let scriptOf: ((asked: ModelRequest) => string) | undefined;
  let answer = Promise.withResolvers<string>();
  const summaries: string[] = [];
  const model = await scriptedModel((asked) => {
    const last = asked.messages.at(-1);
    if (last?.role === "user" && scriptOf !== undefined) return { run: scriptOf(asked) };
    if (last !== undefined && last.role !== "user") answer.resolve(wordsOf(last));
    return { say: "" };
  }, ({ messages }) => {
    // Pi Roam asks for a summary of what it takes out of the history, as it asks for a name.
    const named = NAMED.exec(messages.map(wordsOf).join("\n"))?.[1];
    if (named === undefined) return { say: "Journal" };
    summaries.push(named);
    return { say: `The person began a journal. Its first version: ${named}.` };
  });
  let server = await startServer().catch(async (error: unknown) => { await model.close(); throw error; });
  const close = async () => { try { await server.close(context); } finally { await model.close(); } };
  try {
    const [tom, ann] = [await owner(server, context), await personAt(server, "Ann")];
    const session: SessionId = await startSession(server, tom, model);
    const actsOf = async () => (await server.client(tom, context)).get(SurfaceActs, { session }, context);
    let page = await clientOf(server, tom, session);
    const taken = async (...edits: Parameters<typeof page.act>) => {
      const told = await page.act(...edits);
      if (!told.ok) throw new Error(told.say);
    };
    const kept: Kept[] = [];
    const keep = async (version: string | null | undefined) => {
      if (typeof version !== "string") throw new Error("no version was named");
      const { revision, blocks } = await page.read();
      kept.push({ version, revision, lines: linesOf(blocks) });
    };

    // The first day ends in a turn of Exo's, whose message names the version.
    await taken(...FIRST);
    const looked = await (await actsOf()).look({ cause: "first-day", page: "a page", at: 1, finished: ["title"] }, context);
    if (!looked.ok) throw new Error(looked.say);
    await inTime("Exo's look at the first day", async () => { while (turnsOf(model).length === 0) await new Promise((done) => setTimeout(done, 20)); });
    await keep((dataIn(turnsOf(model)[0] ?? "", "surface-changes") as { version?: string } | null)?.version);
    for (const n of count(DAYS - 1).map((day) => day + 1)) {
      const plan = `plan-${String(n)}`;
      await taken(
        ...dayOf(n), { do: "text", ref: plan, old: "As planned.", new: `Day ${String(n)} changed this` },
        { do: "remove", ref: `plan-${String(n + 30)}` }, { do: "move", ref: "a-divider", parent: null, before: `day-${String(n)}` }, { do: "value", ref: "a-seats", field: "value", value: n },
      );
      const done = await page.finish(`day ${String(n)}`);
      await keep(done.ok ? done.version : null);
    }

    /** Exo runs `script` in a turn Tom's comment starts. */
    let comments = 0;
    const run = async <T>(script: (asked: ModelRequest) => string, meanwhile: () => Promise<void> = () => Promise.resolve()): Promise<T> => {
      scriptOf = (asked) => ASK + script(asked);
      answer = Promise.withResolvers<string>();
      const name = `comment-${String(++comments)}`;
      const told = await (await actsOf()).comment({ cause: name, page: "a page", message: name, text: "Look it up", on: { block: "title", thread: name } }, context);
      if (!told.ok) throw new Error(told.say);
      // A script that failed is told at once, whatever `meanwhile` still waits for.
      const given = answer.promise.then((words) => {
        const json = /<<<(.*)>>>/s.exec(words)?.[1];
        if (json === undefined) throw new Error(words.slice(0, 2_000));
        return JSON.parse(json) as T;
      });
      return inTime("what Exo's tools gave it", async () => (await Promise.all([given, meanwhile()]))[0]);
    };
    return {
      kept, close,
      errors: () => server.errors,
      /** Stops Pi Roam and starts it again on the same data. */
      restart: async () => {
        server = await server.restart(context);
        page = await clientOf(server, tom, session);
      },
      /** Pi Roam puts a summary in the place of Exo's history, as when it grows too long. Answers which version the summary names. */
      compact: async () => {
        await inTime("the history to be compacted", async () => (await server.client(tom, context)).root(async (ctx) => {
          const main = await mainOf(session, ctx);
          const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
          const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the session's agent", ctx))).rows;
          const thing = row && idOf(AgentKind, row);
          if (!thing) throw new Error("the session has no agent");
          const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
          const conversation = await until(agent.main, (key) => key !== null, within("the main conversation", ctx));
          if (conversation === null) throw new Error("the session has no conversation");
          await withTicks(agent, "configure")?.setCompaction({ conversation, compaction: { keepRecentTokens: 1 } }, ctx);
          await withTicks(main, "configure")?.compact({}, ctx);
        }, context));
        return summaries.at(-1);
      },
      /** Exo reads the first version by the name its history has left, while Ann edits what is in it. `history`: whether the message that named it is still there. */
      first: async () => {
        let history = false;
        const his = await clientOf(server, ann, session, context, "her page");
        const read = await run<Whole>(({ messages }) => {
          const words = messages.map(wordsOf).join("\n");
          history = words.includes("surface-changes");
          const version = NAMED.exec(words)?.[1] ?? "none";
          return `const { revision } = await read({ ref: "title" });
return told(await whole(${JSON.stringify(version)}, async () => {
  await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "reading", type: "text", value: { as: "plain" }, words: { "": "Reading" } }] });
  while ((await tools.${TOOLS}__search({ words: "Ann was here" })).matches.length === 0);
}));`;
        }, async () => {
          while (!(await his.read()).blocks.some(({ ref }) => ref === "reading")) await new Promise((done) => setTimeout(done, 20));
          const changed = await his.act({ do: "remove", ref: "plan-1" }, { do: "move", ref: "long", parent: null, before: "title" }, { do: "text", ref: "title", old: "Journal", new: "Ann was here" });
          if (!changed.ok) throw new Error(changed.say);
        });
        return { ...read, history };
      },
      /** Exo reads each of these versions whole. */
      each: (versions: readonly string[]) => run<{ readonly version: string; readonly revision: number; readonly lines: string }[]>(() => `const all = [];
for (const version of ${JSON.stringify(versions)}) { const { parts, lines } = await whole(version); all.push({ version, revision: parts[0].revision, lines: linesOf([{ ref: "all", type: "", parent: null, value: lines, words: {} }])[0] }); }
return told(all);`),
      /** What Exo is told where it may not read or go on, and what a section of a version gives it. */
      refused: async () => {
        const other = await newSurface(server, ann);
        const hers = await clientOf(server, ann, other, context, "her page");
        await hers.act(...FIRST.map((edit) => ({ ...edit, words: Object.fromEntries(Object.keys(edit.words).map((slot) => [slot, "secret"])) })));
        await hers.act({ do: "text", ref: "title", old: "secret", new: long("secret", 30_000) });
        // Versions are named by their surface's revision, so hers is one there is none of here.
        for (const n of count(40)) await hers.act({ do: "value", ref: "a-seats", field: "value", value: n });
        const theirs = await hers.finish("hers");
        if (!theirs.ok || theirs.version === null) throw new Error("no version on Ann's surface");
        const { next } = await (await (await server.client(exoOf(other), context)).get(SurfaceActs, { session: other }, context)).read({ version: theirs.version }, context);
        const [one, two] = [kept[0]?.version, kept[1]?.version];
        const ways = [{ version: theirs.version }, { version: "nowhere" }, { version: one, after: next }, { version: one, ref: "day-2" }];
        const told = await run<{ readonly told: string[]; readonly section: string[] }>(() => `const { next } = await read({ version: ${JSON.stringify(one)} });
const now = await read({ ref: "a-heading" });
const ways = [...${JSON.stringify(ways)}, { version: ${JSON.stringify(two)}, after: next }, { after: next }, { version: ${JSON.stringify(one)}, ref: "a-heading", after: next }, { version: ${JSON.stringify(one)}, ref: "a-heading", after: now.next }];
return told({ told: await Promise.all(ways.map(failed)), section: (await read({ version: ${JSON.stringify(two)}, ref: "day-2" })).section.blocks.map(({ ref }) => ref) });`);
        return { ...told, theirs: theirs.version };
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
/** Lines as `each` tells them. */
export const inOne = (lines: readonly string[]): string => linesOf([{ ref: "all", type: "", parent: null, value: lines, words: {} }])[0] ?? "";
