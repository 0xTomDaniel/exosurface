// #710: a server killed hard between Exo's change of models.json and the end of that change, then started again on its data: whether
// the surface has a line of it, and Exo can take it back, goes by what stands in the file now.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
import { gone, removeSession, SENDING } from "./removal.ts";
import { storedRows } from "./stored.ts";
import { twoModels } from "./support/two-models.ts";

const CHILD = fileURLToPath(new URL("./settings-child.ts", import.meta.url));
// The machine's mcp.json, which Exo is told of, stands in the home folder: here one of this file's own.
const homeBefore = process.env["HOME"];
const folder = await mkdtemp(join(await realpath(tmpdir()), "exo-settings-left-"));
process.env["HOME"] = folder;
after(async () => {
  if (homeBefore === undefined) delete process.env["HOME"]; else process.env["HOME"] = homeBefore;
  await rm(folder, { recursive: true, force: true });
});
/** The data of a server killed once models.json had what Exo was asked for, with the models it has then. */
interface Killed { readonly dataDir: string; readonly session: SessionId; readonly models: readonly string[] }
async function killedAfter(name: string, asked: object, models: readonly string[]): Promise<Killed> {
  const [dataDir, TMPDIR] = [join(folder, name), join(folder, `${name}-tmp`)];
  await Promise.all([mkdir(dataDir), mkdir(TMPDIR)]);
  const session = await new Promise<SessionId>((done, failed) => {
    const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register", CHILD, dataDir, JSON.stringify(asked)], {
      cwd: fileURLToPath(new URL("../", import.meta.url)), env: { ...process.env, TMPDIR, NODE_TEST_CONTEXT: "" }, stdio: ["pipe", "ignore", "pipe"],
    });
    let told = "";
    const late = setTimeout(() => { child.kill("SIGKILL"); }, 60_000);
    child.stderr.on("data", (chunk: Buffer) => { told += chunk.toString(); });
    child.once("close", (_code, signal) => {
      clearTimeout(late);
      const surface = /SURFACE (\S+)/.exec(told)?.[1];
      if (signal === "SIGKILL" && surface !== undefined) done(surface as SessionId); else failed(new Error(`the server ended by itself: ${told.slice(-2_000)}`));
    });
  });
  return { dataDir, session, models };
}
/** Awaited here, so that the start of the servers that are killed is in no test's time. */
const [added, removed] = await Promise.all([
  killedAfter("added", { do: "add_model", model: "third" }, ["other", "start", "third"]), killedAfter("removed", { do: "remove_model", model: "other" }, ["start"]),
]);

interface Entry { readonly id: string; readonly contextWindow?: number }
/** Starts a server on a copy of what the killed one left, its models as `edited` by hand meanwhile, and has Exo undo there. */
async function startedOn(killed: Killed, name: string, edited: (models: readonly Entry[]) => readonly Entry[]) {
  const dataDir = join(folder, name);
  await cp(killed.dataDir, dataDir, { recursive: true, filter: (path) => !path.endsWith(".sock") });
  const file = join(dataDir, "models.json");
  const models = async () => (JSON.parse(await readFile(file, "utf8")) as { providers: { scripted: { models: Entry[] } } }).providers.scripted.models;
  const left = JSON.parse(await readFile(file, "utf8")) as { providers: { scripted: { models: readonly Entry[] } } };
  assert.deepEqual(left.providers.scripted.models.map(({ id }) => id), killed.models, "the killed server had changed the file");
  left.providers.scripted.models = edited(left.providers.scripted.models);
  await writeFile(file, JSON.stringify(left));
  const roam = await twoModels({ dataDir });
  try {
    const surface = roam.surfaceAt(killed.session);
    // The turn that was killed is taken up again, and ends first.
    await surface.ends("a");
    // Exo's own look comes after what was left, which is settled before anything else is changed.
    roam.answers["start"] = [{ run: `return await tools.${TOOLS}__settings({ do: "set_default", thinking: "off" });` }, { say: "" }];
    await surface.ask("b");
    await surface.ends("b");
    const set = await surface.set();
    roam.answers["start"] = [{ run: `return await tools.${TOOLS}__settings({ do: "undo" });` }, { run: `return await tools.${TOOLS}__settings({ do: "undo" });` }];
    await surface.ask("c");
    await surface.ends("c");
    return { set: set.map(([what, of]) => `${String(what)} ${String(of)}`), models: await models() };
  } finally {
    await roam.close();
  }
}
const ids = (models: readonly Entry[]) => models.map(({ id }) => id);

void it("a change that stands in the file as Exo wrote it has its line after the start, and is taken back when asked", async () => {
  const { set, models } = await startedOn(added, "stands", (all) => all);
  assert.deepEqual([set, ids(models)], [["modelAdded third", "default start"], ["other", "start"]]);
});

void it("a change that is not in the file has no line and nothing to take back", async () => {
  const { set, models } = await startedOn(added, "gone", (all) => all.filter(({ id }) => id !== "third"));
  assert.deepEqual([set, ids(models)], [["default start"], ["other", "start"]]);
});

void it("what somebody changed by hand meanwhile is theirs: no line says it is Exo's, and Exo's undo leaves it", async () => {
  const { set, models } = await startedOn(added, "theirs", (all) => all.map((one) => (one.id === "third" ? { ...one, contextWindow: 100_000 } : one)));
  assert.deepEqual([set, ids(models), models.at(-1)?.contextWindow], [["default start"], ["other", "start", "third"], 100_000]);
});

void it("a removal that nobody can tell from a person's own has its line, and Exo does not take it back", async () => {
  const { set, models } = await startedOn(removed, "either", (all) => all);
  assert.deepEqual([set, ids(models)], [["modelRemoved other", "default start"], ["start"]]);
});

void it("a change left half way on a surface that is deleted before anyone could look at it is gone with it, and the next start says nothing of it", async () => {
  const dataDir = join(folder, "deleted");
  await cp(added.dataDir, dataDir, { recursive: true, filter: (path) => !path.endsWith(".sock") });
  const file = join(dataDir, "models.json");
  // Pi Roam reads a file with a comment, Exo leaves it alone: so what was left is not settled.
  await writeFile(file, `// by hand\n${await readFile(file, "utf8")}`);
  const roam = await twoModels({ dataDir });
  try {
    await roam.surfaceAt(added.session).ends("a");
    const lines = () => [...storedRows(dataDir, added.session).keys()].filter((key) => key.startsWith("lines "));
    assert.equal(lines().length, 1, "it is still open");
    await removeSession(roam.server, added.session);
    await gone(roam.server, added.session, SENDING);
    await writeFile(file, (await readFile(file, "utf8")).replace("// by hand\n", ""));
    await roam.restart();
    const other = await roam.surfaceOn("start");
    roam.answers["start"] = [{ run: `return await tools.${TOOLS}__settings({ do: "set_default", thinking: "off" });` }];
    await other.ask("b");
    await other.ends("b");
    await gone(roam.server, added.session);
    assert.deepEqual([(await other.set()).map(([what]) => what), roam.server.errors], [["default"], []]);
  } finally {
    await roam.close();
  }
});
