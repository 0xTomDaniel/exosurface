// A surface whose index and one section are each larger than the scripted model's window, in a real session: what Exo is
// given of it in a turn, and what its own tools give it. For the test of reading in parts and for demo/section.
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { owner, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, LiveState } from "@earendil-works/pi-roam/v1/web";
import { SurfaceActs } from "../contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import { insert, plain, table } from "../test/every-kind.ts";
import { clientOf, exoOf, startServer } from "../test/support.ts";
import { mainOf, startSession, TOOLS, turnsOf } from "./estimate.ts";
import { scriptedModel, wordsOf } from "./scripted-model.ts";
import { viewIn } from "./view.ts";

/** The letters that fill the scripted model's window: 200,000 tokens (estimate.ts), four letters each. */
export const WINDOW = 800_000;

const heading = (level: 1 | 2 | 3 | 4 | 5) => ({ type: "text", text: true, value: { as: "heading", level } }) as const;
const long = (what: string, letters: number) => `${what} `.repeat(Math.ceil(letters / (what.length + 1))).slice(0, letters - 1);
const count = (length: number) => Array.from({ length }, (_, n) => n + 1);
/** Budget with a table, Itinerary with 190 days of 4,500 letters in a folded toggle, and Notes with 950 headings five deep. */
const TRIP = [
  insert("budget", heading(1), { "": "Budget" }),
  ...table("costs"),
  insert("limit", plain, { "": "No more than 2,000" }),
  insert("days", heading(1), { "": "Itinerary" }),
  insert("trips", { type: "group", text: true, value: { as: "toggle", open: false } }, { "": "Day trips" }),
  ...count(190).map((n) => insert(`day-${String(n)}`, plain, { "": `${n === 150 ? "14 May" : `Day ${String(n)}`}: ${long(`Belem "${String(n)}"`, 4_500)}` }, "trips")),
  ...([1, 2, 3, 4] as const).map((level) => insert(`notes-${String(level)}`, heading(level), { "": long(`Notes ${String(level)}`, 158) })),
  ...count(950).map((n) => insert(`note-${String(n)}`, heading(5), { "": long(`Note ${String(n)}`, 158) })),
];

/** One call of Exo's: what it asked, how many letters it was given, and whether there is more. */
interface Call { readonly tool: string; readonly asked: object; readonly letters: number; readonly more: boolean; readonly revision: number }
const ASK = `const calls = [];
const ask = async (tool, asked) => {
  const got = await tools["${TOOLS}__" + tool](asked);
  calls.push({ tool, asked: "after" in asked ? { ...asked, after: "..." } : asked, letters: JSON.stringify(got).length, more: got.next !== null, revision: got.revision });
  return got;
};
const all = async (asked) => {
  const parts = [await ask("read", asked)];
  while (parts.at(-1).next !== null) parts.push(await ask("read", { ...asked, after: parts.at(-1).next }));
  return parts;
};
const told = (what) => "<<<" + JSON.stringify(what) + ">>>";
`;
export interface Searched {
  readonly calls: readonly Call[];
  /** The refs of the index, from all its parts. */
  readonly index: readonly (string | null)[];
  readonly matches: readonly { readonly ref: string; readonly section: string; readonly excerpt: string }[];
  readonly range: readonly { readonly ref: string; readonly words: Readonly<Record<string, string>> }[];
}
const SEARCH = `${ASK}const index = (await all({})).flatMap((part) => part.index.map(({ ref }) => ref));
const { matches } = await ask("search", { words: "14 may" });
const { section } = await ask("read", { from: matches[0].ref });
return told({ calls, index, matches, range: section.blocks.slice(0, 2) });`;
export interface ReadWhole { readonly calls: readonly Call[]; readonly refs: readonly string[]; readonly letters: number }
const WHOLE = `${ASK}const days = (await all({ ref: "days" })).flatMap((part) => part.section.blocks);
return told({ calls, refs: days.map(({ ref }) => ref), letters: days.reduce((sum, { words }) => sum + words[""].length, 0) });`;

/** `first`: the revision of the first part; `on`: what the part after it said, once Tom had changed day 2; `again`: the revision of day 2 read anew. */
export interface Overtaken {
  readonly first: number;
  readonly on: { readonly revision: number; readonly changed?: true };
  readonly refused: string;
  readonly kept: string;
  readonly again: number;
  readonly gone: boolean;
}
/** Reads a part with day 2 in it, says so on the surface (`reading`), waits for Tom's words there, reads on, and removes day 2 as it read it, then as it reads it anew. */
const OVERTAKEN = `${ASK}const first = await ask("read", { ref: "days" });
await tools.${TOOLS}__insert({ revision: first.revision, blocks: [{ ref: "reading", type: "text", value: { as: "plain" }, words: { "": "Reading" } }] });
while ((await ask("search", { words: "Tom was here" })).matches.length === 0);
const on = await ask("read", { ref: "days", after: first.next });
const remove = async (revision) => { try { await tools.${TOOLS}__remove({ revision, refs: ["day-2"] }); return "removed"; } catch (error) { return String(error.message); } };
const refused = await remove(on.revision);
const again = await ask("read", { from: "day-2" });
const gone = await remove(again.revision) === "removed";
return told({ first: first.revision, on: { revision: on.revision, changed: on.changed }, refused, kept: again.section.blocks[0].words[""].slice(0, 20), again: again.revision, gone });`;

/** All that Exo is told once its right is gone, by the surface or by Pi Roam, which may take the tool itself away. */
export const REFUSED = /^(([\w.-]+\([\w-]+\): )?exosurface: no access to this surface|You do not have the right to read this surface\.|Tool \w+ is not available|exosurface__surfaces__tools__\w+ is no longer given here)$/;
/** `direct`: what the calls under the tools answered meanwhile. */
export interface Denied { readonly had: string; readonly told: readonly string[]; readonly direct: readonly string[] }
/** Reads a part, and one of the version `version`, asks on until every way is refused at once, and tells of it. */
const deniedOf = (version: string) => `${ASK}const failed = async (use) => { try { return "gave " + JSON.stringify(await use()); } catch (error) { return String(error.message); } };
const first = await ask("read", { ref: "days" });
const old = await ask("read", { version: "${version}" });
const ways = [["read", { ref: "days", after: first.next }], ["read", { from: "day-150" }], ["read", {}], ["read", { version: old.version, after: old.next }], ["search", { words: "14 may" }], ["search", { words: "nowhere" }]];
let refused;
do { refused = await Promise.all(ways.map(([tool, asked]) => failed(() => ask(tool, asked)))); } while (refused.some((one) => one.startsWith("gave ")));
return told({ had: first.section.blocks[2].words[""].slice(0, 20), told: refused });`;

export type Large = Awaited<ReturnType<typeof openLarge>>;
/** The surface in a session on a server of its own. */
export async function openLarge() {
  let script: string | undefined;
  let answer = Promise.withResolvers<string>();
  const model = await scriptedModel(({ messages }) => {
    const last = messages.at(-1);
    if (last?.role === "user" && script !== undefined) return { run: script };
    if (last !== undefined && last.role !== "user") answer.resolve(wordsOf(last));
    return { say: "" };
  });
  const server = await startServer().catch(async (error: unknown) => { await model.close(); throw error; });
  const close = async () => { try { await server.close(context); } finally { await model.close(); } };
  try {
    const tom = await owner(server, context);
    const session = await startSession(server, tom, model);
    const exo = await clientOf(server, exoOf(session), session);
    // In several changes: Pi Roam ends a connection that sends more than one transfer holds.
    for (let from = 0; from < TRIP.length; from += 60) {
      const drawn = await exo.actIn(0, ...TRIP.slice(from, from + 60));
      if (!drawn.ok) throw new Error(drawn.say);
    }
    const page = await clientOf(server, tom, session);
    const acts = await (await server.client(tom, context)).get(SurfaceActs, { session }, context);
    let comments = 0;
    /** Tom comments on `block`, the cost of the flights. */
    const comment = async (text: string, block = "costs-1") => {
      const name = `comment-${String(++comments)}`;
      const told = await acts.comment({ cause: name, page: "a page", message: name, text, on: { block, thread: name } }, context);
      if (!told.ok) throw new Error(told.say);
    };
    const inTime = async <T>(what: string, wait: Promise<T>) => {
      const late = Promise.withResolvers<never>();
      const timer = setTimeout(() => {
        const asked = model.requests.map(({ messages }) => messages.at(-1)?.role).join(", ");
        page.read().then(({ blocks }) => { late.reject(new Error(`not within 30 s: ${what}; last on the surface: ${blocks.at(-1)?.ref ?? "nothing"}; the model was asked after: ${asked}`)); }, late.reject);
      }, 30_000);
      return Promise.race([wait, late.promise]).finally(() => { clearTimeout(timer); });
    };
    const looks = async <T>(run: string, meanwhile: () => Promise<void> = () => Promise.resolve()): Promise<T> => {
      script = run;
      answer = Promise.withResolvers<string>();
      await comment("Look it up");
      const words = await inTime("what Exo's tools gave it", Promise.race([answer.promise, meanwhile().then(() => answer.promise)]));
      const json = /<<<(.*)>>>/s.exec(words)?.[1];
      if (json === undefined) throw new Error(words.slice(0, 2_000));
      return JSON.parse(json) as T;
    };
    return {
      server, close,
      /** The surface as it is saved now. */
      saved: () => exo.read(),
      /** What a turn starts with when Tom comments on `block`, a cost in Budget: the message Exo got, and its start as data. */
      commented: async (block?: string) => {
        script = undefined;
        const before = turnsOf(model).length;
        await comment("Too much?", block);
        for (const end = Date.now() + 30_000; turnsOf(model).length === before;) {
          if (Date.now() > end) throw new Error("no turn in 30 s");
          await sleep(20);
        }
        const words = turnsOf(model)[before] ?? "";
        return { words, start: viewIn(words) as unknown };
      },
      /** Exo follows the index, looks for a date and reads from there on. */
      searched: () => looks<Searched>(SEARCH),
      /** Exo reads all of Itinerary, part by part. */
      readWhole: () => looks<ReadWhole>(WHOLE),
      /** Tom changes day 2 between two parts Exo reads of Itinerary. */
      overtaken: () => looks<Overtaken>(OVERTAKEN, async () => {
        while (!(await page.read()).blocks.some(({ ref }) => ref === "reading")) await sleep(50);
        const changed = await page.act({ do: "text", ref: "day-2", old: "Day 2:", new: "Tom was here:" });
        if (!changed.ok) throw new Error(changed.say);
      }),
      /** Exo has a part of Itinerary when its role goes; it asks on in every way it has, and is given its role again to tell of it. */
      denied: async (): Promise<Denied> => {
        const worker = await server.client(exoOf(session), context);
        const held = await worker.get(SurfaceActs, { session }, context);
        const { next } = await held.read({ ref: "days" }, context);
        if (next === null) throw new Error("Itinerary came in one part");
        const kept = await page.finish("a version to read");
        if (!kept.ok || kept.version === null) throw new Error("no version was recorded");
        const { version } = kept;
        const old = await held.read({ version }, context);
        if (old.next === null) throw new Error("the version came in one part");
        const oldNext = old.next;
        const calls: readonly ((on: typeof held) => Promise<unknown>)[] = [(on) => on.read({ ref: "days", after: next }, context), (on) => on.read({}, context), (on) => on.read({ version, after: oldNext }, context), (on) => on.search({ words: "14 may" }, context)];
        /** On what it held before, and on what each call of a tool gets anew. */
        const ask = async () => (await Promise.all([() => Promise.resolve(held), () => worker.get(SurfaceActs, { session }, context)].map((acts) =>
          Promise.all(calls.map((call) => acts().then(call).then((given) => `gave ${JSON.stringify(given).slice(0, 200)}`, (error: unknown) => error instanceof Error ? error.message : String(error))))))).flat();
        let direct: readonly string[] = [];
        // With its role Exo loses its model too, for a while longer than its tools, and Pi Roam then ends the turn. So what its script
        // told is read where the owner reads it, in the conversation, and not from what the model is asked next.
        const told = await looks<Omit<Denied, "direct">>(deniedOf(version), async () => (await server.client(tom, context)).root(async (ctx) => {
          const main = withTicks(await mainOf(session, ctx), "read");
          if (main === undefined) throw new Error("Tom may not read the conversation");
          const seen = (what: string, there: (now: ConversationView) => boolean) => until(main.view, (now) => now !== null && there(now as ConversationView), within(what, ctx));
          await seen("Exo's first part of each", ({ docs }) => [0, 1].every((n) => (docs["pi.live"] as LiveState | undefined)?.nestedTools?.[n]?.status === "done"));
          await role(server, session, "none");
          direct = await ask();
          await seen("what Exo's script told", ({ entries }) => entries.some(({ model: said }) => {
            const words = said?.[0]?.role === "toolResult" ? wordsOf(said[0]) : "";
            if (words.includes('<<<{"had"')) answer.resolve(words);
            return words.includes('<<<{"had"');
          }));
          await role(server, session, "editor");
        }, context));
        return { ...told, direct };
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Gives the session's agents this role there, through Pi Roam, and waits until it is so. */
async function role(server: Awaited<ReturnType<typeof startServer>>, session: SessionId, given: "none" | "editor"): Promise<void> {
  const by = { kind: "plugin", plugin: surfacesPlugin.name } as const;
  await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "agent", session }, role: given, source: by, by }, context);
  await server.host.root(async (ctx) => {
    const { answer } = await ctx.get(SessionAccess, { session, callerKey: callerKey(exoOf(session)) });
    await until(answer, (now) => (now === null) === (given === "none"), within(`Exo's role ${given}`, ctx));
  }, context);
}
