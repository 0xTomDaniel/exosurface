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
import { chatsIn } from "../import-bb/chats.ts";
import { chatFolder, everyKind } from "./bb-chats.ts";

void it("brings all chats or one surface's, takes them back, and says by its end and in numbers and ids alone what came of it", async () => {
  const own = mkdtempSync(join(tmpdir(), "chats-command-"));
  const [home, chats] = [join(own, "home"), join(own, "chats")];
  for (const folder of [home, chats]) mkdirSync(folder, { mode: 0o700 });
  chatFolder(chats, { "thread-1": everyKind(), nowhere: everyKind(), spoiled: everyKind() });
  const machine = await machineAt(home);
  try {
    const roam = await machine.start();
    const host = await roam.client(roam.owner, context);
    const mine = await host.get(MyHome, {}, context);
    const made = async (act: string) => {
      const { session } = await mine.newSurface({ act, model: null }, context);
      assert.ok(session !== null);
      await mine.opened({ session }, context);
      return { session, chat: await host.get(EarlierChat, { session }, context) };
    };
    const { session: other, chat: its } = await made("other");
    const { session, chat } = await made("one");
    await Promise.all([its.place({ thread: "spoiled" }, context), chat.place({ thread: "thread-1" }, context)]);
    // In one surface two whole copies stand that are not what the file has.
    const read = chatsIn(chats).chats.find(({ thread }) => thread === "spoiled")?.read();
    assert.ok(read !== undefined);
    const { digest, rows } = read;
    for (let time = 0; time < 2; time += 1) await its.bring({ thread: "spoiled", digest, from: 0, total: rows.length, rows: rows.map((row) => ({ ...row, text: `${row.text} wrong` })) }, context);
    const run = (...args: string[]) => new Promise<readonly [unknown, string]>((done) => {
      execFile(process.execPath, ["--disable-warning=ExperimentalWarning", "import-bb/chats-command.ts", ...args], { cwd: join(import.meta.dirname, ".."), env: machine.env }, (error, stdout, stderr) => {
        const said = (stdout + stderr).trim();
        assert.doesNotMatch(said, /WORDS|Lisbon|Quirinale|jsonl|chats-command-|    at /);
        done([error?.code ?? 0, said]);
      });
    });
    const surface = `surface 1 (${session}): `;
    // The second asks no Pi Roam, so it may run beside the first.
    const [[code, all], [wrong, usage]] = await Promise.all([run(chats, "--pi", "default"), run(chats, "--everything")]);
    const [first, second, third, ...more] = all.split("\n");
    assert.deepEqual([code, more], [1, []]);
    assert.ok(first?.startsWith(`${surface}brought, read back: person 2, exo 4, step 1, summary 1, note 1, from 2020-11-03 to 2020-11-03; said since: 0 of 0 entries the same; `), first);
    assert.match(second ?? "", /^chat of nowhere: NO SURFACE has a place for it, left$/);
    assert.match(third ?? "", /^surface 2 \([^)]*\): GIVEN UP, 2 times .* Nothing of the surface changed, and to run it again will not help; 2 copies that nobody sees stay in the store, each with about 1 MB of rows\. .*--anew/);
    assert.notEqual((await chat.shown({}, context)).former, null);

    const [again, here] = await run(chats, "--pi", "default", "--only", "1");
    assert.deepEqual([again, here.startsWith(`${surface}here already, left as it is; `), here.includes("nowhere")], [0, true, false]);
    assert.deepEqual(await run(chats, "--pi", "default", "--only", "9"), [1, "no surface of yours is that one: --only takes its number in the list, Home, or its session's id"]);
    const [end, line] = await run(chats, "--pi", "default", "--only", other, "--anew");
    assert.deepEqual([end, line.includes("): brought, read back: ")], [0, true], line);
    assert.deepEqual([wrong, usage.startsWith("usage: ")], [1, true]);
    assert.deepEqual(await run("--back", "--pi", "default", "--only", session), [0, `${surface}Exo works with its former record again; 0 entries said since are not in it`]);
    assert.equal((await chat.shown({}, context)).former, null);
  } finally {
    await machine.stop();
    rmSync(own, { recursive: true, force: true });
  }
});
