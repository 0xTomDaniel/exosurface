// Exo's turns with its own tools on Pi Roam's offline test server, for the tests and demo/insert: a person asks, and Exo runs
// one script after the other. Only the model is scripted. `READ` reads the whole surface the way Exo can, part by part.
import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT as context, type SessionId, type Static } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import type { Reading } from "../exo-form.ts";
import { StoreObject } from "../surface-store.ts";
import type { Insert } from "./every-kind.ts";
import { storedAct, storedRows } from "./stored.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

export type Part = Static<typeof Reading>;
/** A script of Exo's, or what makes one of what the script before it gave back. */
export type Step = string | ((last: Answer) => string | Promise<string>);

const ALL = `const parts = [], index = [], had = new Set();
const all = async (asked) => {
  let after;
  do {
    const part = await tools.${TOOLS}__read({ ...asked, ...(after !== undefined && { after }) });
    parts.push(part);
    index.push(...(part.index ?? []));
    for (const { ref } of part.section.blocks) had.add(ref);
    after = part.next ?? undefined;
  } while (after !== undefined);
};
`;
/** Every part of every section: what stands before the first heading, then each section that no other one holds. */
export const READ = `${ALL}await all({});
for (const { ref } of index) if (ref !== null && !had.has(ref)) await all({ ref });
return { parts };`;
/** Every part of the section `ref`. */
export const reads = (ref: string) => `${ALL}await all(${JSON.stringify({ ref })});
return { parts };`;
/** Writes `parts` back; gives why not when it is refused. */
export const writes = (parts: readonly Part[]) =>
  `return await tools.${TOOLS}__write(${JSON.stringify({ parts })}).catch((error) => ({ refused: String(error.message) }));`;
/** `parts` with their blocks as `change` gives them, each part's by itself. */
export const withBlocks = (parts: readonly Part[], change: (blocks: Part["section"]["blocks"], section: string | null) => Part["section"]["blocks"]): Part[] =>
  parts.map((part) => ({ ...part, section: { ...part.section, blocks: change(structuredClone(part.section.blocks), part.section.ref) } }));

/** What a script of Exo's gave back: what `write` answered or why it was refused, or the parts of `READ`. */
export interface Answer {
  readonly revision?: number;
  readonly refused?: string;
  readonly parts?: Part[];
}

export async function exoTurns() {
  let exo: Script = () => ({ say: "" });
  const model = await scriptedModel((request) => exo(request));
  let server: TestServer;
  try { server = await startServer(); } catch (error) { await model.close(); throw error; }
  return {
    server,
    close: async () => { try { await server.close(context); } finally { await model.close(); } },
    /** A surface `name` drew, and Exo to ask on it. */
    surface: async (name: string, ...edits: Insert[]) => {
      const person: PagePerson = await personAt(server, name);
      const session: SessionId = await startSession(server, await owner(server, context), model);
      const page = await clientOf(server, person, session);
      const drawn = await page.act(...edits);
      if (!drawn.ok) throw new Error(drawn.say);
      const ref = edits[0]?.block.ref ?? "";
      const stored = (table: string) => [...storedRows(server.dataDir, session)].filter(([key]) => key.startsWith(`${table} `));
      const acts = async () => (await server.client(person, context)).get(SurfaceActs, { session }, context);
      /** Does `act`, which `cause` names; Exo runs `steps`. Gives what each answered, once the act has ended. */
      const during = async (cause: string, act: () => Promise<unknown>, steps: readonly Step[]): Promise<Answer[]> => {
        const [left, gave] = [[...steps], [] as Answer[]];
        exo = async ({ messages }) => {
          const last = messages.at(-1);
          if (last?.role === "tool") gave.push(answerIn(wordsOf(last)));
          const next = left.shift();
          return next === undefined ? { say: "" } : { run: typeof next === "string" ? next : await next(gave.at(-1) ?? {}) };
        };
        const told = await act();
        if (!isDeepStrictEqual(told, { ok: true })) throw new Error(JSON.stringify(told));
        await limited(`the end of ${cause}`, async () => {
          while (typeof storedAct(server.dataDir, session, cause)?.["endedAt"] !== "number") await new Promise((done) => setTimeout(done, 20));
        });
        return gave;
      };
      return {
        session, page, stored,
        /** The person asks under `cause`, and Exo runs `steps`. */
        ask: async (cause: string, ...steps: readonly Step[]) => {
          const { request } = await acts();
          return during(cause, () => request({ cause, page: "a page", text: "Please do.", ref }, context), steps);
        },
        /** How many versions there are once every round of Exo's has ended: its turns do not end them by themselves yet. */
        versions: async () => {
          const as = await clientOf(server, exoOf(session), session);
          const did = Math.max(0, ...stored("operations").map(([, body]) => (JSON.parse(body) as { readonly round: number | null }).round ?? 0));
          for (let round = 0; round <= did + 20; round++) {
            const ended = await as.endRound(round);
            if (!ended.ok) throw new Error(ended.say);
          }
          return stored("versions").length;
        },
        /** A comment on `block`, which Exo leaves without an answer. */
        comment: async (block: string) => {
          const [cause, { comment }] = [`on ${block}`, await acts()];
          await during(cause, () => comment({ cause, page: "a page", message: `m-${block}`, text: `About ${block}`, on: { block, thread: `t-${block}` } }, context), []);
        },
        comments: () => server.host.root(async (ctx) =>
          (await (await ctx.get(StoreObject, {})).threadMessages.of.page({ session }, 20, ctx)).items.map(({ thread, block, text }) => ({ thread, block, text })), context),
      };
    },
  };
}
/** What a script gave back, in the words the model gets. */
const answerIn = (words: string): Answer => {
  const from = words.indexOf("{"), to = words.lastIndexOf("}");
  if (from < 0) throw new Error(words);
  return JSON.parse(words.slice(from, to + 1)) as Answer;
};
