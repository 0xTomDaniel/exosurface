// Long conversations with Exo on Pi Roam's offline test server, for test/compaction.test.ts and demo/compaction. Real: the
// server, its session workers, the plugin and Pi Roam's own compaction and history. Stands in: the model, which says itself how
// many tokens a request took, so no test sends hundreds of thousands of them.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, ThingsList, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { type ModelId, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { type Answer, type ModelRequest, scriptedModel, wordsOf } from "../../demo/scripted-model.ts";

/** A model of a test: the provider in the Pi's models.json that serves it, its id there and its context window. */
export interface TestModel {
  readonly from: string;
  readonly id: string;
  readonly window: number;
}

/** What a compaction summed up says in place of what was said. */
export const SUMMARY = "Summary: a trip is being planned.";
/** Words said first and never again: only the history has them after a compaction. */
export const EARLY = "The hotel is called Quirinale";
/** About 25,000 tokens: Pi Roam keeps the newest 20,000 as they are, so what came before this is what a summary replaces. */
export const LONG = "plan ".repeat(20_000);

/** The model of these tests. It answers a turn as `answers` says, and sums a conversation up as SUMMARY. */
export async function countingModel() {
  let next: readonly (Answer | Promise<Answer>)[] = [];
  const summed: ModelRequest[] = [];
  const model = await scriptedModel(
    () => {
      const [now = { say: "Noted." }, ...later] = next;
      next = later;
      return now;
    },
    (request) => {
      summed.push(request);
      return { say: SUMMARY };
    },
  );
  return {
    ...model,
    /** The requests to sum a conversation up. */
    summed: summed as readonly ModelRequest[],
    /** What it answers to the next requests of a turn, in order; after them "Noted." */
    answers: (...answers: readonly (Answer | Promise<Answer>)[]) => { next = answers; },
  };
}
export type CountingModel = Awaited<ReturnType<typeof countingModel>>;

/** Has the Pi offer `models`, each at the scripted model's address, as its models.json does. */
export async function offer(server: TestServer, model: CountingModel, models: readonly TestModel[]): Promise<void> {
  const providers = Object.fromEntries([...new Set(models.map(({ from }) => from))].map((from) => [from, {
    api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline",
    models: models.filter((one) => one.from === from).map(({ id, window }) => ({ id, api: "openai-completions", contextWindow: window, maxTokens: 8_000 })),
  }]));
  await writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers }));
}

/** The provider that offers `id` to sessions made in the Pi, once it does. */
export async function providerOf(server: TestServer, id: string): Promise<ProviderId> {
  const { pi } = await thingsStore(server.host, context);
  return server.host.root(async (ctx) => {
    const models = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
    if (models.list === undefined) throw new Error("the server may not list the models");
    for (const end = Date.now() + 20_000; Date.now() < end;) {
      const row = (await models.list({}, ctx)).find(({ models: offered }) => offered.some(({ model }) => model === id));
      if (row !== undefined) return row.provider;
      await sleep(20);
    }
    throw new Error(`no provider offers ${id}`);
  }, context);
}

/** An entry of the session's conversation, as Pi Roam keeps it. */
interface Entry {
  readonly id: number;
  readonly kind: string;
  readonly head?: number | "self";
  readonly model?: readonly { readonly role: string; readonly content?: unknown }[];
}
export interface Talk {
  readonly session: SessionId;
  /** Says `words` to Exo and waits until its turn and any compaction beside it are over. Gives the turn's requests and what was to be summed up meanwhile. */
  say(words: string, ...answers: readonly (Answer | Promise<Answer>)[]): Promise<{ readonly requests: readonly ModelRequest[]; readonly summed: readonly ModelRequest[] }>;
  /** Says `words` while Exo is at work: they wait behind its turn. */
  behind(words: string): Promise<void>;
  /** Every entry of the conversation, oldest first: its history. */
  history(): Promise<readonly Entry[]>;
  /** The compaction entries among them. */
  compactions(): Promise<readonly Entry[]>;
  /** Has Exo use another model from now on. */
  choose(next: TestModel): Promise<void>;
  /** Ends the session's worker as a crash would; the next words start another. */
  kill(): Promise<void>;
  release(): void;
}

/** A surface of `who`'s whose Exo uses `choice`, with a conversation on it: EARLY, answered with so many words that a summary replaces EARLY. `used`: the tokens it takes by then. */
export async function longTalk(server: TestServer, who: PagePerson, model: CountingModel, choice: TestModel, used: number): Promise<Talk> {
  const provider = await providerOf(server, choice.id);
  const { pi } = await thingsStore(server.host, context);
  const session = await server.host.root(async (ctx) => {
    const input = { model: { provider, model: choice.id as ModelId, thinking: "off" as const } };
    const made = await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace: pi, name: "Trip", input, by: { kind: "person", person: who.person } }, ctx);
    return sessionOf(made.workspace);
  }, context);
  const client = await server.client(who, context);
  const { conversation, choose } = await client.root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
    const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the session's agent", ctx))).rows;
    const thing = row && idOf(AgentKind, row);
    if (thing === undefined) throw new Error("the session has no agent");
    const agent = await client.get(AgentKind.contract, { workspace: session, thing }, context);
    const main = await until(agent.main, (key) => key !== null, within("the main conversation", ctx));
    if (main === null) throw new Error("the session has no conversation");
    const choose = async (next: TestModel) => {
      const may = withTicks(agent, "configure");
      if (may === undefined) throw new Error(`${who.name} may not choose the model`);
      await may.setModel({ conversation: main, model: { provider: await providerOf(server, next.id), model: next.id as ModelId, thinking: "off" } }, context);
    };
    return { conversation: main, choose };
  }, context);
  // Held, so its worker stays from one turn to the next.
  const hold = async () => {
    const held = await client.get(AgentConversation, { session, conversation }, context);
    const main = withTicks(held, "read", "send");
    if (main === undefined) throw new Error(`${who.name} may not talk to Exo`);
    return { main, release: () => { held.release(); } };
  };
  let { main, release } = await hold();
  const history = async () => {
    const all: Entry[] = [];
    for (let more = true; more;) {
      const last = all.at(-1);
      const page = await main.entries({ order: "ascending", limit: 100, ...(last === undefined ? {} : { minEntry: (last.id + 1) as never }) }, context);
      all.push(...(page.items as Entry[]));
      more = page.more;
    }
    return all;
  };
  const talk: Talk = {
    session,
    say: async (words, ...answers) => {
      const [turns, sums] = [model.requests.length, model.summed.length];
      model.answers(...answers);
      await main.submit({ parts: [words], whenBusy: "followUp", requestId: uuidv7() }, context);
      // Its own: another conversation may go on meanwhile.
      while (!model.requests.slice(turns).some(({ messages }) => messages.some((message) => wordsOf(message).includes(words)))) await sleep(5);
      await until(main.view, (view) => {
        const live = (view as ConversationView | null)?.docs["pi.live"];
        return live !== undefined && live["run"] === undefined && live["compactions"] === undefined;
      }, within("the end of Exo's turn", context));
      return { requests: model.requests.slice(turns), summed: model.summed.slice(sums) };
    },
    behind: async (words) => { await main.submit({ parts: [words], whenBusy: "followUp", requestId: uuidv7() }, context); },
    history,
    compactions: async () => (await history()).filter(({ kind }) => kind === "pi.compaction"),
    choose,
    kill: async () => {
      const now = (await server.workers(context))[session];
      if (now?.status !== "running") throw new Error("the session has no worker that runs");
      release();
      process.kill(now.pid, "SIGKILL");
      for (;;) {
        const next = (await server.workers(context))[session];
        if (next === undefined || !("pid" in next) || next.pid !== now.pid) break;
        await sleep(5);
      }
      // Pi Roam lets a dead worker rest for a second; this ends the rest.
      (await (await server.host.registry(ServerRuntime, context)).value.runner(context))?.retry(session);
      ({ main, release } = await hold());
    },
    release: () => { release(); },
  };
  await talk.say(EARLY, { say: LONG, used });
  return talk;
}

/** Exo's script: it searches the history for `word`, by Pi Roam's own tool, and reads the entries it finds with the other. */
export const recall = (word: string): Answer => ({
  run: `const tools_ = "pi__context__tools__";
let found = await tools[tools_ + "search"]({ query: ${JSON.stringify(word)} });
for (let left = 100; found.incomplete && found.hits.length === 0 && left > 0; left -= 1) found = await tools[tools_ + "search"]({ query: ${JSON.stringify(word)} });
return await tools[tools_ + "read"]({ mode: "items", entries: found.hits.map(({ entry }) => entry), around: 0 });`,
});

/** Whether a request still has the words EARLY, and whether it has the summary. */
export const has = ({ messages }: ModelRequest) => {
  const words = messages.map(wordsOf).join("\n");
  return { early: words.includes(EARLY), summary: words.includes(SUMMARY) };
};
