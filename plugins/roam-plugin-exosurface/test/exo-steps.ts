// Exo at work one request at a time, on Pi Roam's offline test server with the plugin's own server.ts and worker processes: the
// test gets each request of the model and gives its answer, so it knows between which two steps a person acted.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type Answer, type InParts, type ModelRequest, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { insert, plain } from "./every-kind.ts";
import { storedAct } from "./stored.ts";
import { clientOf, personAt, startServer } from "./support.ts";

/** What a person can do for Exo to hear of. */
export const KINDS = ["look", "comment", "request", "selection", "press"] as const;
export type Kind = (typeof KINDS)[number];

/** Exo reads the surface: a step that changes nothing. */
export const reads: Answer = { run: `await tools.${TOOLS}__read({}); return {};` };
/** Exo puts `next` in the place of `old` in the line `ref`, for the act `answers` when it names one. */
export const changes = (ref: string, old: string, next: string, answers?: string): Answer => ({
  run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__change({ revision, edits: [${JSON.stringify({ ref, old, new: next })}]${answers === undefined ? "" : `, answers: ${JSON.stringify(answers)}`} });`,
});
export const replies = (thread: string, text: string): Answer => ({ run: `return await tools.${TOOLS}__reply(${JSON.stringify({ thread, text })});` });
export const ends: Answer = { say: "" };

/** One request of the model, open until it is answered. */
class Step {
  readonly #request: ModelRequest;
  readonly answer: (given: Answer | InParts) => void;
  constructor(request: ModelRequest, answer: (given: Answer | InParts) => void) {
    this.#request = request;
    this.answer = answer;
  }
  /** All it holds, a message each, oldest first. */
  get words(): readonly string[] { return this.#request.messages.map(wordsOf); }
  /** The surface as it stands, which each request ends with. */
  get view(): string { return this.#request.view ?? ""; }
  /** The acts in it, in the order Exo reads them. */
  get acts(): readonly string[] {
    return this.#request.messages.filter(({ role }) => role === "user").flatMap((message) => [...wordsOf(message).matchAll(/<surface-act>\{"act":"([^"]+)"/g)].flatMap(([, act]) => act ?? []));
  }
}

/** `beside`: folders of other plugins Exo has; `facets` as `startServer` has them. */
export async function exoInSteps(beside: readonly string[] = [], facets?: Readonly<Record<string, string>>) {
  const open: Step[] = [];
  const model = await scriptedModel((request) => new Promise<Answer | InParts>((answer) => { open.push(new Step(request, answer)); }));
  let server = await startServer({ beside, ...(facets && { facets }) }).catch(async (error: unknown) => { await model.close(); throw error; });
  const ann = await personAt(server, "Ann");
  return {
    ann, model,
    /** Pi Roam as it runs now. */
    get server() { return server; },
    /** Ends the server and starts it again on its data. A surface from before is then known by its session and its steps alone. */
    restart: async () => { server = await server.restart(context); },
    close: async () => { try { await server.close(context); } finally { await model.close(); } },
    /** A new session with lines and a button on its surface, which Ann has open. */
    surface: async () => {
      open.length = 0;
      const session = await startSession(server, ann, model);
      const page = await clientOf(server, ann, session);
      const button = { type: "button", text: true, value: { action: "book", sends: [], look: "primary" } } as const;
      const drawn = await page.act(...["museum", "lunch", "tram", "dinner"].map((ref) => insert(ref, plain, { "": `${ref} one` })), insert("go", button, { "": "Book it" }));
      assert.ok(drawn.ok, JSON.stringify(drawn));
      const client = await server.client(ann, context);
      const { look, comment, request, press, pause } = await client.get(SurfaceActs, { session }, context);
      const document = await client.get(SurfaceDocument, { session }, context);
      const report = await follow(server, ann, session);
      const by = (cause: string) => ({ cause, page: "a page" });
      const acts: Readonly<Record<Kind, (cause: string) => Promise<unknown>>> = {
        look: async (cause) => {
          const typed = await (await (await page.text("dinner")).typist()).type("late ");
          assert.equal(typed.kind, "applied");
          return look({ ...by(cause), at: (await page.read()).revision, finished: ["dinner"] }, context);
        },
        comment: (cause) => comment({ ...by(cause), message: `m ${cause}`, text: `About ${cause}`, on: { block: "lunch", thread: `t ${cause}` } }, context),
        request: (cause) => request({ ...by(cause), text: `Please do ${cause}`, ref: "tram" }, context),
        selection: (cause) => request({ ...by(cause), text: `Please do ${cause}`, ref: null, about: ["museum", "dinner"] }, context),
        press: (cause) => press({ ...by(cause), ref: "go" }, context),
      };
      const has = async (cause: string) => {
        const over = Date.now() + 20_000;
        while (typeof storedAct(server.dataDir, session, cause)?.["acceptedAt"] !== "number") {
          assert.ok(Date.now() < over, `Pi Roam has ${cause}`);
          await sleep(10);
        }
      };
      /** Each act as the page heard of it last: one that ended leaves the report when the next in its place ends. */
      const states = () => Object.fromEntries(report.heard.flatMap(({ causes }) => causes.map((one) => [one.cause, inWord(one)])));
      return {
        session, page, document, report,
        /** Ann acts, and Pi Roam has it for Exo. */
        act: async (kind: Kind, cause: string) => {
          assert.deepEqual(await acts[kind](cause), { ok: true });
          await has(cause);
        },
        reply: async (cause: string, thread: string, text = `About ${cause}`) => {
          assert.deepEqual(await comment({ ...by(cause), message: `m ${cause}`, text, on: { thread } }, context), { ok: true });
          await has(cause);
        },
        /** Ann presses Try again at her comment `cause`, as the page sends it: the act is `cause+`. */
        again: async (cause: string, thread: string, text = `About ${cause}`) => {
          const told = await comment({ ...by(`${cause}+`), message: `m ${cause.replace(/\++$/, "")}`, text, on: { thread } }, context);
          if (told.ok) await has(`${cause}+`);
          return told;
        },
        /** Ann does it without waiting for more than its answer. */
        sent: (kind: Kind, cause: string) => acts[kind](cause),
        pause: (paused: boolean) => pause({ page: "a page", paused }, context),
        /** The next request of the model that no one took yet. */
        step: async (within = 30_000): Promise<Step> => {
          const over = Date.now() + within;
          for (;;) {
            const next = open.shift();
            if (next !== undefined) return next;
            assert.ok(Date.now() < over, "Exo's model is asked again");
            await sleep(10);
          }
        },
        states,
        /** The same once each of these has its end. */
        ended: async (...causes: string[]) => {
          await report.hears(`the end of ${causes.join(" and ")}`, () => causes.every((cause) => report.heard.some((now) => now.causes.some((one) => one.cause === cause && one.ended !== undefined))));
          return states();
        },
      };
    },
  };
}
