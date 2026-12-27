// Naming on Pi Roam's offline test server, for its tests and demo/naming. Real: the server, its worker, the page, the plugin and
// what it saves. Stands in: the model, and, as no page can send a request or a comment yet, a press kept under that kind.
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, ThingsList, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { CompatibleKind, type ModelId, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../../contract.ts";
import { type Answer, scriptedModel, wordsOf } from "../../demo/scripted-model.ts";
import { ModelsKind } from "../../naming/contract.ts";
import { PACKAGE, pluginsWith } from "../start-server.ts";
import { opened } from "../support.ts";

/** First words whose save fails, and first words whose save never ends. */
export const SAVE_FAILS = "Save fails";
export const SAVE_HANGS = "Save hangs";

/** The plugin, with a title that can be renamed, with a press of a button named `request…` or `comment…` kept as one, and with the two saves above. */
export async function namingPlugins(): Promise<string> {
  const folder = await pluginsWith({ "web.tsx": "./test/naming/web.tsx" });
  await writeFile(join(folder, PACKAGE, "home/surface-placeholder.tsx"), `export { SurfacePlaceholder } from "../test/naming/title.tsx";\n`);
  const acts = join(folder, PACKAGE, "acts.ts");
  const text = await readFile(acts, "utf8");
  const kept = 'kind: "press", person';
  if (text.split(kept).length !== 2) throw new Error(`acts.ts no longer keeps a press by ${kept}`);
  const returned = "return { ref, text:";
  if (text.split(returned).length !== 2) throw new Error(`acts.ts no longer answers what Exo is asked by ${returned}`);
  await writeFile(acts, text
    .replace(kept, 'kind: ref.startsWith("request") ? "request" : ref.startsWith("comment") ? "comment" : "press", person')
    .replace(returned, 'return { ref, ...(ref.startsWith("press") ? {} : { said: now.words(ref, "") }), text:'));
  const store = join(folder, PACKAGE, "naming/server.ts");
  const names = await readFile(store, "utf8");
  const saves = "first: async ({ session, words }, ctx) => {";
  if (names.split(saves).length !== 2) throw new Error(`naming/server.ts no longer saves the first words by ${saves}`);
  await writeFile(store, names.replace(saves, `${saves}
        if (words === ${JSON.stringify(SAVE_FAILS)}) throw new Error("the disk is full");
        if (words === ${JSON.stringify(SAVE_HANGS)}) await new Promise(() => undefined);`));
  return folder;
}

/** The model that both answers Exo's turns and names surfaces. A name is held until it is given. */
export async function namingModel() {
  const asked: { readonly model: string | undefined; readonly prompt: string }[] = [];
  let answer: Answer | Promise<Answer> = { say: "Unnamed" };
  let free: (() => void) | undefined;
  const model = await scriptedModel(
    () => ({ say: "" }),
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

/** Puts a button on `session`'s surface as Exo does, and has `who` press it. Its name says what the press is kept as. */
export async function send(server: TestServer, who: PagePerson, session: SessionId, kind: "request" | "comment" | "press", words: string): Promise<void> {
  const ref = `${kind}${randomUUID().slice(0, 6)}`;
  const page = randomUUID();
  const exo = await server.client({ kind: "worker", session }, context);
  await exo.root(async (ctx) => {
    const acts = await ctx.get(SurfaceActs, { session });
    const { revision } = await acts.read(ctx);
    await acts.insert({ id: randomUUID(), round: 0, asked: { revision, blocks: [{ ref, type: "button", value: { action: "go", sends: [], look: "primary" }, words: { "": words } }] } }, ctx);
  }, context);
  const client = await server.client(who, context);
  await opened(client, session, page);
  const told = await client.root(async (ctx) => (await ctx.get(SurfaceActs, { session })).press({ cause: randomUUID(), ref, page }, ctx), context);
  if (!told.ok) throw new Error(`the press was refused: ${told.say}`);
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
  const { providers } = JSON.parse(await readFile(file, "utf8")) as { providers: Record<string, unknown> };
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

/** Renames `session` as Pi Roam's own screens do, past Exo. */
export async function renameElsewhere(server: TestServer, session: SessionId, name: string): Promise<void> {
  await server.host.root(async (ctx) => {
    const may = withTicks(await ctx.get(Workspace, { workspace: session }), "rename");
    await may?.setName({ name }, ctx);
  }, context);
}
