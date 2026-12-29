// The run behind demo/big-chats. It prints what it measured, and ends at the first step that is not as it should be.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, type SessionId, ThingsList, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { MyHome } from "../home/contract.ts";
import type { Connection } from "../import-bb/import.ts";
import { opened } from "../test/support.ts";
import { backupInto, caughtUp } from "./backed-up.ts";
import { chatPage, took } from "./chat-page.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { machineAt } from "./own-roam.ts";
import { type Answer, scriptedModel, wordsOf } from "./scripted-model.ts";
import { FARE, FIRST, madeUp, scaled, shapesIn, type Shape, withSeen, writeShaped } from "./shaped-chat.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const [numbers = "", seen = "", which = "1", part = "1"] = process.argv.slice(2);
const PICTURES = process.env["QC_SCREENSHOTS"] ?? mkdtempSync(join(tmpdir(), "big-chats-pictures-"));
/** Where the backup is left, as it stood after the bring and after one more turn. */
const kept = process.env["KEEP_BACKUPS"];
const say = (what: string, value: string) => { console.log(`${what}: ${value}`); };
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
const LOOK = `const { hits, incomplete } = await tools.pi__context__tools__search({ query: "ferry costs" }); if (incomplete) return "not yet"; const { entries } = await tools.pi__context__tools__read({ mode: "items", entries: hits.map(({ entry }) => entry), around: 1 }); return entries.map(({ text }) => text).join("\\n");`;

function sizeOf(folder: string): number {
  let bytes = 0;
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    // What a program at work takes away meanwhile takes no room.
    const stat = lstatSync(path, { throwIfNoEntry: false });
    bytes += stat?.isDirectory() === true ? sizeOf(path) : stat?.size ?? 0;
  }
  return bytes;
}

interface Running { readonly bytes: number; readonly command: readonly string[] }
/** The programs of this run: those it started, those at work in the folder `home`, and what they started. Of any other neither its command line nor its environment is read. */
function running(home?: string): Running[] {
  const all = new Map<string, { readonly parent: string; readonly bytes: number; readonly isIn: boolean }>();
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) try {
    // By patterns, as Linux writes this text for people and no parser for it is at hand.
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    all.set(pid, { parent: /^PPid:\s+(\d+)/m.exec(status)?.[1] ?? "", bytes: Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? 0) * 1024, isIn: home !== undefined && readlinkSync(`/proc/${pid}/cwd`).startsWith(home) });
  } catch { /* It has ended, or is another user's. */ }
  const isOurs = (pid: string): boolean => {
    const one = all.get(pid);
    return one !== undefined && (one.isIn || one.parent === String(process.pid) || isOurs(one.parent));
  };
  return [...all].flatMap(([pid, { bytes }]) => {
    if (!isOurs(pid)) return [];
    try { return [{ bytes, command: readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0") }]; } catch { return []; }
  });
}

/** The most memory each program of the machine at `home` took since the last `told`, by what it is: read each quarter of a second. */
function memoryOf(home: string) {
  const most = new Map<string, number>();
  const timer = setInterval(() => {
    for (const { command, bytes } of running(home)) {
      const name = /([\w-]+)\.[jt]s$/.exec(command.find((one) => /\.[jt]s$/.test(one)) ?? "")?.[1];
      if (name !== undefined) most.set(name, Math.max(most.get(name) ?? 0, bytes));
    }
  }, 250);
  return {
    told: () => {
      const told = [...most].map(([name, bytes]) => `${name} ${megabytes(bytes)}`).join(", ");
      most.clear();
      return told;
    },
    end: () => { clearInterval(timer); },
  };
}

/** The memory of the largest of this run's page processes: one page is open at a time. */
const pageMemory = () => Math.max(0, ...running().flatMap(({ command, bytes }) => (command.some((one) => one.includes("--type=renderer")) ? [bytes] : [])));

runDemo(async () => {
  requireChromium();
  const counted = shapesIn(readFileSync(numbers, "utf8"));
  for (const [at, { absent }] of counted.entries()) if (absent.length > 0) say(`chat ${String(at + 1)} has none by the count of`, absent.join(", "));
  const all = withSeen(counted.map(({ shape }) => shape), readFileSync(seen, "utf8"));
  const shapes = (which === "all" ? all : which === "own" ? all.slice(0, 1) : all.slice(Number(which) - 1, Number(which))).map((shape) => scaled(shape, Number(part)));
  assert.ok(shapes.length > 0, "the numbers have no such chat");
  const [first] = shapes;
  const own = mkdtempSync(join(tmpdir(), "big-chats-"));
  const [home, chats, drive] = [join(own, "home"), join(own, "chats"), join(own, "drive")];
  for (const folder of [home, chats, drive]) mkdirSync(folder, { mode: 0o700 });
  const names = shapes.map((_shape, at) => `chat-${String(at + 1)}`);
  shapes.forEach((shape, at) => { writeShaped(join(chats, `${names[at] ?? ""}.jsonl`), shape); });
  writeFileSync(join(chats, "chats.json"), JSON.stringify(Object.fromEntries(names.map((name) => [name, `${name}.jsonl`]))), { mode: 0o600 });
  say("made up", `${String(names.length)} chats, ${megabytes(sizeOf(chats))}, the largest ${megabytes(Math.max(...names.map((name) => statSync(join(chats, `${name}.jsonl`)).size)))}`);

  const next: Answer[] = [];
  const model = await scriptedModel(() => next.shift() ?? { say: "" }, () => ({ say: "Lisbon" }));
  const machine = await machineAt(home, { "models.json": { providers: { scripted: { api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline", models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }] } } } });
  const memory = memoryOf(home);
  closing("the machine and the scripted model", async () => {
    memory.end();
    try { await machine.stop(); } finally { await model.close(); }
    rmSync(own, { recursive: true, force: true });
  });
  let roam = await limited("Pi Roam by its command", () => machine.start());
  let host: Connection = await roam.client(roam.owner, context);
  const { list } = await host.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompatibleKind.name, from: "" }, context);
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the scripted model", context))).rows;
  const provider = row && idOf(CompatibleKind, row);
  assert.ok(provider);
  const mine = await host.get(MyHome, {}, context);
  const sessions: SessionId[] = [];
  for (const thread of names) {
    const { session } = await mine.newSurface({ act: thread, model: { provider, model: "scripted" as ModelId, thinking: "off" } }, context);
    assert.ok(session !== null);
    await (await host.get(EarlierChat, { session }, context)).place({ thread }, context);
    await mine.opened({ session }, context);
    sessions.push(session);
  }
  const [big] = sessions;
  assert.ok(big !== undefined);
  const ask = async (text: string, ...answers: Answer[]) => {
    next.push(...answers);
    await opened(host, big, "asking");
    const { exo } = await host.get(SurfaceReport, { session: big }, context);
    assert.ok((await (await host.get(SurfaceActs, { session: big }, context)).request({ cause: text, page: "asking", text, ref: null }, context)).ok);
    await limited("Exo's answer", () => until(exo, ({ working, causes }) => !working && causes.some((one) => one.cause === text && one.ended !== undefined), context));
  };
  for (const text of ["NEWWORDS first", "NEWWORDS second", "NEWWORDS third"]) await ask(text);
  /** The same mix said here, in Pi Roam's own chat: the person asks, Exo runs scripts whose words come back, and answers. */
  const talk = async () => {
    const chat = withTicks(await host.get(AgentConversation, { session: big, conversation: (await shown()).main }, context), "send");
    assert.ok(chat !== undefined && first !== undefined);
    const [people, steps] = [first.person?.count ?? 1, first["tool result"]?.count ?? 0];
    const sizeOfOne = (kind: keyof Shape) => Math.round((first[kind]?.bytes ?? 0) / Math.max(first[kind]?.count ?? 1, 1));
    const [text, result, call] = [sizeOfOne("text"), sizeOfOne("result text"), sizeOfOne("tool call")];
    const from = performance.now();
    for (let turn = 0; turn < people; turn += 1) {
      const runs = Math.floor(((turn + 1) * steps) / people) - Math.floor((turn * steps) / people);
      // The result is made there from a few words, so that a call is no larger than one of BB's.
      next.push(...Array.from({ length: runs }, () => ({ run: `/* ${madeUp(call).replaceAll("*/", "")} */ return ${JSON.stringify(madeUp(200))}.repeat(${String(Math.ceil(result / 200))}).slice(0, ${String(result)});` })), { say: madeUp(text) });
      await chat.submit({ parts: [turn === 0 ? FIRST : madeUp(text)], whenBusy: "followUp", requestId: uuidv7() }, context);
      await limited("Exo's answer", async () => { while (next.length > 0) await new Promise((done) => setTimeout(done, 5)); });
    }
    say("said here", `${String(people)} questions and ${String(steps)} scripts in ${String(Math.round((performance.now() - from) / 1_000))} s`);
  };
  const shown = async () => (await host.get(EarlierChat, { session: big }, context)).shown({}, context);
  const isPart = Number(part) < 1;
  type Page = Awaited<ReturnType<typeof chatPage>>;
  const weigh = async (page: Page, where: string) => {
    const { rows, notes, nodes, heap } = await page.weight();
    const memory = pageMemory();
    console.log(`  ${where}: ${String(rows)} rows drawn, ${String(notes)} of them notes, ${String(nodes)} elements, scripts ${megabytes(heap)}, the browser's process for the page ${megabytes(memory)}`);
    return memory;
  };
  const see = async (when: string) => {
    for (const [name, viewport] of [["1100", WIDE], ["390", NARROW]] as const) {
      const page = await chatPage(machine, host, big, viewport, PICTURES);
      say(`open the chat at its newest turn, ${when}, ${name}`, page.opened);
      await weigh(page, "just opened");
      assert.deepEqual(page.browser.errors, []);
      await page.close();
    }
  };
  /** Up to the turn that says `words`, or to ten minutes or 1.5 GB in the page's process. */
  const climb = async (words: string) => {
    const page = await chatPage(machine, host, big, WIDE, PICTURES);
    await weigh(page, "before going up");
    const isThere = await page.upTo(words, 600_000, isPart ? 250 : 1_000, async (first, spent) => (await weigh(page, `after ${String(Math.round(spent / 1_000))} s, at a turn of ${first}`)) < 1.5e9);
    say("up to the first turn, 1100", isThere ? "there" : "ENDED BEFORE IT, by ten minutes or 1.5 GB");
    await weigh(page, "as far up as it came");
    await page.shot("big-1100-up");
    if (isThere && which !== "own") assert.match((await page.seen()).text, /The turns below came from BB\. What did not come along: /);
    await page.toEnd();
    await weigh(page, "back at the newest turn");
    assert.deepEqual(page.browser.errors, []);
    await page.close();
  };
  if (which === "own") {
    await talk();
    await climb(FIRST);
    say("ok", "big-chats, a chat of Pi Roam's own");
    return;
  }
  await see("before");
  const small = sizeOf(machine.dataDir);
  say("memory before", memory.told());

  const args = (...more: string[]) => ["--disable-warning=ExperimentalWarning", "import-bb/chats-command.ts", ...more];
  const how = { cwd: join(import.meta.dirname, ".."), env: machine.env, maxBuffer: 1e8 };
  const command = async (...more: string[]) => (await promisify(execFile)(process.execPath, args(...more), how)).stdout;
  const [count, countTook] = await took(() => command(chats, "--count"));
  say("only counted", `${countTook}; ${memory.told()}\n${count}`);
  const was = await shown();
  const stopped = spawn(process.execPath, args(chats, "--pi", "default", "--only", big), { ...how, stdio: "ignore" });
  const ended = once(stopped, "exit");
  // In the middle: once the store has grown by an eighth of the chat.
  const eighth = small + statSync(join(chats, "chat-1.jsonl")).size / 8;
  await limited("the first parts to stand", async () => { while (sizeOf(machine.dataDir) < eighth && stopped.exitCode === null) await new Promise((done) => setTimeout(done, 50)); });
  stopped.kill("SIGKILL");
  await ended;
  assert.deepEqual(await shown(), was);
  say("stopped in the middle", `the store has ${megabytes(sizeOf(machine.dataDir))}, the surface's chat is the one it was`);
  // One after the other, so that each has its own time: half a second of it is the command's own start.
  for (const [at, session] of sessions.entries()) {
    const [brought, broughtTook] = await took(() => command(chats, "--pi", "default", "--only", session));
    say(at === 0 ? "brought, the stopped one taken up" : `chat ${String(at + 1)} brought`, `${broughtTook}; ${memory.told()}\n${brought}`);
    assert.equal([...brought.matchAll(/: brought, /g)].length, 1);
    assert.doesNotMatch(brought, /begun anew/);
  }
  say("the store", `${megabytes(small)} before, ${megabytes(sizeOf(machine.dataDir))} after`);
  await see("after");
  say("memory while it is opened", memory.told());

  /** How long until Pi Roam says that all is backed up, the Home too, and how much that is once it writes no more; a copy for who looks at it later. */
  const backedUp = async (when: string, name: string) => {
    const [, backup] = await took(() => limited("the backup", () => caughtUp(roam, roam.owner, names.length + 1), undefined, 1_200_000));
    const saidDone = sizeOf(drive);
    const [, still] = await took(async () => { for (let size = -1; size !== sizeOf(drive); ) { size = sizeOf(drive); await new Promise((done) => setTimeout(done, 10_000)); } });
    say(`the backup, ${when}`, `${megabytes(saidDone)} when Pi Roam says it is done, in ${backup}; ${megabytes(sizeOf(drive))} once it grew no more for 10 s, ${still} later; ${memory.told()}`);
    if (kept !== undefined) cpSync(drive, join(kept, name), { recursive: true, errorOnExist: true, force: false });
  };
  await machine.write({ "pi.json": backupInto(drive) });
  await backedUp("after the bring", "after-bring");
  const [, fourth] = await took(() => ask("NEWWORDS fourth"));
  say("the first turn after", fourth);
  await backedUp("after that turn", "after-one-turn");
  assert.doesNotMatch(JSON.stringify(model.requests), /OLDWORDS|came from BB/);
  /** Exo's search in the old turns, asked until Pi Roam's index is whole; the last one's time. */
  const lookedUp = async (when: string) => {
    let [told, last, tries] = ["", "", 0];
    const [, whole] = await took(() => limited("the old turns to be found", async () => {
      do {
        [, last] = await took(() => ask(`NEWWORDS the fare, ${when} ${String(tries += 1)}?`, { run: LOOK }, { say: "" }));
        told = wordsOf(model.requests.at(-1)?.messages.findLast(({ role }) => role === "tool") ?? { role: "" });
      } while (told.includes("not yet"));
    }, undefined, 600_000));
    assert.ok(told.includes(FARE), told.slice(0, 500));
    say(`Exo finds the fare, ${when}`, `the turn ${last}, ${String(tries)} tries in ${whole}; ${memory.told()}`);
  };
  await lookedUp("after the bring");
  const now = await shown();
  const [, stop] = await took(() => machine.stop());
  const [, start] = await took(async () => {
    roam = await machine.start();
    host = await roam.client(roam.owner, context);
    assert.deepEqual(await shown(), now);
  });
  say("restart", `stopped in ${stop}, started and the chat known in ${start}; ${memory.told()}`);
  const [, afterRestart] = await took(() => ask("NEWWORDS fifth"));
  say("the first turn after a restart", afterRestart);
  const [back, backTook] = await took(() => command("--back", "--pi", "default"));
  say("taken back", `${backTook}; ${memory.told()}\n${back}`);
  assert.equal((await shown()).former, null);
  const [again, againTook] = await took(() => command(chats, "--pi", "default", "--only", big));
  say("brought again, as it stands there", `${againTook}\n${again}`);
  if (which !== "all") await climb(FIRST);
  say("ok", "big-chats");
});
