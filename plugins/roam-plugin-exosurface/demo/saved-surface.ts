// A surface as a build of this plugin left it on disk when Pi Roam stopped, and the same surface opened by the build of now: what
// demo/surface-update.ts and test/surface-update.test.ts share. Pi Roam's whole data folder is kept as text, a row a line: its
// server's store and the store of Exo's session. Pi Roam opens and carries over everything itself.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, type PersonId, type SessionId, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { owner, type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { MyHome } from "../home/contract.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { storedAct } from "../test/stored.ts";
import { clientOf, personAt, startServer } from "../test/support.ts";
import { drawn, REMOVED, SHORTER } from "./backed-up.ts";
import { PRESS, TOOLS, turnsOf } from "./estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "./scripted-model.ts";

const SAVED = fileURLToPath(new URL("../test/saved/", import.meta.url));
/** The home folder in the text, on whatever machine it was taken. */
const HOME = "/home/of-the-older-build";
/** The words typed on the surface, and the press Exo has not answered. */
export const TYPED = "We leave at nine ";
export const PRESSED = "waiting press";

const storeOf = (dataDir: string) => join(dataDir, "server", "store.sqlite");
const workerOf = (dataDir: string, session: string) => join(dataDir, "workers", session, "store.sqlite");
const named = (name: string) => `"${name.replaceAll('"', '""')}"`;
/** What Pi Roam notes of its own kinds, anew at each start: most of the text, and nothing anybody saved. */
const OF_ROAM = new Set(["pi.things.store:pi.things.kind-forms", "pi.things.store:pi.things.request-forms"]);

/** The store file as SQL that makes it again: each table, its rows, its indexes. */
function textOf(file: string): string {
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
function unnamed(text: string, { home, owner: { person, name } }: { readonly home: string; readonly owner: PagePerson }): string {
  // Pi Roam names its owner after the machine's user. That one made nothing here, so the name stands in their own row alone.
  const own = `VALUES ('${person}', '${name.replaceAll("'", "''")}'`;
  const clean = text.replaceAll(home, HOME).replaceAll(own, `VALUES ('${person}', 'Owner'`);
  const words = clean.toLowerCase().split(/[^\w-]+/);
  for (const [what, isLeft] of Object.entries({
    "machine's name": words.includes(hostname().toLowerCase()), "home folder": clean.includes(homedir()), "temp folder": clean.includes(tmpdir()),
  }))
    if (isLeft) throw new Error(`this ${what} is in what was saved`);
  return clean;
}

const isPress = (words: string) => PRESS.test(words);
/** Exo: its first turn shortens a line, removes one and answers the comment; a press it answers with a line. */
const model = () => scriptedModel(({ messages }) => {
  const last = messages.at(-1);
  if (last?.role !== "user") return { say: "" };
  if (isPress(wordsOf(last)))
    return { run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "answer", type: "text", value: { as: "plain" }, words: { "": "Exo answered the press" } }] });` };
  return { run: `const { revision } = await tools.${TOOLS}__read({}); const next = await tools.${TOOLS}__change({ revision, edits: [${JSON.stringify(SHORTER)}] }); return await tools.${TOOLS}__remove({ revision: next.revision, refs: [${JSON.stringify(REMOVED)}] });` };
});
const modelsFile = ({ baseUrl }: ScriptedModel) =>
  JSON.stringify({ providers: { scripted: { api: "openai-completions", baseUrl, apiKey: "offline", models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }] } } });

/** Waits until Pi Roam let the session's worker go, as it does once nothing is under way or waits there. */
async function asleep(server: TestServer, session: SessionId): Promise<void> {
  const end = Date.now() + 30_000;
  while (Object.hasOwn(await server.workers(context), session)) {
    if (Date.now() > end) throw new Error("Exo's session did not go to sleep within 30 s");
    await pause(20);
  }
}

/** Writes a surface with the build of now, as a person and Exo do, stops Pi Roam while a press waits, and keeps what is on disk as text. */
export async function takeSurface(): Promise<void> {
  const exo = await model();
  const server = await startServer();
  try {
    await writeFile(join(server.dataDir, "models.json"), modelsFile(exo));
    const machine = { home: server.home, owner: await owner(server, context) };
    const ann = await personAt(server, "Ann");
    const host = await server.client(ann, context);
    const { list } = await host.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompatibleKind.name, from: "" }, context);
    const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the scripted model", context))).rows;
    const provider = row && idOf(CompatibleKind, row);
    if (!provider) throw new Error("no provider for the scripted model");
    const { session } = await (await host.get(MyHome, {}, context)).newSurface({ act: "new", model: { provider, model: "scripted" as ModelId, thinking: "off" } }, context);
    if (session === null) throw new Error("no surface was made");
    const page = await clientOf(server, ann, session);
    await drawn(page);
    const typist = await (await page.text("diary")).typist();
    for (const word of TYPED.split(/(?<= )/)) await typist.type(word);
    const finished = await page.finish("a finished change");
    if (!finished.ok) throw new Error(finished.say);
    const acts = await host.get(SurfaceActs, { session }, context);
    const report = await host.get(SurfaceReport, { session }, context);
    const threads = await host.get(SurfaceThreads, { session }, context);
    await acts.comment({ cause: "comment", page: "a page", message: "m1", text: "Is it far?", on: { block: "bags", thread: "t1" } }, context);
    await until(report.exo, ({ causes }) => causes.some(({ cause, state }) => cause === "comment" && state === "done"), within("Exo to answer the comment", context));
    await threads.read({ thread: "t1", message: "m1" }, context);
    // For everybody on the surface, and off again: its row stays.
    for (const paused of [true, false]) await acts.pause({ page: "a page", paused }, context);
    // Exo's session sleeps, so the press waits in the plugin's own rows while Pi Roam wakes it; the stop comes first.
    await asleep(server, session);
    const pressed = await acts.press({ cause: PRESSED, ref: "go", page: "a page" }, context);
    if (!pressed.ok) throw new Error(pressed.say);
    await server.stop(context);
    if (storedAct(server.dataDir, session, PRESSED)?.["waiting"] !== 1 || exo.requests.some(({ messages }) => messages.some((one) => isPress(wordsOf(one)))))
      throw new Error("Pi Roam had the press before it stopped: take it again");
    const build = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: SAVED, encoding: "utf8" }).trim();
    for (const [name, file] of [["server.sql", storeOf(server.dataDir)], ["session.sql", workerOf(server.dataDir, session)]] as const)
      writeFileSync(join(SAVED, name), `-- Taken by demo/surface-update take, from the build ${build}.\n${unnamed(textOf(file), machine)}`);
  } finally {
    try { await server.close(context); } finally { await exo.close(); }
  }
}

type Rows = ReadonlyMap<string, ReadonlyMap<string, Readonly<Record<string, SQLOutputValue>>>>;
/** Every row of this plugin's tables in a store file, by table and key. */
function rowsOf(file: string): Rows {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'exosurface.%'").all().map(({ name }) => String(name));
    return new Map(tables.map((table) => {
      const key = database.prepare("SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk").all(table).map(({ name }) => String(name));
      return [table, new Map(database.prepare(`SELECT * FROM ${named(table)}`).all().map((row) => [key.map((column) => String(row[column])).join(" "), row]))];
    }));
  } finally {
    database.close();
  }
}
/** What `before` had and `now` has not, by its table: a row, or the words in one of its cells. */
function lost(before: Rows, now: Rows): string[] {
  return [...before].flatMap(([table, rows]) => [...rows].flatMap(([key, row]) => {
    const is = now.get(table)?.get(key);
    if (is === undefined) return [`${table}: the row ${key}`];
    return Object.entries(row).flatMap(([column, cell]) => (typeof cell === "string" && cell !== "" && (is[column] ?? "") === "" ? [`${table}: ${column} of the row ${key}`] : []));
  }));
}

/** The older build's data folder made again in a new place, and the build of now started on it. Exo's model waits until `answer`. */
export async function openSaved() {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-older-"));
  const dataDir = join(folder, "data");
  const again = async (name: string, file: string) => {
    await mkdir(dirname(file), { recursive: true });
    const database = new DatabaseSync(file);
    try { database.exec(`BEGIN; ${readFileSync(join(SAVED, name), "utf8").replaceAll(HOME, join(folder, "home"))} COMMIT;`); } finally { database.close(); }
  };
  await again("server.sql", storeOf(dataDir));
  const before = rowsOf(storeOf(dataDir));
  const [act] = [...before].flatMap(([table, rows]) => (table.endsWith(".dispatches") ? [...rows.values()].filter(({ cause }) => cause === PRESSED) : []));
  if (act === undefined) throw new Error("no press waits in the older build's store");
  const session = String(act["session"]) as SessionId;
  await again("session.sql", workerOf(dataDir, session));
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
    return {
      server, session, answer, close,
      /** Who wrote on the surface, signed in again. */
      ann: { kind: "person", person: String(act["person"]) as PersonId, name: String(act["name"]) } satisfies PagePerson,
      /** The press as the older build saved it: 1 while it waited. */
      waited: act["waiting"],
      lost: () => lost(before, rowsOf(storeOf(started.dataDir))),
      /** How often Exo was asked that press. */
      asked: () => turnsOf(exo).filter(isPress).length,
      /** Waits until Exo has nothing left to do on it. */
      rested: () => asleep(started, session),
    };
  } catch (error) {
    await close();
    throw error;
  }
}
