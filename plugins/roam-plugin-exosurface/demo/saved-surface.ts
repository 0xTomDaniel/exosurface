// A surface as a build of this plugin left it on disk when Pi Roam stopped, and the same surface opened by the build of now: what
// demo/surface-update.ts and test/surface-update.test.ts share. Pi Roam's server store is kept as text, a row a line. Pi Roam
// opens it and carries everything over itself.
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, type PersonId, type SessionId, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { CompatibleKind } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SURFACE_TOOLS, SurfaceToolsKind } from "../contract.ts";
import { ModelsKind } from "../naming/contract.ts";
import { openKeepers } from "../test/saved-forms.ts";
import { startServer } from "../test/support.ts";
import { WHOLE } from "./backed-up.ts";
import { PRESS, TOOLS, turnsOf } from "./estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "./scripted-model.ts";

const SAVED = fileURLToPath(new URL("../test/saved/server.sql", import.meta.url));
/** The home folder in the text, on whatever machine it was taken. */
const HOME = "/home/of-the-older-build";
/** The words typed on the surface, and the press Exo has not answered. */
export const TYPED = "We leave at nine ";
export const PRESSED = "waiting press";
/** What is shown of the surface: beside the first comment one that Exo answered outside the surface, and in its thread when it was asked again. */
export const SAVED_WHOLE = { ...WHOLE, comments: [...WHOLE.comments, "seat: Is it booked?", "seat: It is booked"] };
/** What was chosen in Pi Roam's settings for all surfaces: Exo's tools that someone turned off, and the model that names a surface, its provider by name. */
export const SETTINGS = { off: ["search"], namer: { provider: "scripted", model: "scripted", thinking: "off" } };

export const storeOf = (dataDir: string) => join(dataDir, "server", "store.sqlite");
const named = (name: string) => `"${name.replaceAll('"', '""')}"`;
/** What Pi Roam notes of its own kinds, anew at each start: most of the text, and nothing anybody saved. And who is signed in: whoever opens the store signs in anew. */
const OF_ROAM = new Set(["pi.things.store:pi.things.kind-forms", "pi.things.store:pi.things.request-forms", "pi.sign-in.sign-ins:pi.sign-in.sign-ins"]);

/** The store file as SQL that makes it again: each table, its rows, its indexes. */
export function textOf(file: string): string {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const made = database.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type = 'index', name").all();
    const lines = made.flatMap(({ type, name, sql }) => {
      const table = String(name);
      const own = `${String(sql).replaceAll(/\s+/g, " ")};`;
      if (type !== "table" || OF_ROAM.has(table)) return [own];
      const columns = database.prepare("SELECT name FROM pragma_table_info(?)").all(table).map((column) => `quote(${named(String(column["name"]))})`);
      const rows = database.prepare(`SELECT ${columns.join(" || ', ' || ")} AS cells FROM ${named(table)}`).all();
      return [own, ...rows.map(({ cells }) => `INSERT INTO ${named(table)} VALUES (${String(cells)});`)];
    });
    return `${lines.join("\n")}\n`;
  } finally {
    database.close();
  }
}

/** `text` without the machine it was taken on; an error when anything of that is left. */
export function unnamed(text: string, { home, owner: { person, name } }: { readonly home: string; readonly owner: PagePerson }): string {
  // Pi Roam names its owner after the machine's user. That one made nothing here, so the name stands in their own row alone.
  const own = `VALUES ('${person}', '${name.replaceAll("'", "''")}'`;
  const clean = text.replaceAll(home, HOME).replaceAll(own, `VALUES ('${person}', 'Owner'`);
  const words = clean.toLowerCase().split(/[^\w-]+/);
  for (const [what, isLeft] of Object.entries({
    "machine's name": words.includes(hostname().toLowerCase().split(".")[0] ?? ""), "home folder": clean.includes(homedir()), "temp folder": clean.includes(tmpdir()),
  }))
    if (isLeft) throw new Error(`this ${what} is in what was saved`);
  return clean;
}

const isPress = (words: string) => PRESS.test(words);
/** Exo: the press it answers with a line, on which it says in a comment which of its tools are off, and which it gives a priority. */
const model = () =>
  scriptedModel(({ messages }) => {
    const last = messages.at(-1);
    if (last?.role !== "user" || !isPress(wordsOf(last))) return { say: "" };
    return { run: `const { revision } = await tools.${TOOLS}__read({}); const put = await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "answer", type: "text", value: { as: "plain" }, words: { "": "Exo answered the press" } }] });
const off = ${JSON.stringify(SURFACE_TOOLS)}.filter((tool) => { try { return typeof tools["${TOOLS}__" + tool] !== "function"; } catch { return true; } });
await tools.${TOOLS}__comment({ ref: "answer", text: "Off: " + off.join(", ") });
return await tools.${TOOLS}__mark({ revision: put.revision, marks: [{ ref: "answer", priority: "high" }] });` };
  });
export const modelsFile = ({ baseUrl }: ScriptedModel) =>
  JSON.stringify({ providers: { scripted: { api: "openai-completions", baseUrl, apiKey: "offline", models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }] } } });

/** Waits until Pi Roam let the session's worker go, as it does once nothing is under way or waits there. */
export async function asleep(server: TestServer, session: SessionId): Promise<void> {
  const end = Date.now() + 30_000;
  while (Object.hasOwn(await server.workers(context), session)) {
    if (Date.now() > end) throw new Error("Exo's session did not go to sleep within 30 s");
    await pause(20);
  }
}

/** The scripted model's provider, the only one, as Pi Roam lists it. */
async function providerRow(host: Awaited<ReturnType<TestServer["client"]>>) {
  const { list } = await host.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompatibleKind.name, from: "" }, context);
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the scripted model", context))).rows;
  if (!row) throw new Error("no provider for the scripted model");
  return row;
}
/** This plugin's two settings as `who` holds them. */
async function heldSettings(server: TestServer, who: PagePerson) {
  const at = async ({ name: kind }: typeof SurfaceToolsKind | typeof ModelsKind) => ({
    workspace: PI_WORKSPACE,
    thing: await server.host.root(async (ctx) => until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", within("the setting", ctx)), context),
  });
  const host = await server.client(who, context);
  return { tools: await host.get(SurfaceToolsKind.contract, await at(SurfaceToolsKind), context), models: await host.get(ModelsKind.contract, await at(ModelsKind), context) };
}
async function settingsOf(server: TestServer, who: PagePerson): Promise<typeof SETTINGS> {
  const { tools: { disabled }, models: { namer } } = await heldSettings(server, who);
  if (!disabled || !namer) throw new Error(`${who.name} may not read the settings`);
  const chosen = await until(namer, () => true, context);
  const row = await providerRow(await server.client(who, context));
  const provider = idOf(CompatibleKind, row) === chosen?.provider ? row.name : "another";
  return { off: [...(await until(disabled, () => true, context))], namer: { provider, model: chosen?.model ?? "none", thinking: chosen?.thinking ?? "none" } };
}

type Row = Readonly<Record<string, SQLOutputValue>>;
type Rows = ReadonlyMap<string, ReadonlyMap<string, Row>>;
/** Every row of this plugin's tables in a store file, by table, named as in saved/forms.json, and key. */
function rowsOf(file: string): Rows {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'exosurface.%'").all().map(({ name }) => String(name));
    return new Map(tables.map((table) => {
      const key = database.prepare("SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk").all(table).map(({ name }) => String(name));
      return [table.replaceAll("exosurface.surfaces.", "").replace(":", ": "), new Map(database.prepare(`SELECT * FROM ${named(table)}`).all().map((row) => [key.map((column) => String(row[column])).join(" "), row]))];
    }));
  } finally {
    database.close();
  }
}

/**
 * Where a step means to change what was saved, a line each: by table and column as they were, what it makes of the old value in
 * its old row; undefined for a column it drops or renames. Whatever is not here must be as it was (README.md, "Before you publish").
 */
const MEANT: Readonly<Record<string, (old: SQLOutputValue, row: Row) => SQLOutputValue | undefined>> = {};
/** What the plugin itself changes of the waiting press, as soon as it is opened: it hands it to Pi Roam. */
const SENT: ReadonlySet<string> = new Set(["waiting", "acceptedAt"]);
/** What of `before` is not in `now` as it was: a row, or the value of one of its cells. */
function lost(before: Rows, now: Rows): string[] {
  return [...before].flatMap(([table, rows]) => [...rows].flatMap(([key, row]) => {
    const is = now.get(table)?.get(key);
    if (is === undefined) return [`${table}: the row ${key}`];
    return Object.entries(row).flatMap(([column, was]) => {
      // Pi Roam's own note of the table's version that wrote the row.
      if (column === "$v" || (row["cause"] === PRESSED && SENT.has(column))) return [];
      const meant = MEANT[`${table}.${column}`];
      const wanted = meant === undefined ? was : meant(was, row);
      return is[column] === wanted ? [] : [`${table}.${column} of the row ${key}: ${JSON.stringify(wanted)} is now ${JSON.stringify(is[column])}`];
    });
  }));
}

/**
 * What a build whose switches had version 2, with `write` among them, saved otherwise than the one of the record, whose have version 1:
 * nothing else, as a `take` with that build showed. There someone turned `write` off too.
 */
const SWITCHES_2 = [
  ["1, 1, 'f4250e9ac2dc7103', NULL)", "1, 2, '894fd9e333c112fe', NULL)"],
  [`'base', 1, '{"value":["search"]}')`, `'base', 2, '{"value":["search","write"]}')`],
] as const;
/** The record's text, with its switches as `version` saved them. */
function savedText(version: 1 | 2): string {
  const text = readFileSync(SAVED, "utf8");
  return version === 1 ? text : SWITCHES_2.reduce((now, [one, two]) => {
    if (now.split(one).length !== 2) throw new Error(`the older build's store does not have once: ${one}`);
    return now.replace(one, two);
  }, text);
}

/** The store that `text` makes, in a new data folder. */
export async function laidOut(text: string) {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-older-"));
  const dataDir = join(folder, "data");
  const store = storeOf(dataDir);
  await mkdir(dirname(store), { recursive: true });
  const database = new DatabaseSync(store);
  try { database.exec(`BEGIN; ${text.replaceAll(HOME, join(folder, "home"))} COMMIT;`); } finally { database.close(); }
  return { folder, dataDir, store };
}

/** The older build's store made again in a new place, where the press waits, and the build of now started on it. Exo's model waits until `answer`. `switches`: the version its switches were saved in. */
export async function openSaved(switches: 1 | 2 = 1) {
  const { folder, dataDir, store } = await laidOut(savedText(switches));
  const before = rowsOf(store);
  const [act] = [...before].flatMap(([table, rows]) => (table === "surface-store: dispatches" ? [...rows.values()].filter(({ cause, waiting }) => cause === PRESSED && waiting === 1) : []));
  if (act === undefined) throw new Error("no press waits in the older build's store");
  const session = String(act["session"]) as SessionId;
  const ann = { kind: "person", person: String(act["person"]) as PersonId, name: String(act["name"]) } satisfies PagePerson;
  const exo = await model();
  const answer = exo.hold();
  await writeFile(join(dataDir, "models.json"), modelsFile(exo));
  let server: TestServer | undefined;
  const close = async () => {
    try { await server?.close(context); } finally {
      await exo.close();
      await rm(folder, { recursive: true, force: true });
    }
  };
  try {
    server = await startServer({ dataDir });
    const started = server;
    await openKeepers(server);
    return {
      server, session, answer, close,
      /** Who wrote on the surface, signed in again. */
      ann,
      /** What the older build saved and is not in the store as it was, once each step was taken. */
      lost: lost(before, rowsOf(store)),
      settings: () => settingsOf(started, ann),
      /** How often Exo was asked that press, once it has nothing left to do on the surface. */
      asked: async () => {
        await asleep(started, session);
        return turnsOf(exo).filter(isPress).length;
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
