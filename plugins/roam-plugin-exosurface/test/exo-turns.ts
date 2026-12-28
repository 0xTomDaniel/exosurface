// Exo's turns with its own tools on Pi Roam's offline test server, for the tests and demo/insert: a person asks, and Exo runs
// one script after the other. Only the model is scripted. `READ` reads the whole surface the way Exo can, part by part.
import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod/v4";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import type { Insert } from "./every-kind.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

/** What a script of Exo's gives back: what its last call answered or why it was refused, or the parts of a read. What more a part has goes back with it. */
const Block = z.looseObject({ ref: z.string(), type: z.string(), value: z.record(z.string(), z.unknown()).optional(), parent: z.string().nullable(), words: z.record(z.string(), z.string()), cut: z.unknown().optional() });
const Part = z.looseObject({ revision: z.int(), asRead: z.string(), next: z.string().nullable(), section: z.looseObject({ ref: z.string().nullable(), blocks: z.array(Block) }) });
export type Part = z.infer<typeof Part>;
const Answer = z.strictObject({ revision: z.int().optional(), thread: z.string().optional(), refused: z.string().optional(), parts: z.array(Part).optional() });
export type Answer = z.infer<typeof Answer>;
/** A script of Exo's, or what makes one of what the script before it gave back and the newest words Exo was told; `say`: words outside the surface. */
export type Step = string | { readonly say: string } | ((last: Answer, told: string) => string | Promise<string>);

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
/** One part of the section `ref`, the one after `after` when it is given. */
export const readsOne = (ref: string, after?: string | null) => `return { parts: [await tools.${TOOLS}__read(${JSON.stringify({ ref, ...(after != null && { after }) })})] };`;
/** Writes `parts` back; gives why not when it is refused. */
export const writes = (parts: readonly Part[]) =>
  `return await tools.${TOOLS}__write(${JSON.stringify({ parts })}).catch((error) => ({ refused: String(error.message) }));`;
/** `parts` with their blocks as `change` gives them, each part's by itself. */
export const withBlocks = (parts: readonly Part[], change: (blocks: Part["section"]["blocks"], section: string | null) => Part["section"]["blocks"]): Part[] =>
  parts.map((part) => ({ ...part, section: { ...part.section, blocks: change(structuredClone(part.section.blocks), part.section.ref) } }));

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
      const acts = async () => (await server.client(person, context)).get(SurfaceActs, { session }, context);
      /** Does `act`, which `cause` names; Exo runs `steps`. Gives what each answered, once the act has ended. */
      const during = async (cause: string, act: () => Promise<unknown>, steps: readonly Step[]): Promise<Answer[]> => {
        const [left, gave] = [[...steps], [] as Answer[]];
        exo = async ({ messages }) => {
          const last = messages.at(-1);
          if (last?.role === "tool") gave.push(answerIn(wordsOf(last)));
          const next = left.shift();
          if (next === undefined) return { say: "" };
          if (typeof next === "object") return next;
          return { run: typeof next === "string" ? next : await next(gave.at(-1) ?? {}, wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "user" })) };
        };
        const told = await act();
        if (!isDeepStrictEqual(told, { ok: true })) throw new Error(JSON.stringify(told));
        const report = await (await server.client(person, context)).get(SurfaceReport, { session }, context);
        await until(report.exo, ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined), within(`the end of ${cause}`, context));
        report.release();
        return gave;
      };
      let said = 0;
      return {
        session, page, person, acts, during,
        /** The person asks under `cause`, and Exo runs `steps`. */
        ask: async (cause: string, ...steps: readonly Step[]) => {
          const { request } = await acts();
          return during(cause, () => request({ cause, page: "a page", text: "Please do.", ref }, context), steps);
        },
        /** The version of Exo's latest round, null when it changed nothing. A turn ends its round by itself, a moment later; told twice, the end names the same one. */
        version: async () => {
          const as = await clientOf(server, exoOf(session), session);
          let version: string | null = null;
          for (const round of (await page.round()).rounds) {
            const ended = await as.endRound(round);
            if (!ended.ok) throw new Error(ended.say);
            version = ended.version;
          }
          return version;
        },
        /** A comment on `block`, which Exo leaves without an answer. */
        comment: async (block: string) => {
          const [cause, { comment }] = [`on ${block}`, await acts()];
          said++;
          await during(cause, () => comment({ cause, page: "a page", message: `m-${block}`, text: `About ${block}`, on: { block, thread: `t-${block}` } }, context), []);
        },
        /** The comments as the person's page has them. */
        comments: async () => {
          const held = await (await server.client(person, context)).get(SurfaceThreads, { session }, context);
          await until(held.messages, (now) => now.length >= said, within(`${String(said)} comments`, context));
          const comments = held.messages.value.map(({ thread, block, text }) => ({ thread, block, text }));
          held.release();
          return comments;
        },
      };
    },
  };
}
/** What a script gave back, in the words the model gets. */
const answerIn = (words: string): Answer => {
  const from = words.indexOf("{"), to = words.lastIndexOf("}");
  if (from < 0) throw new Error(words);
  return Answer.parse(JSON.parse(words.slice(from, to + 1)));
};
