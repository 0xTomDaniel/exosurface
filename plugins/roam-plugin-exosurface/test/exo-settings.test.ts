// #710: Exo sets this Pi's models, MCP servers and the default of new surfaces by its tool `settings`, from inside a script of code
// mode in the session's real worker, on Pi Roam's offline test server. The provider, what it offers and the MCP server are made up.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { type PagePerson, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../demo/estimate.ts";
import { screenOf } from "./comments/screen.ts";
import { skip } from "./one-server.ts";
import { saidTo } from "./support/exo-tries.ts";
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
const roam = await twoModels(undefined, ({ model = "" }) => (model === "dead" ? { refuse: "Gone.", status: 404 } : model === "busy" ? { refuse: "Busy.", status: 503 } : { say: "ok" }));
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
  await runs(session, `${settings({ do: "add_model", model: "fourth" })}; ${settings({ do: "add_mcp", name: "notes", url })}; ${settings({ do: "undo" })}; ${settings({ do: "undo" })}; return 1;`);
  const hide = "Hide this";
  const [server, model] = [`Exo removed the MCP server notes (${url}), for every surface of this Pi.`, "Exo removed the model fourth, for every surface of this Pi."];
  await foot(page, server, hide, model, hide);
  const right = await page.browser.evaluate<number>('Math.max(...[...document.querySelectorAll(".foot .answered button")].map((one) => one.getBoundingClientRect().right))');
  assert.ok(right <= 390, `a button ends at ${String(right)}, off the screen`);
  await page.click(hide);
  await foot(page, model, hide);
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
  assert.equal((await sets(session, { do: "undo" })).why, "Nothing was changed: other was changed by someone since, so it stays as it is.");

  await runs(session, `const rows = await tools.pi__providers__model_provider__models({ query: "other" });
    return await tools.pi__sessions__session__configure({ model: { provider: rows[0].provider, model: "other", thinking: "off" } });`);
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
