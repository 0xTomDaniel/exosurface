// Ticket #680: the command that brings BB's chats, run as a person runs it, on a Pi Roam of its own that the `pi-roam` command started:
// what it prints and how it ends. Made-up chats; nothing is said to a model. What it does to a chat: bring-chats.test.ts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { machineAt } from "../demo/own-roam.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { MyHome } from "../home/contract.ts";
import { chatFolder, everyKind } from "./bb-chats.ts";

void it("brings all chats or one surface's, takes them back, and says by its end and in numbers and ids alone what came of it", async () => {
  const own = mkdtempSync(join(tmpdir(), "chats-command-"));
  const [home, chats] = [join(own, "home"), join(own, "chats")];
  for (const folder of [home, chats]) mkdirSync(folder, { mode: 0o700 });
  chatFolder(chats, { "thread-1": everyKind(), nowhere: everyKind() });
  const machine = await machineAt(home);
  try {
    const roam = await machine.start();
    const host = await roam.client(roam.owner, context);
    const mine = await host.get(MyHome, {}, context);
    const { session } = await mine.newSurface({ act: "one", model: null }, context);
    assert.ok(session !== null);
    await mine.opened({ session }, context);
    const chat = await host.get(EarlierChat, { session }, context);
    await chat.place({ thread: "thread-1" }, context);
    const run = (...args: string[]) => new Promise<readonly [unknown, string]>((done) => {
      execFile(process.execPath, ["--disable-warning=ExperimentalWarning", "import-bb/chats-command.ts", ...args], { cwd: join(import.meta.dirname, ".."), env: machine.env }, (error, stdout, stderr) => {
        const said = (stdout + stderr).trim();
        assert.doesNotMatch(said, /WORDS|Lisbon|Quirinale|jsonl|chats-command-|    at /);
        done([error?.code ?? 0, said]);
      });
    });
    const surface = `surface 1 (${session}): `;
    const [code, all] = await run(chats, "--pi", "default");
    const [first, second, ...more] = all.split("\n");
    assert.deepEqual([code, more], [1, []]);
    assert.ok(first?.startsWith(`${surface}brought, read back: person 2, exo 4, step 1, summary 1, note 1, from 2020-11-03 to 2020-11-03; said since: 0 of 0 entries the same; `), first);
    assert.match(second ?? "", /^chat of nowhere: NO SURFACE has a place for it, left$/);
    assert.notEqual((await chat.shown({}, context)).former, null);

    const [again, here] = await run(chats, "--pi", "default", "--only", "1");
    assert.deepEqual([again, here.startsWith(`${surface}here already, left as it is; `), here.includes("nowhere")], [0, true, false]);
    assert.deepEqual(await run("--back", "--pi", "default", "--only", session), [0, `${surface}shows its former chat again; 0 entries said since are not in it`]);
    assert.equal((await chat.shown({}, context)).former, null);
    assert.deepEqual(await run(chats, "--pi", "default", "--only", "9"), [1, "no surface of yours is that one: --only takes its number in the list, Home, or its session's id"]);
    const [wrong, usage] = await run(chats, "--everything");
    assert.deepEqual([wrong, usage.startsWith("usage: ")], [1, true]);
  } finally {
    await machine.stop();
    rmSync(own, { recursive: true, force: true });
  }
});
