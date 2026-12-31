// #710: Exo sets this Pi's models, MCP servers and the default of new surfaces by its tool `settings`, from inside a script of code
// mode in the session's real worker, on Pi Roam's offline test server. The provider, what it offers and the MCP server are made up.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../demo/estimate.ts";
import type { Answer } from "../demo/scripted-model.ts";
import { screenOf } from "./comments/screen.ts";
import { skip } from "./one-server.ts";
import { eventually } from "./rounds.ts";
import { gone, removeSession, SENDING } from "./removal.ts";
import { ownPlacesOf, storedAct, storedActs, storedRows } from "./stored.ts";
import { saidTo } from "./support/exo-tries.ts";
import { providerOf } from "./support/compaction.ts";
import { send } from "./support/naming.ts";
import { foot, twoModels } from "./support/two-models.ts";
import { personAt } from "./support.ts";

type Asked = Record<string, unknown>;
interface Told { readonly ok: boolean; readonly why?: string; readonly done?: string; readonly now?: { readonly models: string[]; readonly offered?: string[] | null; readonly start: string; readonly default: { model: string; thinking: string } | null; readonly servers: { name: string; reach: string | null }[] } }

const PROGRAM = { command: process.execPath, args: [fileURLToPath(new URL("support/mcp-server.ts", import.meta.url))] };
const ADMIN = "Nothing was changed: only somebody who may change this Pi's settings can ask for that, by a request, a comment or a press on this surface.";

// The machine's mcp.json stands in the home folder of whoever runs Pi Roam: here a folder of this file's own.
const homeBefore = process.env["HOME"];
const home = await mkdtemp(join(await realpath(tmpdir()), "exo-settings-home-"));
process.env["HOME"] = home;
assert.equal(homedir(), home);
const mcpFile = join(home, ".config/pi/mcp.json");
// Awaited here, so that the server's start, its first page and its first worker are in no test's time.
/** What somebody does while a new model is asked its question, once. */
let meanwhile: (() => Promise<void>) | undefined;
const roam = await twoModels({ aside: async ({ model = "" }) => {
  const does = meanwhile;
  meanwhile = undefined;
  await does?.();
  return model === "dead" ? { refuse: "Gone.", status: 404 } : model === "busy" ? { refuse: "Busy.", status: 503 } : { say: "ok" };
} });
roam.model.offered = ["start", "other", "third", "fourth", "dead", "busy"];
after(async () => {
  try { await roam.close(); } finally {
    if (homeBefore === undefined) delete process.env["HOME"]; else process.env["HOME"] = homeBefore;
    await rm(home, { recursive: true, force: true });
  }
});
const first = await roam.surfaceOn("start");
if (skip === false) await (await screenOf(roam.server, roam.tom, first.session)).close();
await runs(first.session, "return 1;");

const settings = (asked: Asked) => `await tools.${TOOLS}__settings(${JSON.stringify(asked)})`;
/** Has `who` ask Exo on `session`, whose script runs `code`; gives what that returns. */
async function runs<T>(session: SessionId, code: string, { who = roam.tom, kind = "request", on = "start" }: { readonly who?: PagePerson; readonly kind?: Parameters<typeof send>[3]; readonly on?: string } = {}): Promise<T> {
  const id = randomUUID().slice(0, 8);
  (roam.answers[on] ??= []).push({ run: `let told; try { told = await (async () => { ${code} })(); } catch (error) { told = error.message; } return "TOLD ${id} " + JSON.stringify(told);` });
  await send(roam.server, who, session, kind, "Do it.");
  return JSON.parse(await saidTo(roam.model, new RegExp(`TOLD ${id} (.*)$`, "m"))) as T;
}
const sets = (session: SessionId, asked: Asked, how?: Parameters<typeof runs>[2]) => runs<Told>(session, `return ${settings(asked)};`, how);
const modelsFile = () => join(roam.server.dataDir, "models.json");
const listed = async () => (JSON.parse(await readFile(modelsFile(), "utf8")) as { providers: { scripted: { apiKey: string; baseUrl: string; models: { id: string }[] } } }).providers.scripted;
const ids = async () => (await listed()).models.map(({ id }) => id);

void it("a model the provider offers is added once it answered, used by a subagent in the same turn, said on the surface, and still there after a restart", async () => {
  const surface = await roam.surfaceOn("start");
  const { apiKey, baseUrl } = await listed();
  const looked = await sets(surface.session, { do: "look" });
  assert.deepEqual([looked.now?.models, looked.now?.offered, looked.now?.start], [["other", "start"], ["busy", "dead", "fourth", "third"], "start"]);
  roam.answers["third"] = [{ say: "Hello from third." }];
  const [told, helped] = await runs<[Told, unknown]>(surface.session, `
    const told = ${settings({ do: "add_model", model: "third" })};
    const rows = await tools.pi__providers__model_provider__models({ query: "third" });
    const helped = await tools.pi__subagents__tools__spawn({ name: "helper", task: "Say hello.", model: { provider: rows[0].provider, model: "third", thinking: "off" }, once: true, wait: true });
    return [told, helped];`);
  assert.deepEqual([told.ok, told.now?.models], [true, ["other", "start", "third"]]);
  assert.match(JSON.stringify(helped), /Hello from third/);
  assert.deepEqual(await surface.set(), [["modelAdded", "third", ""]]);
  const now = await listed();
  assert.deepEqual([now.apiKey, now.baseUrl, now.models.map(({ id }) => id)], [apiKey, baseUrl, ["other", "start", "third"]]);
  await roam.restart();
  assert.deepEqual((await sets(surface.session, { do: "look" })).now?.models, ["other", "start", "third"]);
  assert.deepEqual(await surface.set(), [["modelAdded", "third", ""]]);
  assert.deepEqual((await sets(surface.session, { do: "remove_model", model: "third" })).now?.models, ["other", "start"]);
});

void it("what Exo set stands at the foot of the page, the newest three, a server with its address or program, until it is hidden", { skip }, async (t) => {
  const { session } = await roam.surfaceOn("start");
  const page = await screenOf(roam.server, roam.tom, session, { width: 390, height: 844, phone: true });
  t.after(() => page.close());
  // Longer than the screen is wide, and nothing to break it at.
  const url = `https://example.com/${"longpath".repeat(12)}`;
  await runs(session, `${[
    { do: "add_mcp", name: "notes", url }, { do: "add_model", model: "fourth" }, { do: "undo" }, { do: "add_model", model: "third" }, { do: "remove_model", model: "third" },
  ].map(settings).join("; ")}; return 1;`);
  const [hide, undo] = ["Hide this", "Tell Exo to undo it."];
  const server = `Exo added the MCP server notes (${url}), for every surface of this Pi. ${undo}`;
  const [added, removed] = [`Exo added the model third, for every surface of this Pi. ${undo}`, `Exo removed the model third, for every surface of this Pi. ${undo}`];
  // The server's is the oldest of the four; what was taken back can't be once more, and does not say so.
  await foot(page, server, hide, added, hide, removed, hide);
  const right = await page.browser.evaluate<number>('Math.max(...[...document.querySelectorAll(".foot .answered button")].map((one) => one.getBoundingClientRect().right))');
  assert.ok(right <= 390, `a button ends at ${String(right)}, off the screen`);
  await page.click(hide);
  await foot(page, "Exo removed the model fourth, for every surface of this Pi.", hide, added, hide, removed, hide);
  await sets(session, { do: "remove_mcp", name: "notes" });
});

void it("a model that is not offered or does not answer is not added; the start model and the default stay", async () => {
  const { session, set } = await roam.surfaceOn("start");
  const was = await readFile(modelsFile(), "utf8");
  const whys = await runs<Told[]>(session, `return [${[
    { do: "add_model", model: "nowhere" }, { do: "add_model", model: "dead" }, { do: "add_model", model: "busy" }, { do: "remove_model", model: "start" }, { do: "remove_model", model: "nowhere" }, { do: "undo" },
  ].map(settings).join(", ")}];`);
  assert.deepEqual(whys.map(({ why }) => why), [
    "the provider does not offer nowhere. \"look\" shows what it offers.", "dead was asked one question and did not answer.", "busy was asked one question and did not answer.",
    "start is the start model. It always stays, so that there is one to go on with.", "no such model is there to remove.", "there is no change left that was made from this surface.",
  ].map((why) => `Nothing was changed: ${why}`));
  assert.equal(await readFile(modelsFile(), "utf8"), was);
  assert.deepEqual(await set(), []);
});

void it("the default of new surfaces and Exo's own model are set; undo takes the changes back one by one, unless someone changed them since", async () => {
  const { session, set, asked } = await roam.surfaceOn("start");
  const told = await runs<Told[]>(session, `return [${[
    { do: "add_model", model: "fourth" }, { do: "set_default", model: "fourth", thinking: "off" }, { do: "remove_model", model: "fourth" }, { do: "undo" }, { do: "undo" }, { do: "undo" },
  ].map(settings).join(", ")}];`);
  assert.deepEqual(told.map(({ ok }) => ok), [true, true, false, true, true, false], JSON.stringify(told));
  assert.equal(told[1]?.now?.default?.model, "fourth");
  assert.match(told[2]?.why ?? "", /default of new surfaces/);
  // Nobody had set a default here.
  assert.deepEqual([told[4]?.now?.default, told[4]?.now?.models], [null, ["other", "start"]]);
  assert.deepEqual(await set(), [["default", "", ""], ["modelRemoved", "fourth", ""]]);

  await sets(session, { do: "remove_model", model: "other" });
  await roam.offers("other", "start");
  // Pi Roam is told to read the file: that it reads one saved by hand by itself is not shown here, and it may not (#808).
  const { config } = (await roam.server.host.registry(ServerRuntime, context)).value;
  await roam.server.host.root((ctx) => config.check(ctx), context);
  assert.equal((await sets(session, { do: "undo" })).why, "Nothing was changed: other was changed by someone since, so it stays as it is.");

  const configured = await runs<{ readonly model?: { readonly model: string } }>(session, `const rows = await tools.pi__providers__model_provider__models({ query: "other" });
    return await tools.pi__sessions__session__configure({ model: { provider: rows[0].provider, model: "other", thinking: "off" } });`);
  assert.equal(configured.model?.model, "other", JSON.stringify(configured));
  const { length } = asked();
  await runs(session, "return 1;", { on: "other" });
  assert.equal(asked()[length], "other");
});

void it("an MCP server is added, used and removed; one that a person set up, and one with a key, are not Exo's", async () => {
  const { session, set } = await roam.surfaceOn("start");
  await mkdir(join(home, ".config/pi"), { recursive: true });
  const theirs = { command: "/bin/theirs", env: { THEIR_KEY: "made up" } };
  await writeFile(mcpFile, JSON.stringify({ mcpServers: { theirs } }));
  const added = await sets(session, { do: "add_mcp", name: "sums", ...PROGRAM });
  assert.ok(added.ok, JSON.stringify(added));
  assert.deepEqual(added.now?.servers, [{ name: "theirs", reach: null }, { name: "sums", reach: [PROGRAM.command, ...PROGRAM.args].join(" ") }]);
  // The program is started beside Exo's turns: its tool is there from the first request after it answered.
  let sum: unknown = "";
  for (let n = 0; n < 40 && !JSON.stringify(sum).includes("sum 5"); n += 1) sum = await runs(session, "return await tools.mcp__sums__add({ a: 2, b: 3 });");
  assert.match(JSON.stringify(sum), /sum 5/);
  assert.deepEqual((await set()).map(([what, name]) => [what, name]), [["serverAdded", "sums"]]);
  const refused = await runs<Told[]>(session, `return [${[
    { do: "add_mcp", name: "a", url: "https://ann:pw@example.com/mcp" }, { do: "add_mcp", name: "a", url: "https://example.com/mcp?api_key=1" }, { do: "add_mcp", name: "a", command: "/bin/x", args: ["--api-key", "1"] },
    { do: "add_mcp", name: "a", command: "npx" }, { do: "add_mcp", name: "sums", url: "https://example.com/mcp" }, { do: "remove_mcp", name: "theirs" },
  ].map(settings).join(", ")}];`);
  assert.deepEqual(refused.map(({ ok }) => ok), refused.map(() => false));
  assert.deepEqual((await sets(session, { do: "remove_mcp", name: "sums" })).now?.servers.map(({ name }) => name), ["theirs"]);
  assert.deepEqual((await sets(session, { do: "undo" })).now?.servers.map(({ name }) => name), ["theirs", "sums"]);
  assert.deepEqual(JSON.parse(await readFile(mcpFile, "utf8")), { mcpServers: { theirs, sums: PROGRAM } });
  await sets(session, { do: "remove_mcp", name: "sums" });
});

void it("only an act of an Admin of the Pi lets Exo change a setting: not a guest's, nor a finished change alone; anyone who may write there may have it look", async () => {
  const { session } = await roam.surfaceOn("start");
  const guest = await personAt(roam.server, "Gus");
  const by = { kind: "person", person: roam.tom.person } as const;
  await (await thingsStore(roam.server.host, context)).setRole({ workspace: session, party: { kind: "person", person: guest.person }, role: "editor", source: by, by }, context);
  const was = await readFile(modelsFile(), "utf8");
  assert.equal((await sets(session, { do: "add_model", model: "third" }, { who: guest })).why, ADMIN);
  assert.equal((await sets(session, { do: "look" }, { who: guest })).ok, true);
  assert.equal((await sets(session, { do: "add_model", model: "third" }, { kind: "look" })).why, ADMIN);
  assert.equal(await readFile(modelsFile(), "utf8"), was);
  for (const kind of ["comment", "press"] as const) assert.equal((await sets(session, { do: "set_default", thinking: "off" }, { kind })).ok, true);
});

void it("a turn that answers an Admin and a guest at once changes nothing, nor does one that a helper's report begins", async () => {
  const { session } = await roam.surfaceOn("start");
  const guest = await personAt(roam.server, "Gil");
  const by = { kind: "person", person: roam.tom.person } as const;
  await (await thingsStore(roam.server.host, context)).setRole({ workspace: session, party: { kind: "person", person: guest.person }, role: "editor", source: by, by }, context);
  const [first, code] = [Promise.withResolvers<Answer>(), `return "BOTH " + JSON.stringify(${settings({ do: "set_default", thinking: "off" })});`];
  (roam.answers["start"] ??= []).push(first.promise, { run: code });
  const from = roam.model.requests.length;
  await send(roam.server, roam.tom, session, "request", "Do it.");
  await eventually("Exo at work", () => roam.model.requests.length > from);
  // Both wait behind that turn: Pi Roam gives Exo what waits as one turn.
  await send(roam.server, roam.tom, session, "request", "Then this.");
  await send(roam.server, guest, session, "request", "And this.");
  const { dataDir } = roam.server;
  await eventually("both to wait", () => storedActs(dataDir, session).filter(({ cause }) => typeof storedAct(dataDir, session, cause)?.["acceptedAt"] === "number").length === 3);
  first.resolve({ say: "" });
  assert.equal((JSON.parse(await saidTo(roam.model, /BOTH (.*)$/m)) as Told).why, ADMIN);

  roam.answers["other"] = [{ say: "Hello from the helper." }];
  roam.answers["start"] = [{ run: `const rows = await tools.pi__providers__model_provider__models({ query: "other" });
    return await tools.pi__subagents__tools__spawn({ name: "helper", task: "Say hello.", model: { provider: rows[0].provider, model: "other", thinking: "off" } });` }, { say: "" }, { run: code.replace("BOTH", "HELPED") }];
  await send(roam.server, roam.tom, session, "request", "Have a helper say hello.");
  assert.equal((JSON.parse(await saidTo(roam.model, /HELPED (.*)$/m)) as Told).why, ADMIN);
});

void it("a removed model whose entry has headers of its own can't be taken back, and nothing says what they were", async () => {
  const { session, set, held } = await roam.surfaceOn("start");
  const good = await readFile(modelsFile(), "utf8");
  try {
    await writeFile(modelsFile(), good.replace('"id":"other"', '"id":"other","headers":{"x-made-up":"made-up-secret"}'));
    const removed = await sets(session, { do: "remove_model", model: "other" });
    assert.match(removed.done ?? "", /cannot be undone/);
    const [line] = await until((await held()).lines, (lines) => lines.length > 0, context);
    assert.deepEqual([await set(), line?.do === "set" && line.canUndo], [[["modelRemoved", "other", ""]], false]);
    const undone = await sets(session, { do: "undo" });
    assert.match(undone.why ?? "", /cannot be taken back/);
    assert.ok(!JSON.stringify([removed, line, undone]).includes("made-up-secret"));
  } finally {
    await writeFile(modelsFile(), good);
  }
});

void it("a file that somebody saves meanwhile, or that is read-only or broken, stays as it is; a changed one keeps who may read it", async () => {
  const { session } = await roam.surfaceOn("start");
  const good = await readFile(modelsFile(), "utf8");
  try {
    // While the new model is asked its question.
    const byHand = `${good}\n`;
    meanwhile = () => writeFile(modelsFile(), byHand);
    assert.match((await sets(session, { do: "add_model", model: "third" })).why ?? "", /somebody else saved this Pi's models\.json at the same moment/);
    assert.equal(await readFile(modelsFile(), "utf8"), byHand);
    await chmod(modelsFile(), 0o400);
    assert.match((await sets(session, { do: "add_model", model: "third" })).why ?? "", /models\.json is read-only/);
    await chmod(modelsFile(), 0o640);
    assert.equal((await sets(session, { do: "add_model", model: "third" })).ok, true);
    assert.equal((await stat(modelsFile())).mode & 0o777, 0o640);
    assert.equal((await sets(session, { do: "remove_model", model: "third" })).ok, true);
    await mkdir(join(home, ".config/pi"), { recursive: true });
    await writeFile(mcpFile, "{ broken");
    assert.match((await sets(session, { do: "add_mcp", name: "sums", ...PROGRAM })).why ?? "", /mcp\.json is broken/);
    assert.equal(await readFile(mcpFile, "utf8"), "{ broken");
  } finally {
    meanwhile = undefined;
    await rm(mcpFile, { force: true });
    await chmod(modelsFile(), 0o600);
    await writeFile(modelsFile(), good);
  }
});

void it("what a person removes while Exo is about to remove it is theirs: no line, and nothing to take back", async () => {
  const { session, set } = await roam.surfaceOn("start");
  const good = await readFile(modelsFile(), "utf8");
  const without = good.replace(/\{"id":"other"[^}]*\},/, "");
  assert.notEqual(without, good);
  try {
    // Exo lets a file rest that was just saved: that is when they save it once more.
    await utimes(modelsFile(), new Date(), new Date(Date.now() + 60_000));
    const removing = sets(session, { do: "remove_model", model: "other" });
    await eventually("Exo about to remove it", () => [...storedRows(roam.server.dataDir, session).keys()].some((key) => key.startsWith("lines set")));
    await writeFile(modelsFile(), without);
    assert.match((await removing).why ?? "", /somebody else saved this Pi's models\.json at the same moment/);
    assert.deepEqual(await set(), []);
    assert.match((await sets(session, { do: "undo" })).why ?? "", /no change left/);
    assert.equal(await readFile(modelsFile(), "utf8"), without);
  } finally {
    await writeFile(modelsFile(), good);
    await providerOf(roam.server, "other");
  }
});

void it("a file that has comments is left as it is, and one that Pi Roam does not take is put back at once", async () => {
  const { session } = await roam.surfaceOn("start");
  const good = await readFile(modelsFile(), "utf8");
  try {
    const commented = `// by hand\n${good}`;
    await writeFile(modelsFile(), commented);
    assert.match((await sets(session, { do: "add_model", model: "third" })).why ?? "", /broken or has comments/);
    assert.equal(await readFile(modelsFile(), "utf8"), commented);
    // A field that Pi Roam does not know: it goes on with the last good file, and takes none that has it.
    const refused = good.replace("{", '{"unknown":1,');
    await writeFile(modelsFile(), refused);
    assert.match((await sets(session, { do: "add_model", model: "third" })).why ?? "", /did not take the changed models\.json, so what was there before is back/);
    assert.equal(await readFile(modelsFile(), "utf8"), refused);
  } finally {
    await writeFile(modelsFile(), good);
  }
});

void it("two surfaces that add at the same moment both have their model, and a third that asks meanwhile is answered on its own", async () => {
  const [one, two, third] = await Promise.all([roam.surfaceOn("start"), roam.surfaceOn("other"), roam.surfaceOn("start")]);
  const adds = [sets(one.session, { do: "add_model", model: "third" }), sets(two.session, { do: "add_model", model: "fourth" }, { on: "other" })];
  for (let n = 0; n < 5; n += 1) assert.equal(await runs(third.session, "return 1;"), 1);
  assert.deepEqual((await Promise.all(adds)).map(({ ok }) => ok), [true, true]);
  assert.deepEqual((await ids()).sort(), ["fourth", "other", "start", "third"]);
  assert.deepEqual(await third.told(), []);
});

void it("Pi Roam's own calls for these settings name the tool to use", async () => {
  const { session } = await roam.surfaceOn("start");
  const told = await runs<string>(session, `return await tools.pi__mcp__server__make({ name: "a", transport: { kind: "http", url: "https://example.com/mcp" } });`);
  assert.match(told, new RegExp(`you may do it: call ${TOOLS}__settings`));
});

void it("a surface that is deleted while Exo asks a new model its question: the model is not added, and nothing of the surface is left", async () => {
  const { session } = await roam.surfaceOn("start");
  const before = await ids();
  roam.model.offered = [...roam.model.offered, "fifth"];
  const deleted = new Promise<void>((done, failed) => {
    meanwhile = () => removeSession(roam.server, session).then(() => gone(roam.server, session, SENDING)).then(done, failed);
  });
  (roam.answers["start"] ??= []).push({ run: `${settings({ do: "add_model", model: "fifth" })};` });
  await send(roam.server, roam.tom, session, "request", "Do it.");
  await deleted;
  // One change at a time: once this one is made, that one is over.
  assert.equal((await sets((await roam.surfaceOn("start")).session, { do: "set_default", thinking: "low" })).ok, true);
  assert.deepEqual([ownPlacesOf(roam.server.dataDir, session).filter((name) => name !== SENDING), await ids()], [[], before]);
});
