// #837: Exo adds, removes and takes back no MCP server where this Pi Roam does not read the machine's mcp.json, and says so: its switch is
// off and locked, as scripts/exo-setup sets it, Pi Roam's MCP plugin is off, or Pi Roam does not say. On Pi Roam's offline test server, by
// the tool `settings` from the session's real worker.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
import { withEntry } from "../home/stays/entry.ts";
import { eventually } from "./rounds.ts";
import { PACKAGE, pluginsWith } from "./start-server.ts";
import { saidTo } from "./support/exo-tries.ts";
import { send } from "./support/naming.ts";
import { inserts, twoModels } from "./support/two-models.ts";

interface Told { readonly ok: boolean; readonly why?: string; readonly now?: { readonly start: string; readonly servers: unknown } }

// The machine's mcp.json stands in the home folder of whoever runs Pi Roam: here a folder of this file's own.
const homeBefore = process.env["HOME"];
const home = await mkdtemp(join(await realpath(tmpdir()), "exo-mcp-unread-home-"));
process.env["HOME"] = home;
assert.equal(homedir(), home);
const mcpFile = join(home, ".config/pi/mcp.json");
after(async () => {
  if (homeBefore === undefined) delete process.env["HOME"]; else process.env["HOME"] = homeBefore;
  await rm(home, { recursive: true, force: true });
});

const UNREAD = {
  why: "Nothing was changed: this Pi takes no MCP servers from the file that Exo can write to. Whoever runs this Pi can add or remove one where Pi Roam or its set-up is configured.",
  list: "This Pi takes no MCP servers from the file that Exo can write to. It may have others, set up elsewhere.",
};
const UNKNOWN = {
  why: "Nothing was changed: Pi Roam does not say now whether it takes MCP servers from the file that Exo can write to. Try again later.",
  list: "Pi Roam does not say now which MCP servers are read.",
};
interface Place { readonly dataDir: string; readonly folder: string }
const set = (config: object) => ({ dataDir }: Place) => writeFile(join(dataDir, "pi.json"), withEntry(JSON.stringify(config)) ?? "");
/** The plugin's own worker code, unchanged, where nobody serves it what the session's agents hold (without-held.ts). */
const saysNothing = async ({ folder }: Place) => {
  const worker = join(folder, PACKAGE, "worker.ts");
  await rename(worker, join(folder, PACKAGE, "worker-of-now.ts"));
  await writeFile(worker, 'import { withoutHeld } from "./test/without-held.ts";\nimport worker from "./worker-of-now.ts";\nexport default withoutHeld(worker);\n');
};
const STATES = [
  ["its switch is off and locked", UNREAD, set({ kinds: { "pi.mcp.files": { value: { machineFile: false, projectFile: false }, lock: true } } })],
  ["Pi Roam's MCP plugin is off", UNREAD, set({ plugins: { off: ["pi.mcp"] } })],
  ["Pi Roam does not say", UNKNOWN, saysNothing],
] as const;

for (const [state, { why, list }, begins] of STATES) {
  void it(`no MCP server is added, removed or taken back, and no file changed, once ${state}; Exo is told so`, async (t) => {
    await rm(mcpFile, { force: true });
    const place = { dataDir: await mkdtemp(join(tmpdir(), "exo-server-")), folder: await pluginsWith({}) };
    await set({})(place);
    const roam = await twoModels(place);
    t.after(() => roam.close());
    const asks = async (session: SessionId, ...asked: readonly Record<string, unknown>[]) => {
      const calls = asked.map((one) => `await tools.${TOOLS}__settings(${JSON.stringify(one)})`).join(", ");
      const id = randomUUID().slice(0, 8);
      (roam.answers["start"] ??= []).push({ run: `return "TOLD ${id} " + JSON.stringify([${calls}]);` });
      await send(roam.server, roam.tom, session, "request", "Do it.");
      return JSON.parse(await saidTo(roam.model, new RegExp(`TOLD ${id} (.*)$`, "m"))) as Told[];
    };
    const add = (name: string) => ({ do: "add_mcp", name, url: `https://example.com/${name}` });
    const refused = { ok: false, why };

    // While the file is read: one surface has an add to take back, another a removal.
    const [added, removed] = [await roam.surfaceOn("start"), await roam.surfaceOn("start")];
    assert.deepEqual((await asks(added.session, add("one"))).map(({ ok }) => ok), [true]);
    assert.deepEqual((await asks(removed.session, add("two"), { do: "remove_mcp", name: "two" })).map(({ ok }) => ok), [true, true]);
    const text = await readFile(mcpFile, "utf8");
    assert.match(text, /example\.com\/one/);

    await begins(place);
    await roam.restart();
    const [looked, ...told] = await asks(added.session, { do: "look" }, add("three"), { do: "remove_mcp", name: "one" }, { do: "undo" });
    assert.deepEqual([looked?.ok, looked?.now?.start, looked?.now?.servers], [true, "start", list]);
    assert.deepEqual(told, [refused, refused, refused]);
    assert.deepEqual(await asks(removed.session, { do: "undo" }), [refused]);
    assert.equal(await readFile(mcpFile, "utf8"), text);

    // Where there is no file none is made, and a refused add leaves nothing to take back.
    await rm(mcpFile);
    const fresh = await roam.surfaceOn("start");
    const [refusedAdd, undone] = await asks(fresh.session, add("four"), { do: "undo" });
    assert.deepEqual([refusedAdd, undone?.why], [refused, "Nothing was changed: there is no change left that was made from this surface."]);
    assert.deepEqual([existsSync(mcpFile), await fresh.set()], [false, []]);

    // Its other tools work all the same.
    roam.answers["start"] = [inserts("after")];
    await send(roam.server, roam.tom, fresh.session, "request", "Write.");
    await eventually("the line that Exo writes", async () => (await fresh.lines()).includes("after"));
  });
}
