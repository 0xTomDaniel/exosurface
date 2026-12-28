// A test that uses a part of Pi Roam the tests' server runs without ends red and names it, by what Pi Roam itself reports.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";
import { join } from "node:path";
import { it } from "node:test";

/** Runs a test file of its own that starts the shared server and then does `use`; answers how it ended and what it said. */
async function testThat(use: string, signal: AbortSignal): Promise<{ readonly code: number | null; readonly said: string }> {
  const file = `
    import { it } from "node:test";
    import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
    import { SessionSearch } from "@earendil-works/pi-roam/v1/search";
    import { owner } from "@earendil-works/pi-roam/v1/testing";
    import { startServer } from "./test/start-server.ts";
    let server = await startServer();
    void it("uses it", async () => { ${use} });`;
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register", "--input-type=module", "-e", file], {
    cwd: join(import.meta.dirname, ".."), stdio: ["ignore", "ignore", "pipe"], signal, killSignal: "SIGKILL",
  });
  const ended = once(child, "close") as Promise<[number | null]>;
  const said = await text(child.stderr);
  const [code] = await ended;
  return { code, said };
}

const ASKS = "const client = await server.client(await owner(server, context), context); await client.get(SessionSearch, {}, context);";
for (const [when, use] of Object.entries({ "on a server": ASKS, "on a server started again": `server = await server.restart(context); ${ASKS}` }))
  void it(`a test that waits for a part left out ends with its name, ${when}`, async ({ signal }) => {
    const { code, said } = await testThat(use, signal);
    assert.match(said, /waits for pi\.search\.sessions.*without Pi Roam's "search"/);
    assert.equal(code, 1);
  });
