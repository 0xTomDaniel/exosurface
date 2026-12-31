// Naming on Pi Roam's offline test server, for its tests and demo/naming. Real: the server, its worker, the page, the plugin and
// what it saves. Stands in: the model, and in `namingPlugins` for the surface's screen one with its title alone and the calls
// it sends an act with. The real one: surface-in-app.test.ts, title-in-app.test.ts and demo/naming.
import { randomUUID } from "node:crypto";
import { subscribe } from "node:diagnostics_channel";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, ThingsList, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { CompatibleKind, type ModelId, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { SurfaceActs } from "../../contract.ts";
import { TOOLS } from "../../demo/estimate.ts";
import { type Answer, type Script, scriptedModel, wordsOf } from "../../demo/scripted-model.ts";
import { ModelsKind, SurfaceName } from "../../naming/contract.ts";
import { PACKAGE, pluginsWith } from "../start-server.ts";
import { insert, plain } from "../every-kind.ts";
import { clientOf } from "../support.ts";

/** First words whose save fails, and first words whose save hangs far longer than an act may wait. */
export const SAVE_FAILS = "Save fails";
export const SAVE_HANGS = "Save hangs";

const over = new Set<unknown>();
const OVER = "exosurface-test:naming-over";
subscribe(OVER, (session) => { over.add(session); });
/** Waits until the naming of `session` is over, whichever way: nothing writes a name there afterwards. The server runs a copy that tells it (`tellsOver`). */
export async function nameOver(session: SessionId): Promise<void> {
  for (const end = Date.now() + 30_000; !over.has(session); await new Promise((done) => setTimeout(done, 20))) {
    if (Date.now() > end) throw new Error("the naming did not end");
  }
}
/** Has the copy of the plugin in `folder` tell when a naming is over. */
export async function tellsOver(folder: string): Promise<void> {
  const file = join(folder, PACKAGE, "naming/server.ts");
  const code = await readFile(file, "utf8");
  const failed = 'reportError("exosurface: a surface keeps the name New surface", error);\n          })';
  if (code.split(failed).length !== 2) throw new Error(`naming/server.ts no longer ends a naming by ${failed}`);
  await writeFile(file, `import { channel } from "node:diagnostics_channel";\n${code}`.replace(failed, `${failed}.finally(() => { channel(${JSON.stringify(OVER)}).publish(session); })`));
}

/** The plugin without the surface's drawing, whose packages the copy lacks, with the two saves above, and telling when a naming is over. */
export async function namingPlugins(): Promise<string> {
  const folder = await pluginsWith({ "web.tsx": "./test/naming/web.tsx" });
  await writeFile(join(folder, PACKAGE, "surface-screen.tsx"), 'export const SurfaceScreen = ({ name }: { readonly name: string }) => <div className="exo-editor"><h1 className="surface-name"><span>{name}</span></h1></div>;\n');
  // The app's other way to the drawing: what stands in place of a surface that is in Trash. Nothing here is deleted from a page that has it open.
  await writeFile(join(folder, PACKAGE, "home/trash/trashed.tsx"), 'import type { ReactNode } from "react";\nexport const Trashed = ({ children }: { readonly children: ReactNode }) => children;\n');
  const store = join(folder, PACKAGE, "naming/server.ts");
  const names = await readFile(store, "utf8");
  const saves = "first: async ({ session, words }, ctx) => {";
  if (names.split(saves).length !== 2) throw new Error(`naming/server.ts no longer saves the first words by ${saves}`);
  await writeFile(store, names.replace(saves, `${saves}
        if (words === ${JSON.stringify(SAVE_FAILS)}) throw new Error("the disk is full");
        if (words === ${JSON.stringify(SAVE_HANGS)}) {
          await new Promise((done) => setTimeout(done, 10_000)); // Not for ever: a server that stops would wait for it.
          throw new Error("the disk hung");
        }`));
  await tellsOver(folder);
  return folder;
}

/** A short request for a plan, and the plan Exo writes for it on a surface with nothing else on it. */
export const REQUEST = "Plan two days in Rome";
export const PLAN = ["Day 1: the Forum", "Day 2: the Vatican"];
const DRAWS = `const { revision } = await tools.${TOOLS}__read({});
return await tools.${TOOLS}__insert({ revision, blocks: ${JSON.stringify(PLAN.map((words, at) => ({ ref: `day${String(at)}`, type: "text", value: { as: "plain" }, words: { "": words } })))} });`;
/** Exo writes the plan at the first thing it is told, and nothing afterwards. */
export const writesPlan: Script = ({ messages }) => (messages.some(({ role }) => role === "assistant") ? { say: "" } : { run: DRAWS });

/** The model that both answers Exo's turns, by `turn`, and names surfaces. A name is held until it is given. */
export async function namingModel(turn: Script = () => ({ say: "" })) {
  const asked: { readonly model: string | undefined; readonly prompt: string }[] = [];
  let answer: Answer | Promise<Answer> = { say: "Unnamed" };
  let free: (() => void) | undefined;
  const model = await scriptedModel(
    turn,
    async ({ model: id, messages }) => {
      asked.push({ model: id, prompt: messages.map(wordsOf).join("\n") });
      return answer;
    },
  );
  return {
    baseUrl: model.baseUrl,
    /** Every naming call so far. */
    asked,
    turns: model.requests,
    /** What it answers when asked for a name from now on. */
    answers: (next: Answer) => { answer = next; },
    /** Holds the next naming call until the function it answers is called. */
    hold: (next: Answer) => {
      answer = new Promise((resolve) => { free = () => { resolve(next); }; });
      return () => { free?.(); };
    },
    close: () => model.close(),
  };
}

/** What a person does on a surface that Exo is told of. */
export type Sent = "request" | "comment" | "press" | "look" | "press with a finished change";

/** Sends an act of `who`'s with `words` in it, by the calls a page sends it with. */
export async function send(server: TestServer, who: PagePerson, session: SessionId, kind: Sent, words: string): Promise<void> {
  const page = randomUUID();
  const mine = await clientOf(server, who, session, context, page);
  const acts = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
  const act = { cause: randomUUID(), page };
  /** A block of theirs for the act to be about. */
  const block = async (...[form, texts]: [Parameters<typeof insert>[1], Parameters<typeof insert>[2]]): Promise<string> => {
    const ref = `b${randomUUID().slice(0, 6)}`;
    const told = await mine.act(insert(ref, form, texts));
    if (!told.ok) throw new Error(`the block was refused: ${told.say}`);
    return ref;
  };
  const line = () => block(plain, { "": words });
  const button = () => block({ type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": words });
  const told = await {
    request: () => acts.request({ ...act, text: words, ref: null }, context),
    comment: async () => acts.comment({ ...act, message: randomUUID(), text: words, on: { block: await line(), thread: randomUUID() } }, context),
    press: async () => acts.press({ ...act, ref: await button() }, context),
    look: async () => acts.look({ ...act, at: 0, finished: [await line()] }, context),
    "press with a finished change": async () => acts.press({ ...act, ref: await button(), at: 0, finished: [await line()] }, context),
  }[kind]();
  acts.release();
  mine.release();
  if (!told.ok) throw new Error(`the ${kind} was refused: ${told.say}`);
}

/** Sends requests of `who`'s from one page at the same moment. */
export async function requestAtOnce(server: TestServer, who: PagePerson, session: SessionId, ...texts: readonly string[]): Promise<void> {
  const page = randomUUID();
  const mine = await clientOf(server, who, session, context, page);
  const acts = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
  const told = await Promise.all(texts.map((text) => acts.request({ cause: randomUUID(), page, text, ref: null }, context)));
  acts.release();
  mine.release();
  for (const answer of told) if (!answer.ok) throw new Error(`a request was refused: ${answer.say}`);
}

/** Has `session` talk to Exo by `main` and make its further conversations with `beside`, as `who` chooses them. */
export async function useBeside(server: TestServer, who: PagePerson, session: SessionId, beside: { readonly provider: ProviderId; readonly model: string }, main: typeof beside): Promise<void> {
  const choice = ({ provider, model }: typeof beside): ModelChoice => ({ provider, model: model as ModelId, thinking: "off" });
  await (await server.client(who, context)).root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
    const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the session's agent", ctx))).rows;
    const thing = row && idOf(AgentKind, row);
    if (thing === undefined) throw new Error("the session has no agent");
    const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
    const conversation = await until(agent.main, (key) => key !== null, within("the main conversation", ctx));
    const configure = withTicks(agent, "configure");
    if (configure === undefined || conversation === null) throw new Error("this person may not choose the session's models");
    await configure.setModel({ conversation, model: choice(main) }, ctx);
    await configure.setModel({ model: choice(beside) }, ctx);
  }, context);
}

/** A provider with an address of its own that nobody signed in to, from the Pi's own models.json. */
export async function unsignedProvider(server: TestServer, owner: PagePerson): Promise<ProviderId> {
  const file = join(server.dataDir, "models.json");
  const { providers } = z.object({ providers: z.record(z.unknown()) }).parse(JSON.parse(await readFile(file, "utf8")));
  await writeFile(file, JSON.stringify({ providers: { ...providers, unsigned: { api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1", models: [{ id: "small", contextWindow: 200_000, maxTokens: 8_000 }] } } }));
  const { pi } = await thingsStore(server.host, context);
  return (await server.client(owner, context)).root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace: pi, kind: CompatibleKind.name, from: "" });
    const { rows } = await until(list, (now) => now.rows.some(({ name }) => name === "unsigned"), within("the provider", ctx));
    const [row] = rows.filter(({ name }) => name === "unsigned");
    if (row === undefined) throw new Error("the provider is gone");
    return row.thing as string as ProviderId;
  }, context);
}

/** The setting of Exo's models as `who` holds it. */
export async function modelsSetting<T>(server: TestServer, who: PagePerson, use: (setting: Awaited<ReturnType<typeof holdSetting>>) => Promise<T>): Promise<T> {
  const held = await holdSetting(server, who);
  try {
    return await use(held);
  } finally {
    held.release();
  }
}
/** Where Pi Roam's settings screen shows it. */
export async function settingPath(server: TestServer): Promise<string> {
  const { pi } = await thingsStore(server.host, context);
  return `/w/${pi}/t/${await settingId(server)}/settings`;
}
const settingId = (server: TestServer) =>
  server.host.root(async (ctx) => until((await ctx.get(OneThing, { kind: ModelsKind.name })).thing, (id) => id !== "", within("the setting", ctx)), context);
async function holdSetting(server: TestServer, who: PagePerson) {
  const { pi } = await thingsStore(server.host, context);
  const thing = await settingId(server);
  return (await server.client(who, context)).get(ModelsKind.contract, { workspace: pi, thing }, context);
}
/** Has `who` choose the model that names surfaces. */
export async function chooseNamer(server: TestServer, who: PagePerson, provider: ProviderId, model: string): Promise<void> {
  const choice: ModelChoice = { provider, model: model as ModelId, thinking: "off" };
  await modelsSetting(server, who, async (held) => {
    const edit = withTicks(held, "edit");
    if (edit === undefined) throw new Error(`${who.name} may not choose the model`);
    await edit.setNamer({ choice }, context);
  });
}

/** The name of `session` as the server has it. */
export function nameOf(server: TestServer, session: SessionId): Promise<string> {
  return server.host.root(async (ctx) => (await until((await ctx.get(Workspace, { workspace: session })).info, () => true, ctx)).name, context);
}

/** Asks the server itself to rename `session` as `who`, as a page that offers no such field could be made to; answers what it says. */
export async function rename(server: TestServer, who: PagePerson, session: SessionId, name: string) {
  const held = await (await server.client(who, context)).get(SurfaceName, { session }, context);
  try {
    return await held.rename({ name }, context);
  } finally {
    held.release();
  }
}

/** Renames `session` as Pi Roam's own screens do, past Exo. */
export async function renameElsewhere(server: TestServer, session: SessionId, name: string): Promise<void> {
  await server.host.root(async (ctx) => {
    const may = withTicks(await ctx.get(Workspace, { workspace: session }), "rename");
    await may?.setName({ name }, ctx);
  }, context);
}
