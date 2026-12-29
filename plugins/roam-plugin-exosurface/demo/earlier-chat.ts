// The demo behind demo/earlier-chat. Each step prints what it saw and checks it; the first that is not as it should be ends it.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, plugin, type SessionId, ThingsList, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { Browser, targetPath, type Viewport, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { chatsIn } from "../import-bb/chats.ts";
import type { Connection } from "../import-bb/import.ts";
import { chatFolder, everyKind, longChat } from "../test/bb-chats.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, opened } from "../test/support.ts";
import { backupInto, caughtUp } from "./backed-up.ts";
import { requireChromium } from "./chromium.ts";
import { mainOf } from "./estimate.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { machineAt } from "./own-roam.ts";
import { type Answer, type ModelRequest, scriptedModel, wordsOf } from "./scripted-model.ts";
import { NARROW, WIDE } from "./surface-page.ts";

/** Pi Roam's own view of a session: its chat. */
const CHAT = plugin("pi.transcript").view("session");
const ROWS = 5_000;
const PICTURES = process.env["QC_SCREENSHOTS"] ?? mkdtempSync(join(tmpdir(), "earlier-chat-pictures-"));
const say = (step: string, what: string) => { console.log(`${step}: ${what}`); };
const took = async <T>(work: () => Promise<T>): Promise<[T, string]> => {
  const from = performance.now();
  return [await work(), `${String(Math.round(performance.now() - from))} ms`];
};
/** Any word of the made-up chats. */
const OLD = /OLDWORDS|LEFTBEHIND|HIDDENWORDS|Quirinale|7731|SUMMARYWORDS|TOOLWORDS|made up words/;
/** Exo looks the fare up in its own history, by Pi Roam's tools, and writes it on the surface. */
const LOOK = `const { hits, incomplete } = await tools.pi__context__tools__search({ query: "ferry costs" }); if (incomplete) return "not yet"; const { entries } = await tools.pi__context__tools__read({ mode: "items", entries: hits.map(({ entry }) => entry), around: 2 }); const fare = /costs (.*)\\./.exec(entries.map(({ text }) => text).join("\\n"))[1]; const { revision } = await tools.exosurface__surfaces__tools__read({}); await tools.exosurface__surfaces__tools__insert({ revision, blocks: [{ ref: "fare" + revision, type: "text", value: { as: "plain" }, words: { "": fare } }] }); return { hits: hits.length, read: entries.length };`;

runDemo(async () => {
  requireChromium();
  const own = mkdtempSync(join(tmpdir(), "earlier-chat-"));
  const [home, newHome, drive, chats, taken] = [join(own, "first"), join(own, "second"), join(own, "drive"), join(own, "chats"), join(own, "drive-taken-out")];
  for (const folder of [home, newHome, drive, chats]) mkdirSync(folder, { mode: 0o700 });
  chatFolder(chats, { ferry: longChat(ROWS), Home: everyKind(), quiet: everyKind(), nowhere: everyKind() });

  const next: Answer[] = [];
  /** What the model was asked beside Exo's turns: names, and sums of a chat. */
  const asides: ModelRequest[] = [];
  const model = await scriptedModel(() => next.shift() ?? { say: "" }, (request) => { asides.push(request); return { say: "Lisbon" }; });
  const machines: Awaited<ReturnType<typeof machineAt>>[] = [];
  closing("the machines and the scripted model", async () => {
    try { await Promise.all(machines.map((machine) => machine.stop())); } finally { await model.close(); }
    rmSync(own, { recursive: true, force: true });
  });
  const files = { "models.json": { providers: { scripted: { api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline", models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }] } } } };
  const first = await machineAt(home, files);
  machines.push(first);
  const args = (...more: string[]) => ["--disable-warning=ExperimentalWarning", "import-bb/chats-command.ts", ...more];
  const how = { cwd: join(import.meta.dirname, ".."), env: first.env };
  /** What the command printed, which ended with `code`. */
  const command = async (code: 0 | 1, ...more: string[]) => {
    const { code: ended = 0, stdout, stderr } = await promisify(execFile)(process.execPath, args(...more), how).catch((error: unknown) => error as { code: number; stdout: string; stderr: string }) as { code?: number; stdout: string; stderr: string };
    assert.equal(ended, code, stdout + stderr);
    assert.doesNotMatch(stdout, new RegExp(`${OLD.source}|jsonl|${chats}`));
    return stdout;
  };
  const [count, countTook] = await took(() => command(0, chats, "--count"));
  say("only counted", `${countTook}\n${count}`);
  assert.doesNotMatch(count, /ferry|quiet|nowhere/);

  let roam = await limited("Pi Roam by its command", () => first.start());
  let host: Connection = await roam.client(roam.owner, context);
  const { list } = await host.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompatibleKind.name, from: "" }, context);
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the scripted model", context))).rows;
  const provider = row && idOf(CompatibleKind, row);
  assert.ok(provider);
  const mine = await host.get(MyHome, {}, context);
  /** A surface as the import of pages leaves it, but for the pages: made, and with the place for BB's chat of `thread`, if any. */
  const surfaceOf = async (thread: string, isFromBb = true): Promise<SessionId> => {
    const { session } = await mine.newSurface({ act: thread, model: { provider, model: "scripted" as ModelId, thinking: "off" } }, context);
    assert.ok(session !== null);
    if (isFromBb) await (await host.get(EarlierChat, { session }, context)).place({ thread }, context);
    assert.ok((await (await clientOf(roam, roam.owner, session)).act(insert("trip", plain, { "": `A page of ${thread}` }))).ok);
    await mine.opened({ session }, context);
    return session;
  };
  const ferry = await surfaceOf("ferry");
  await surfaceOf("made in Pi Roam", false);
  // Above the one before it in the list, where the dates of its old turns would not keep it.
  const quiet = await surfaceOf("quiet");
  const homeNow = await mine.open({}, context);
  assert.ok(homeNow.kind === "open");
  await (await host.get(EarlierChat, { session: homeNow.session }, context)).place({ thread: "Home" }, context);
  const shown = async (session: SessionId) => (await host.get(EarlierChat, { session }, context)).shown({}, context);
  /** The sidebar's list, in its order. */
  const listed = async () => {
    const surfaces = await until((await host.get(MySurfaces, {}, context)).surfaces, (all) => all !== null, context);
    return surfaces?.map(({ session, name, working }) => `${String([ferry, quiet].indexOf(session))} ${name} ${String(working)}`);
  };
  /** An act of the person's on the ferry's surface, and Exo's whole turn for it. */
  let acts = 0;
  const actsOf = () => host.get(SurfaceActs, { session: ferry }, context);
  const turn = async (does: (to: Awaited<ReturnType<typeof actsOf>>, cause: string) => Promise<{ ok: boolean }>, ...answers: Answer[]) => {
    const cause = `act ${String(acts += 1)}`;
    next.push(...answers);
    await opened(host, ferry, "asking");
    const { exo } = await host.get(SurfaceReport, { session: ferry }, context);
    const done = await does(await actsOf(), cause);
    assert.ok(done.ok, JSON.stringify(done));
    await until(exo, ({ working, causes }) => !working && causes.some((one) => one.cause === cause && one.ended !== undefined), within("Exo's answer", context));
  };
  const ask = (text: string, ...answers: Answer[]) => turn(({ request }, cause) => request({ cause, page: "asking", text, ref: null }, context), ...answers);
  const lastRequest = () => JSON.stringify(model.requests.at(-1)?.messages);
  for (const words of ["NEWWORDS first: what do we pack?", "NEWWORDS second: which bags?", "NEWWORDS third: umbrellas?"]) await ask(words);
  const [was, listWas] = [await shown(ferry), await listed()];

  const at = String((listWas?.findIndex((one) => one.startsWith("0 ")) ?? -1) + 1);
  const stopped = spawn(process.execPath, args(chats, "--pi", "default", "--only", at), { ...how, stdio: "ignore" });
  // Killed once a part of it stands. A part that does not go on where the chat stands changes nothing, and is told where that is.
  const long = chatsIn(chats).chats.find(({ thread }) => thread === "ferry");
  assert.ok(long);
  const standing = async () => (await (await host.get(EarlierChat, { session: ferry }, context)).bring({ thread: "ferry", digest: long.digest, from: ROWS * 2, total: ROWS, rows: [] }, context)).rows;
  await limited("a first part to stand", async () => { while ((await standing()) === 0) await new Promise((done) => setTimeout(done, 5)); });
  stopped.kill("SIGKILL");
  await once(stopped, "exit");
  assert.deepEqual(await shown(ferry), was);
  say("\nkilled in the middle", `${String(await standing())} of ${String(ROWS)} rows stand where nobody sees them; the surface's chat is the one it was`);
  const asked = model.requests.length + asides.length;
  const [one, oneTook] = await took(() => command(0, chats, "--pi", "default", "--only", at));
  say(`run again for surface ${at} alone`, `${oneTook}\n${one}`);
  assert.match(one, new RegExp(`^surface ${at} \\(${ferry}\\): brought, read back: person 1250, exo 2500, step 1250, summary 0, from 2020-11-03 to 2020-11-06; said since: (\\d+) of \\1 entries the same;`));
  assert.deepEqual([(await shown(quiet)).former, (await shown(ferry)).former], [null, was.main]);
  const [rest, restTook] = await took(() => command(1, chats, "--pi", "default"));
  say("and for the rest", `${restTook}\n${rest}`);
  assert.match(rest, /here already/);
  assert.equal([...rest.matchAll(/: brought, read back: person 2, exo 4, step 1, summary 1,/g)].length, 2);
  assert.match(rest, /chat of nowhere: NO SURFACE/);
  assert.doesNotMatch(await command(1, chats, "--pi", "default"), /brought/);
  assert.equal(model.requests.length + asides.length, asked);
  assert.deepEqual(await listed(), listWas);
  say("again", "nothing comes twice; no turn began, and the list of surfaces, its order and names are as they were");

  const see = async (machine: typeof first, session: SessionId, name: string, viewport: Viewport, oldest: string, border: string) => {
    const link = await machine.link();
    assert.ok(link !== undefined);
    const browser = await Browser.start();
    const close = closing("Pi Roam's page", () => browser.close());
    const wait = (what: string, script: string) => limited(what, () => browser.wait(script), { browser }, 30_000);
    await browser.size(viewport);
    await browser.open(link);
    await wait("the owner to be signed in", `!location.pathname.includes("sign-in")`);
    const { info } = await host.get(Workspace, { workspace: PI_WORKSPACE }, context);
    const pi = await until(info, (known) => known.present, within("Pi's own workspace", context));
    const place = await until((await host.get(MyHome, {}, context)).place, (known) => known !== null, within("the person's place", context));
    assert.ok(pi.present && place !== null);
    await browser.open(new URL(link).origin + targetPath([pi.workspace, place, session], { kind: "workspace", workspace: session }, { kind: "view", view: CHAT }));
    await wait("the chat", `document.querySelector("[data-transcript-user]")`);
    const shot = async (what: string) => { const path = join(PICTURES, `${name}-${what}.png`); await browser.screenshot(path); console.log(`  picture: ${path}`); };
    const LIST = `[...document.querySelectorAll("*")].find((one) => /plain_list_scroller/.test(String(one.className)))`;
    const { x, y } = await browser.evaluate<{ x: number; y: number }>(`(() => { const box = ${LIST}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const wheel = async (deltaY: number) => { await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY }); await pause(40); };
    const topOf = (words: string) => browser.evaluate<number | null>(`[...document.querySelectorAll("[data-transcript-user]")].find((one) => one.innerText.includes(${JSON.stringify(words)}))?.getBoundingClientRect().top ?? null`);
    // By a finger on a phone, up to where the old turns end.
    const up = viewport.phone ? async () => { await browser.swipe(x, y - 100, x, y + 100); await pause(100); } : () => wheel(-200);
    await limited("the first new turn", async () => { for (let top = await topOf(border); top === null || top < y; top = await topOf(border)) await up(); }, { browser }, 30_000);
    await pause(300);
    await shot("where-old-ends");
    const [, tookUp] = await took(() => limited("the very first old turn", async () => { for (let n = 0; n % 10 !== 0 || (await topOf(oldest)) === null; n += 1) await wheel(-6_000); }, { browser }, 100_000));
    for (let n = 0; n < 5; n += 1) await wheel(-6_000);
    await shot("oldest");
    const seen = await browser.evaluate<{ first: string; wide: boolean; text: string }>(`({ first: document.querySelector("[data-transcript-user] time")?.dateTime ?? "", wide: document.documentElement.scrollWidth > innerWidth, text: ${LIST}.innerText })`);
    say(name, `scrolled up to the very first old turn, of ${seen.first}, in ${tookUp}`);
    assert.ok(seen.text.startsWith("Start of conversation") && seen.first.startsWith("2020-11-03") && !seen.wide);
    assert.doesNotMatch(seen.text, /Someone|Older turns of this/);
    assert.deepEqual(browser.errors, []);
    await close();
  };
  await see(first, ferry, "wide", WIDE, "question 0,", "NEWWORDS first");
  await see(first, ferry, "narrow", NARROW, "question 0,", "NEWWORDS first");
  await see(first, homeNow.session, "home", WIDE, "Where do we stay", "Book it");

  await ask("NEWWORDS fourth: and shoes?");
  assert.match(lastRequest(), /Older turns of this[^]*NEWWORDS first[^]*second[^]*third[^]*fourth/);
  const page = await clientOf(roam, roam.owner, ferry, context, "asking");
  assert.ok((await page.act(insert("mine", plain, { "": "NEWEDIT Take the blue bag" }))).ok);
  const { revision } = await page.read();
  await turn(({ look }, cause) => look({ cause, page: "asking", at: revision, finished: ["mine"] }, context));
  assert.match(lastRequest(), /NEWEDIT/);
  await turn(({ comment }, cause) => comment({ cause, page: "asking", message: "m1", text: "NEWCOMMENT big enough?", on: { block: "mine", thread: "t1" } }, context));
  assert.match(lastRequest(), /NEWCOMMENT/);
  assert.doesNotMatch(JSON.stringify([model.requests, asides]), OLD);
  say("\nthe model", `got ${String(model.requests.length)} requests so far, the last for a message, an edit and a comment made since: no word of an old turn in any`);

  let fares = 0;
  /** Exo is asked what only the old turns answer, finds it in its history and writes it on the surface. */
  const lookedUp = async (when: string) => {
    let told = "";
    let tookLast = "";
    // Pi Roam's index of what was said fills just after it was written.
    await limited("the old turns to be found", async () => {
      do [, tookLast] = await took(async () => { await ask(`NEWWORDS What did the ferry cost, ${when}?`, { run: LOOK }, { say: "" }); told = wordsOf(model.requests.at(-1)?.messages.findLast(({ role }) => role === "tool") ?? { role: "" }); });
      while (told.includes("not yet"));
    }, undefined, 30_000);
    assert.match(told, /"hits":1/, told);
    fares += 1;
    const { blocks } = await (await clientOf(roam, roam.owner, ferry, context, "asking")).read();
    assert.deepEqual(blocks.flatMap(({ ref, words }) => (ref.startsWith("fare") ? [words[""]] : [])), Array.from({ length: fares }, () => "1.40 euro"));
    say(when, `Exo found the fare in its own history and wrote "1.40 euro" on the surface; the turn took ${tookLast}`);
  };
  await lookedUp("now");
  for (let n = 0; n < 6; n += 1) await ask(`NEWWORDS more ${String(n)} ${"plan ".repeat(3_800)}`);
  const summed = asides.length;
  await host.root(async (ctx) => withTicks(await mainOf(ferry, ctx), "configure")?.compact({}, ctx), context);
  assert.ok(asides.length > summed, "the chat was not compacted");
  assert.doesNotMatch(JSON.stringify(asides), /OLDWORDS question|LEFTBEHIND|SUMMARYWORDS/);
  await lookedUp("after a compaction");

  const now = await shown(ferry);
  await first.stop();
  roam = await first.start();
  host = await roam.client(roam.owner, context);
  assert.deepEqual(await shown(ferry), now);
  assert.deepEqual(await listed(), listWas);
  await lookedUp("after a restart");

  const back = await command(0, "--back", "--pi", "default", "--only", "Home");
  say("\ntaken back for Home alone", back);
  assert.deepEqual([(await shown(homeNow.session)).former, (await shown(ferry)).former], [null, was.main]);
  assert.match(await command(0, chats, "--pi", "default", "--only", homeNow.session), /^Home .*: brought, /);

  await first.write({ "pi.json": backupInto(drive) });
  await caughtUp(roam, roam.owner, 4);
  await first.stop();
  machines.pop();
  await rename(drive, taken);
  const second = await machineAt(newHome, files);
  machines.push(second);
  roam = await second.start("restore", "--from", taken);
  host = await roam.client(roam.owner, context);
  assert.deepEqual(await shown(ferry), now);
  await lookedUp("after Pi Roam's backup and restore on an empty machine");
  await see(second, quiet, "restored", WIDE, "Where do we stay", "Book it");
  say("ok", "earlier-chat");
});
