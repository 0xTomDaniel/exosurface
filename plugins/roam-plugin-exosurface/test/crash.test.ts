// A server killed hard while it saves an operation over two texts, then started again on its data. It proves what a dead
// process leaves; it says nothing about lost power.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { looksOf, there } from "./looks.ts";
import { notesOf } from "./stored.ts";
import { clientOf, personAt, startServer, WITH_CALLER } from "./support.ts";

const CHILD = fileURLToPath(new URL("./crash-child.ts", import.meta.url));

/** Kills a server where its caller stopped; what the next one on its data finds. */
async function killedAt(stop: "stop-unsaved" | "stop-saved" | "stop-typing" | "stop-between") {
  // The killed server removes nothing, so all it writes is in here, its temporary folder too.
  const folder = await mkdtemp(join(tmpdir(), "exosurface-crash-"));
  const [dataDir, TMPDIR] = [join(folder, "data"), join(folder, "tmp")];
  try {
    await mkdir(TMPDIR);
    const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register", CHILD, dataDir, stop], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: { ...process.env, TMPDIR, NODE_TEST_CONTEXT: "" },
      stdio: ["pipe", "ignore", "pipe"],
    });
    const exited = new Promise<NodeJS.Signals | null>((done) => { child.once("exit", (_code, signal) => { done(signal); }); });
    let told = "";
    try {
      await new Promise<void>((stopped, failed) => {
        child.stderr.on("data", (chunk: Buffer) => {
          told += chunk.toString();
          if (told.includes(`STOPPED ${stop}\n`)) stopped();
        });
        child.once("exit", () => { failed(new Error(`the server ended by itself: ${told.slice(-2_000)}`)); });
        setTimeout(() => { failed(new Error(`the server never stopped: ${told.slice(-2_000)}`)); }, 60_000).unref();
      });
    } finally {
      child.kill("SIGKILL");
    }
    assert.equal(await exited, "SIGKILL");
    const surface = /SURFACE (\S+)/.exec(told)?.[1] as SessionId;
    const server = await startServer({ dataDir, facets: WITH_CALLER });
    try {
      const bob = await personAt(server, "Bob");
      const client = await clientOf(server, bob, surface);
      const words = async () => Promise.all(["b1", "b2"].map(async (ref) => (await client.text(ref)).words()));
      const { revision, blocks } = await client.read();
      const notes = notesOf(dataDir, surface);
      const found = { revision, refs: blocks.map(({ ref }) => ref), kind: blocks[0]?.type, words: await words(), notes };
      assert.deepEqual(blocks.slice(0, 2).map((block) => block.words[""]), found.words, "the plain words are the text's");
      const { blocks: told } = there(await (await looksOf(server, bob, surface)).changed({ ref: "b1", since: 1 }));
      assert.deepEqual([told[0]?.before?.words[""], told[0]?.now?.words[""]], ["before", found.words[0]], "the earlier words come with the new ones");
      const next = await client.act(...["b1", "b2"].map((ref, n) => ({ do: "text", ref, old: found.words[n] ?? "", new: "on" }) as const));
      assert.deepEqual([next, await words()], [{ ok: true, revision: revision + 1, repeated: false }, ["on", "on"]], "it is still written on");
      return found;
    } finally {
      await server.close(context);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

void it("rule: a server killed with every write of an operation made and the save not ended has none of it", async () => {
  assert.deepEqual(await killedAt("stop-unsaved"), { revision: 1, refs: ["b1", "b2"], kind: "text", words: ["before", "before"], notes: [] });
});

void it("rule: a server killed right after the save, its caller not told, has all of it", async () => {
  assert.deepEqual(await killedAt("stop-saved"), { revision: 2, refs: ["b1", "b2", "b3"], kind: "input", words: ["after", "after"], notes: ["beside"] });
});

void it("rule: a server killed inside the save of a typed batch, the text written and its plain words not, has neither", async () => {
  assert.deepEqual(await killedAt("stop-typing"), { revision: 1, refs: ["b1", "b2"], kind: "text", words: ["before", "before"], notes: [] });
});

void it("rule: a server killed between two typed batches has the first, in the text and in its plain words", async () => {
  assert.deepEqual(await killedAt("stop-between"), { revision: 2, refs: ["b1", "b2"], kind: "text", words: ["typed before", "before"], notes: [] });
});
