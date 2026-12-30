// Ticket #680: the chat a surface had in BB stands above what was said since, as one chat, and Exo looks things up in it. Made-up chats, through the command's
// own steps, on Pi Roam's offline test server with the session's real worker; only the model is scripted, and keeps every request.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, ChordError, idOf, isChordError, PI_WORKSPACE, type SessionId, ThingsList, until, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { z } from "zod";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type Answer, type ModelRequest, type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { viewIn } from "../demo/view.ts";
import { EarlierChat, PART } from "../earlier-chat/contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { backAgain, bringChats, surfacesOf } from "../import-bb/bring.ts";
import { type BbChat, chatsIn } from "../import-bb/chats.ts";
import type { Connection } from "../import-bb/import.ts";
import { chatFolder, everyKind, longChat, sessionFile, shownKinds } from "./bb-chats.ts";
import { SAID_LETTERS } from "../exo-form.ts";
import { insert, plain } from "./every-kind.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { clientOf, opened } from "./support.ts";
import { startRoam } from "./support/roam-window.ts";

/** What Exo's search on its surface answers of what was said. */
const Said = z.object({ found: z.array(z.object({ entry: z.number().optional(), thread: z.string().optional(), blockGone: z.literal(true).optional(), who: z.string(), at: z.string(), words: z.string() })), some: z.literal(true).optional(), next: z.string().nullable() });

const folders: string[] = [];
const folderOf = (chats: Readonly<Record<string, string>>) => {
  const folder = mkdtempSync(join(tmpdir(), "bb-chats-"));
  folders.push(folder);
  chatFolder(folder, chats);
  return folder;
};
/** The chats of a folder, all read at once; why, of those that cannot be. */
const readIn = (folder: string) => {
  const { chats: listed, unlisted } = chatsIn(folder);
  const chats: (BbChat & { readonly thread: string })[] = [];
  const unreadable: { readonly thread: string; readonly why: string }[] = [];
  for (const { thread, read } of listed) try { chats.push({ thread, ...read() }); } catch (error) { unreadable.push({ thread, why: error instanceof Error ? error.message : "" }); }
  return { chats, unreadable, unlisted };
};
after(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });

/** A chat with one answer of 4 MB: letters of three bytes, quotes, and many calls. */
function wideChat(): string {
  const chat = sessionFile();
  chat.person("Pack the \u6f22 bag");
  const wide = "\u6f22".repeat(140_000);
  chat.exo(wide, ...Array.from({ length: 12 }, (_none, n) => ({ type: "toolCall", id: `c${String(n)}`, name: "write", arguments: { path: "a", content: `"\\${wide}` } })), { type: "toolCall", name: "nameless" });
  // Pi Roam's link writes these twice as long as JSON, which has them twice as long already.
  chat.step("c0", "write", `"\\`.repeat(99_000));
  return chat.text();
}

/** A chat with halves of letters, letters that end a text or a line elsewhere, and odd names in a call, as cut outputs of tools have them. */
function oddChat(): string {
  const chat = sessionFile();
  const odd = "half \ud83d and \ude00, end \0, line \u2028\u2029, \ufeff\uffff\u0085\r";
  chat.person(odd);
  const args = JSON.parse(`{"__proto__":{"a":1},"":-0,"2":1,"1":1e300,"toJSON":12345678901234567000,"in":{"__proto__":[]}}`) as Record<string, unknown>;
  chat.exo(odd, { type: "toolCall", id: odd, name: odd, arguments: { ...args, ["__proto__" as string]: 1, [odd]: odd } }, { type: "toolCall", id: "c2", name: "read", arguments: args }, { type: "toolCall", id: "c3", name: "read", arguments: "all" });
  chat.step(odd, odd, odd);
  chat.add({ type: "compaction", summary: odd });
  return chat.text();
}

void describe("What of a chat file comes", () => {
  void it("is what was said and done along the last branch, a press as its button's words; the rest is counted by kind", () => {
    const { chats: [chat], unreadable } = readIn(folderOf({ "trip-1": everyKind() }));
    assert.ok(chat);
    assert.deepEqual(unreadable, []);
    assert.deepEqual(chat.rows.map(({ who, text }) => [who, text]), [
      ["note", "The turns below came from BB. What did not come along: unfinished last line (1), on another branch (1), changes of the model (1), technical marks nobody saw (15), Exo's thoughts (1), notes to Exo that BB did not show (1), what a press sent to Exo beside its button's words (1), pictures (1)."],
      ["person", "Where do we stay in Lisbon?"],
      ["exo", ""],
      ["step", "TOOLWORDS Hotel Quirinale, 4 nights\n[A picture stood here in BB.]"],
      ["exo", "In the **Hotel Quirinale**, four nights. The door code is 7731."],
      ["summary", "SUMMARYWORDS They chose the Quirinale."],
      ["exo", "[OptChat report]\nTwo agents are done."],
      ["person", "Book it"],
      ["exo", "Booked."],
    ]);
    assert.deepEqual(chat.rows.slice(0, 1).map(({ at }) => new Date(at).toISOString()), ["2020-11-03T09:02:00.000Z"]);
    const { rows, left, branches, pictures } = chat.count;
    assert.deepEqual({ rows, left, branches, pictures }, {
      rows: { person: 2, exo: 4, step: 1, summary: 1, note: 1 }, branches: 2, pictures: 1,
      left: { "unfinished last line": 1, "on another branch": 1, model_change: 1, "part thinking": 1, "custom_message page-edits": 1, "technical marks nobody saw": 15, "what a press sent to Exo beside its button's words": 1 },
    });
  });

  void it("says in the chat what BB showed beside words, there where it stood, and brings a long result and a stopped answer as they were", () => {
    const { chats: [chat] } = readIn(folderOf({ shown: shownKinds() }));
    assert.ok(chat);
    const [top, ...rows] = chat.rows;
    assert.match(top?.text ?? "", /instructions to Exo \(1\), .*details of a tool's result \(1\), .*details of a report \(1\)/);
    const words = rows.flatMap((row) => (row.who === "step" || (row.who === "exo" && row.calls.length > 0) ? [] : [[row.who, row.text, ...("failed" in row ? [row.failed] : [])]]));
    assert.deepEqual(words, [
      ["person", "Draw the trip"],
      ["note", "Exo drew a page and edited pages 2 times.\nPage update failed: stale baseRevision 3"],
      ["exo", "There it is."],
      ["exo", "Half an ans", "[Stopped in BB.]"],
      ["exo", "", "overloaded"],
      ["exo", "[OptChat report]\nOne agent is done."],
      ["note", "Exo edited a page."],
    ]);
    assert.ok(rows.some((row) => row.who === "step" && row.text === "\u001b".repeat(51_000)));
    assert.equal(chat.count.left["end of a long text"], undefined);
  });

  void it("has a press's words cut as any other text; one whose message did not come next is counted", () => {
    const chat = sessionFile();
    const press = (label: string | undefined, line: string) => { chat.add({ type: "custom", customType: "exosurface-press", data: { label, line } }); };
    press("L".repeat(PART + 5_000), "Pressed long {}");
    chat.person("Pressed long {}");
    press("Never sent", "Pressed never {}");
    press("Not this", "Pressed this {}");
    chat.person("Something else");
    press(undefined, "Pressed bare {}");
    chat.person("Pressed bare {}");
    press(undefined, "Pressed last {}");
    const { chats: [found] } = readIn(folderOf({ pressed: chat.text() }));
    const [, long, other, bare, ...more] = found?.rows ?? [];
    assert.match(long?.text.slice(-80) ?? "", /^L+\n\[The rest of this text, \d+ letters, did not come from BB\.\]$/);
    assert.ok(Buffer.byteLength(JSON.stringify(long)) < PART + 1_000);
    assert.deepEqual([other?.text, bare?.text, more], ["Something else", "Pressed bare {}", []]);
    assert.deepEqual(found?.count.left, { "end of a long text": 1, "what a press sent to Exo beside its button's words": 1, "presses without their message": 3 });
  });

  void it("is nothing of a chat that is torn in the middle, a file by a link or from elsewhere, or a folder that others can open", () => {
    const [head = "", first = "", second = "", ...rest] = everyKind().split("\n");
    const folder = folderOf({ torn: [head, first, second.slice(0, 40), ...rest].join("\n"), gap: [head, first, ...rest].join("\n"), linked: everyKind(), older: everyKind().replace('"version":3', '"version":2') });
    renameSync(join(folder, "chat-2.jsonl"), join(folder, "real.jsonl"));
    symlinkSync(join(folder, "real.jsonl"), join(folder, "chat-2.jsonl"));
    const { chats, unreadable, unlisted } = readIn(folder);
    assert.deepEqual([chats, unreadable.map(({ thread }) => thread), unlisted], [[], ["torn", "gap", "linked", "older"], 1]);
    chmodSync(folder, 0o750);
    assert.throws(() => chatsIn(folder), /not private/);
  });

  void it("comes though a line stands there twice, a date has a fraction, or a row is larger than Pi Roam takes at once", () => {
    const [head = "", person = "", ...rest] = wideChat().split("\n");
    const text = [head, person.replace("Pack", "Twice"), person.replace(/"timestamp":(\d+)\}/, '"timestamp":$1.5}'), ...rest].join("\n");
    const { chats: [found], unreadable } = readIn(folderOf({ wide: text }));
    assert.ok(found);
    assert.deepEqual(unreadable, []);
    const [, asked, ...answers] = found.rows;
    assert.deepEqual([asked?.text, asked?.at], ["Pack the \u6f22 bag", Date.UTC(2020, 10, 3, 9, 1)]);
    assert.ok(found.rows.every((row) => Buffer.byteLength(JSON.stringify(row)) <= PART + 1_000));
    assert.equal(answers.flatMap((row) => (row.who === "exo" ? row.calls : [])).length, 12);
    assert.deepEqual(found.count.left, { "line with the id of a later one": 1, "call without a name": 1, "end of a long text": 13, "technical marks nobody saw": 4 });
  });

  void it("keeps every letter and every name in a call's arguments; arguments that are none are counted", () => {
    const { chats: [found] } = readIn(folderOf({ odd: oddChat() }));
    const file = oddChat().split("\n")[2] ?? "";
    const args = found?.rows.flatMap((row) => (row.who === "exo" ? row.calls.map((call) => JSON.stringify(call.args)) : [])) ?? [];
    assert.deepEqual([args.length, args[2]], [3, "{}"]);
    for (const one of args.slice(0, 2)) assert.ok(file.includes(`"arguments":${one}`), one);
    assert.match(args[1] ?? "", /"__proto__":\{"a":1\}/);
    assert.deepEqual(found?.count.left, { "arguments that are no object": 1, "technical marks nobody saw": 4 });
  });

  void it("is only counted with --count, in numbers without a word, a name or a path", () => {
    const folder = folderOf({ "thread-4711": everyKind(), "thread-4712": "TORNWORDS" });
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "import-bb/chats-command.ts", folder, "--count"], { cwd: join(import.meta.dirname, ".."), encoding: "utf8" });
    assert.deepEqual([status, stderr], [1, ""]);
    assert.match(stdout, /^chat 1: \d+ bytes; rows: person 2, exo 4, step 1, summary 1, note 1; left out: .*on another branch 1.*; 2 branches; 1 pictures, a line for each\n2 chats, 1 of them unreadable, \d+ bytes\n$/);
    assert.doesNotMatch(stdout, /471|WORDS|Lisbon|Quirinale|jsonl|bb-chats/);
  });
});

void describe("A chat brought from BB", () => {
  let model: ScriptedModel;
  let server: TestServer;
  let roam: Connection;
  let choice: ModelChoice;
  /** What Exo does next. */
  const next: Answer[] = [];
  /** What a helper of Exo's answers. */
  let helper: Script = () => ({ say: "" });
  /** The model's answer beside Exo's turns. */
  let aside: () => Answer | Promise<Answer> = () => ({ say: "SUMMEDUP" });
  /** Once Exo is given what a helper found. */
  const told = Promise.withResolvers<null>();
  /** What the model was asked beside Exo's turns: names, and sums of a chat. */
  const asides: ModelRequest[] = [];
  before(async () => {
    model = await scriptedModel((request) => {
      const { messages } = request;
      if (wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "" }).includes("HELPERTASK")) return helper(request);
      if (JSON.stringify(messages).includes("HELPERDONE")) told.resolve(null);
      return next.shift() ?? { say: "" };
    }, (request) => { asides.push(request); return aside(); });
    // Of the machine Pi runs on: it and its workers start with it, whatever zone this one is in.
    process.env["TZ"] = "America/Denver";
    server = await startRoam({ everything: true });
    const me = await owner(server, context);
    await startSession(server, me, model);
    roam = await server.client(me, context);
    const { list } = await roam.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompatibleKind.name, from: "" }, context);
    const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the scripted model", context))).rows;
    const provider = row && idOf(CompatibleKind, row);
    assert.ok(provider);
    choice = { provider, model: "scripted" as ModelId, thinking: "off" };
  });
  after(async () => { try { await server.close(context); } finally { await model.close(); } });

  /** A surface of the owner's with the place for BB's chat of `thread`. */
  const placed = async (thread: string): Promise<SessionId> => {
    const mine = await roam.get(MyHome, {}, context);
    const { session } = await mine.newSurface({ act: thread, model: choice }, context);
    assert.ok(session !== null);
    await mine.opened({ session }, context);
    await opened(roam, session, "a page");
    assert.deepEqual(await (await roam.get(EarlierChat, { session }, context)).place({ thread }, context), { thread, talked: false });
    return session;
  };
  const shown = async (session: SessionId) => (await roam.get(EarlierChat, { session }, context)).shown({}, context);
  /** A chat's newest 100 entries as Pi Roam keeps them, but for their numbers. By itself the session's own chat. */
  const entries = async (session: SessionId, conversation?: ConversationKey) => {
    const held = withTicks(await roam.get(AgentConversation, { session, conversation: conversation ?? (await shown(session)).main }, context), "read");
    const all = (await held?.entries({ limit: 100 }, context))?.items as { readonly id: number; readonly kind: string; readonly model?: readonly { readonly timestamp: number }[]; readonly data?: unknown; readonly head?: number }[];
    return all.toSorted((a, b) => a.id - b.id).map(({ kind, model: words, data, head }) => ({ kind, words, data, cuts: head !== undefined }));
  };
  /** An act's id is its words, as far as Pi Roam takes one. */
  const act = async (session: SessionId, text: string) => {
    const { request } = await roam.get(SurfaceActs, { session }, context);
    assert.deepEqual(await request({ cause: text.slice(0, 200), page: "a page", text, ref: null }, context), { ok: true });
  };
  const ended = async (session: SessionId, text: string) => {
    const { exo } = await roam.get(SurfaceReport, { session }, context);
    await until(exo, ({ working, causes }) => !working && causes.some(({ cause, ended: at }) => cause === text.slice(0, 200) && at !== undefined), within("Exo's answer", context));
  };
  /** The person asks on the surface; Exo does `does`, one after the other, and what it was told last. */
  const ask = async (session: SessionId, text: string, ...does: Answer[]): Promise<string> => {
    next.push(...does);
    await act(session, text);
    await ended(session, text);
    return wordsOf(model.requests.at(-1)?.messages.findLast(({ role }) => role === "tool") ?? { role: "" });
  };
  const bring = async (from: Connection, session: SessionId, chats: Readonly<Record<string, string>>) =>
    (await bringChats(from, chatsIn(folderOf(chats)).chats, await surfacesOf(roam, session)));
  /** What Pi Roam's lists show of the session, once they know which chat is its own: when it was last active, and its newest answer, by which it is unread or not. */
  const listing = async (session: SessionId) => {
    const { main } = await shown(session);
    const { activity } = await roam.get(Workspace, { workspace: session }, context);
    assert.ok(activity);
    const { touchedAt, attention, summary } = await until(activity, (now) => now.summary?.["main"] === main, within("the session's row", context));
    return { touchedAt, attention, answeredAt: summary?.["answeredAt"], run: summary?.["run"] };
  };
  const kinds = (outcomes: readonly { readonly kind: string }[]) => outcomes.map(({ kind }) => kind);
  /** A connection on which `before` runs ahead of each call of `name`; with its throw the run is over, as if it was stopped. */
  const watched = (name: string, before: () => Promise<void>): Connection => ({ ...roam, get: async (...asked: Parameters<Connection["get"]>) => {
    // Held members are frozen, so a proxy of them must stand on another object.
    const held = await roam.get(...asked);
    const seen = (of: object): object => new Proxy({}, { has: (_none, key) => key in of, get: (_none, key) => {
      const member: unknown = Reflect.get(of, key);
      return key !== name || typeof member !== "function" ? member : async (...args: unknown[]) => { await before(); return (member as (...args: unknown[]) => unknown)(...args); };
    } });
    return name in held ? seen(held) : held;
  } }) as Connection;
  const OLD = /came from BB|LEFTBEHIND|HIDDENWORDS|Quirinale|7731|Book it|SUMMARYWORDS|TOOLWORDS/;
  const LOOK = `const { hits, incomplete } = await tools.pi__context__tools__search({ query: "door code" }); const { entries } = await tools.pi__context__tools__read({ mode: "items", entries: hits.map(({ entry }) => entry), around: 1 }); return { hits: hits.length, incomplete, read: entries.map(({ text }) => text) };`;

  void it("stands above what was said since, in the surface's own chat, once; the name, the list and the former chat stay", async () => {
    const [session, other] = [await placed("trip-1"), await placed("trip-1b")];
    await ask(session, "NEWWORDS What do we pack?");
    await ask(other, "NEWWORDS Hello?");
    const [was, { main: former }, row] = [await entries(session), await shown(session), await listing(session)];
    const list = async () => until((await roam.get(MySurfaces, {}, context)).surfaces, (all) => all !== null, context);
    const [listed, asked] = [await list(), model.requests.length];
    const chats = chatsIn(folderOf({ "trip-1": everyKind(), nowhere: everyKind() })).chats;
    const [first, second] = await bringChats(roam, chats, await surfacesOf(roam));
    assert.ok(first?.kind === "brought");
    const { digest, ...checked } = first.checked;
    assert.equal(digest, chats[0]?.read().digest);
    assert.deepEqual(checked, { rows: { person: 2, exo: 4, step: 1, summary: 1, note: 1 }, first: Date.UTC(2020, 10, 3, 9, 2), last: Date.UTC(2020, 10, 3, 9, 12), said: was.length - 1, copied: was.length - 1, more: 0, rest: { shown: true, former: true } });
    assert.deepEqual(second, { thread: "nowhere", kind: "placeless" });
    const now = await entries(session);
    assert.deepEqual(now.map(({ kind }) => kind).slice(1, 11), ["exosurface.surfaces.brought-note", "pi.harness.input", "pi.assistant", "pi.tool-result", "pi.assistant", "pi.compaction", "pi.assistant", "pi.harness.input", "pi.assistant", "exosurface.surfaces.brought-cut"]);
    assert.deepEqual(now.slice(1, 11).map(({ cuts }) => cuts).indexOf(true), 9);
    assert.deepEqual(now.slice(11), was.filter(({ kind }) => !kind.endsWith("earlier-chat")));
    assert.deepEqual(kinds(await bringChats(roam, chats, await surfacesOf(roam))), ["here", "placeless"]);
    assert.deepEqual([await entries(session), await entries(session, former), await list(), model.requests.length], [now, was, listed, asked]);
    assert.deepEqual(await listing(session), row);
  });

  void it("is in no request to the model; Exo finds it with Pi Roam's own history, also after a restart", async () => {
    const session = await placed("trip-2");
    const from = model.requests.length;
    await ask(session, "NEWWORDS one");
    await bring(roam, session, { "trip-2": everyKind() });
    await ask(session, "NEWWORDS two");
    assert.doesNotMatch(JSON.stringify(model.requests.slice(from)), OLD);
    const last = model.requests.at(-1)?.messages.map(wordsOf).join("\n") ?? "";
    assert.match(last, /Older turns of this conversation[^]*NEWWORDS one[^]*NEWWORDS two/);
    const found = async (text: string) => {
      // The index is filled just after a chat came.
      for (let time = 0; ; time += 1) {
        const told = await ask(session, `${text} ${String(time)}`, { run: LOOK }, { say: "" });
        if (!told.includes('"incomplete":true')) return told;
      }
    };
    assert.match(await found("The code?"), /"hits":1[^]*door code is 7731/);
    server = await server.restart(context);
    roam = await server.client(await owner(server, context), context);
    await opened(roam, session, "a page");
    assert.match(await found("Again?"), /"hits":1[^]*door code is 7731/);
  });

  void it("that stops in the middle, of the old turns or of the copies, is seen by nobody, and the next run ends it with each turn once", async () => {
    const session = await placed("long");
    await ask(session, "NEWWORDS here");
    const { main } = await shown(session);
    const chats = { long: longChat(1_600) };
    for (const [name, at] of [["bring", 2], ["follow", 1], ["setMain", 1]] as const) {
      let calls = 0;
      const [outcome] = await bring(watched(name, () => ((calls += 1) === at ? Promise.reject(new Error("the run was stopped")) : Promise.resolve())), session, chats);
      assert.deepEqual([outcome?.kind === "failed" && outcome.why, await shown(session)], ["the run was stopped", { main, former: null }], name);
    }
    await ask(session, "NEWWORDS meanwhile");
    const [outcome] = await bring(roam, session, chats);
    assert.ok(outcome?.kind === "brought");
    const { rows, said, copied, more } = outcome.checked;
    assert.deepEqual([rows, more, said === copied], [{ person: 400, exo: 800, step: 400, summary: 0, note: 1 }, 0, true]);
    // One conversation was begun, and taken up each time.
    assert.equal((await shown(session)).former, main);
    assert.match(JSON.stringify((await entries(session)).slice(-20)), /meanwhile/);
  });

  void it("waits for Exo's rest: with a turn under way nothing changes, and what is said just at the change is taken along", async () => {
    const session = await placed("trip-5");
    const chats = { "trip-5": everyKind() };
    const { main } = await shown(session);
    const go = model.hold();
    await act(session, "NEWWORDS under way");
    await act(session, "NEWWORDS waiting");
    try {
      assert.deepEqual(kinds(await bring(roam, session, chats)), ["busy"]);
      assert.deepEqual(await shown(session), { main, former: null });
    } finally { go(); }
    await ended(session, "NEWWORDS waiting");
    let isLate = true;
    const late = watched("setMain", async () => { if (isLate) { isLate = false; await ask(session, "NEWWORDS at the last moment"); } });
    assert.deepEqual(kinds(await bring(late, session, chats)), ["brought"]);
    assert.equal((await shown(session)).former, main);
    const said = JSON.stringify(await entries(session));
    for (const words of ["under way", "waiting", "at the last moment"]) assert.ok(said.includes(`NEWWORDS ${words}`), words);
    await ask(session, "NEWWORDS after");
    assert.match(JSON.stringify(model.requests.at(-1)), /under way[^]*waiting[^]*at the last moment[^]*after/);
  });

  void it("is taken back, for one surface alone, and comes again with what was said meanwhile", async () => {
    const session = await placed("trip-6");
    await ask(session, "NEWWORDS before");
    const [was, { main }] = [await entries(session), await shown(session)];
    await bring(roam, session, { "trip-6": everyKind() });
    await ask(session, "NEWWORDS in the new one");
    const [back] = await backAgain(roam, await surfacesOf(roam, session));
    assert.ok(back?.kind === "back" && back.said > 0);
    assert.deepEqual([await shown(session), await entries(session)], [{ main, former: null }, was]);
    assert.deepEqual(kinds(await backAgain(roam, await surfacesOf(roam, session))), ["none"]);
    await ask(session, "NEWWORDS in the former one");
    assert.deepEqual(kinds(await bring(roam, session, { "trip-6": everyKind() })), ["brought"]);
    assert.match(JSON.stringify(await entries(session)), /7731[^]*NEWWORDS before[^]*in the former one/);
  });

  void it("goes into the Home, and into a surface where nothing was said, which keep their names and start nothing", async () => {
    const home = await (await roam.get(MyHome, {}, context)).open({}, context);
    assert.ok(home.kind === "open");
    await opened(roam, home.session, "a page");
    await (await roam.get(EarlierChat, { session: home.session }, context)).place({ thread: "Home" }, context);
    const quiet = await placed("quiet");
    const row = await listing(quiet);
    const list = async () => until((await roam.get(MySurfaces, {}, context)).surfaces, (all) => all !== null, context);
    const [listed, asked] = [await list(), model.requests.length];
    const outcomes = await bringChats(roam, chatsIn(folderOf({ Home: everyKind(), quiet: everyKind() })).chats, [...(await surfacesOf(roam, "Home")), ...(await surfacesOf(roam, quiet))]);
    assert.deepEqual(outcomes.map((one) => [one.kind, "at" in one && one.at]), [["brought", 0], ["brought", (listed ?? []).findIndex(({ session }) => session === quiet) + 1]]);
    assert.deepEqual([await listing(quiet), await list(), model.requests.length], [row, listed, asked]);
    await ask(quiet, "NEWWORDS first here");
    assert.equal(model.requests.length, asked + 1);
    assert.doesNotMatch(JSON.stringify([asides, model.requests.at(-1)]), OLD);
  });

  void it("is no turn of Exo's here: the first request marks nothing of what the import wrote, the next what a person changed since", async () => {
    const session = await placed("marks");
    // The import writes as the owner (import-bb/import.ts), after all that was said in BB.
    const mine = await clientOf(server, await owner(server, context), session);
    assert.ok((await mine.act(insert("trip", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Trip" }), insert("hotel", plain, { "": "Quirinale" }))).ok);
    assert.deepEqual(kinds(await bring(roam, session, { marks: everyKind() })), ["brought"]);
    const marked = () => (viewIn(model.requests.at(-1)?.view ?? "")?.index as { readonly ref: string; readonly changed?: object }[]).map(({ ref, changed }) => [ref, changed !== undefined]);
    await ask(session, "NEWWORDS What stands here?");
    assert.deepEqual(marked(), [["trip", false]]);
    assert.ok((await mine.act({ do: "text", ref: "hotel", old: "Quirinale", new: "Another" })).ok);
    await ask(session, "NEWWORDS And now?");
    assert.deepEqual(marked(), [["trip", true]]);
  });

  void it("holds with a chat that was compacted or asked again before, and with a compaction after", async () => {
    const session = await placed("trip-7");
    const compact = async () => {
      const held = withTicks(await roam.get(AgentConversation, { session, conversation: (await shown(session)).main }, context), "configure");
      await held?.compact({}, context);
    };
    await ask(session, "NEWWORDS early");
    await ask(session, `NEWWORDS long ${"plan ".repeat(25_000)}`);
    await compact();
    const was = (await entries(session)).filter(({ kind }) => !kind.endsWith("earlier-chat"));
    assert.ok(was.some(({ kind, cuts }) => kind === "pi.compaction" && cuts));
    // A comment whose turn broke, asked again: the model gets a note in the first one's stead.
    assert.ok((await (await clientOf(server, await owner(server, context), session, context, "a page")).act(insert("trip", plain, { "": "A trip" }))).ok);
    const { comment } = await roam.get(SurfaceActs, { session }, context);
    const { exo } = await roam.get(SurfaceReport, { session }, context);
    const said = { page: "a page", message: "m1", text: "NEWWORDS big enough?" };
    next.push({ refuse: "made up" });
    assert.deepEqual(await comment({ ...said, cause: "breaks", on: { block: "trip", thread: "t1" } }, context), { ok: true });
    await until(exo, ({ working, causes }) => !working && causes.some(({ cause, state }) => cause === "breaks" && typeof state === "object"), within("the failure", context));
    assert.deepEqual(await comment({ ...said, cause: "again", on: { thread: "t1" } }, context), { ok: true });
    await ended(session, "again");
    await ask(session, "NEWWORDS before");
    const before = model.requests.at(-1)?.messages.map(wordsOf);
    assert.ok(before);
    assert.equal(before.join().split("big enough?").length, 2);
    assert.deepEqual(kinds(await bring(roam, session, { "trip-7": everyKind() })), ["brought"]);
    await ask(session, "NEWWORDS after");
    // The model gets just what it got, and the new turn: the note stands before the summary, where the request does not reach.
    assert.deepEqual(model.requests.at(-1)?.messages.map(wordsOf).slice(0, before.length), before);
    await ask(session, `NEWWORDS longer ${"plan ".repeat(25_000)}`);
    const { length } = asides;
    await compact();
    await ask(session, "NEWWORDS last");
    assert.match(JSON.stringify(model.requests.at(-1)), /SUMMEDUP/);
    assert.ok(asides.length > length);
    assert.doesNotMatch(JSON.stringify([asides, model.requests.at(-1)]), OLD);
    assert.match(await ask(session, "The code?", { run: LOOK }, { say: "" }), /door code is 7731/);
  });

  /** What Exo's own search on its surface finds of what was said, of each of `words` in one turn. */
  const saidWith = async (session: SessionId, ...words: readonly { readonly words: string; readonly after?: string | undefined }[]) => {
    const run = `const all = []; for (const asked of ${JSON.stringify(words)}) all.push((await tools.${TOOLS}__search(asked)).said); return JSON.stringify(all);`;
    const told = await ask(session, `Look ${randomUUID()}`, { run }, { say: "" });
    return z.array(Said).parse(JSON.parse(told.slice(told.indexOf("["))));
  };
  const turns = ({ found }: z.output<typeof Said>) => found.map(({ who, words }) => [who, words]);

  void it("and what was said on the surface are found by Exo's own search there, dated, once the context has neither and the surface no line of it", async () => {
    const session = await placed("looked-1");
    const me = await owner(server, context);
    const page = await clientOf(server, me, session, context, "a page");
    assert.ok((await page.act(insert("supper", plain, { "": "Supper" }))).ok);
    const from = Date.now();
    await ask(session, "The spare key hangs behind the blue barrel.");
    const { comment } = await roam.get(SurfaceActs, { session }, context);
    // It breaks, and the person asks it again.
    next.push({ refuse: "made up" });
    const said = { page: "a page", message: "m1", text: "Grandma cannot eat walnuts." };
    assert.deepEqual(await comment({ ...said, cause: "nuts", on: { block: "supper", thread: "nuts" } }, context), { ok: true });
    await until((await roam.get(SurfaceReport, { session }, context)).exo, ({ working, causes }) => !working && causes.some(({ cause, state }) => cause === "nuts" && typeof state === "object"), within("the failure", context));
    assert.deepEqual(await comment({ ...said, cause: "nuts again", on: { thread: "nuts" } }, context), { ok: true });
    await ended(session, "nuts again");
    assert.ok((await page.act({ do: "remove", ref: "supper" })).ok);
    await bring(roam, session, { "looked-1": everyKind() });
    await ask(session, `Long ${"plan ".repeat(25_000)}`);
    await withTicks(await roam.get(AgentConversation, { session, conversation: (await shown(session)).main }, context), "configure")?.compact({}, context);
    await ask(session, "Go on.");
    assert.doesNotMatch(JSON.stringify(model.requests.at(-1)), /barrel|walnuts|7731/);

    const ours = ["sectionsLeft", "surface-start", "TOOLWORDS", "HIDDENWORDS", "SUMMARYWORDS", "asked-again"];
    const all = await saidWith(session, ...["KEY barrel", "walnuts", "door code", "lisbon stay", "barrel marmalade", "plan barrel key", ...ours].map((words) => ({ words })));
    const [key, nuts, code, stay, some, more, ...none] = all;
    assert.ok(key && nuts && code && stay && some && more);
    assert.deepEqual(turns(key), [[me.name, "The spare key hangs behind the blue barrel."]]);
    const at = Date.parse(key.found[0]?.at.slice(4) ?? "");
    assert.ok(at >= from - 60_000 && at <= Date.now(), key.found[0]?.at);
    assert.deepEqual(turns(nuts), [[me.name, "Grandma cannot eat walnuts."]], "once, though it was asked twice");
    assert.deepEqual(code.found.map(({ who, at: when, words }) => [who, when, words]), [["Exo", "Tue 2020-11-03 02:06 -07:00", "In the **Hotel Quirinale**, four nights. The door code is 7731."]]);
    assert.deepEqual(turns(stay), [[me.name, "Where do we stay in Lisbon?"]]);
    // No turn has both words: those that have one, and it says so.
    assert.deepEqual([some.some, turns(some)], [true, turns(key)]);
    assert.deepEqual([more.some, turns(more)], [true, turns(key)], "an older turn with two of the words, not a newer one with one");
    assert.deepEqual(none.map(turns), ours.map(() => []), "neither the plugin's data behind the words nor what only a tool, a note or a summary says");
    // What is asked now is not what was said before.
    next.push({ run: `return JSON.stringify([(await tools.${TOOLS}__search({ words: "zebra" })).said]);` }, { say: "" });
    assert.match(await ask(session, "Where is the zebra?"), /"found\W+\[\]/);
  });

  /** A script of Exo's own tools on its surface. */
  const own = (script: string): Answer => ({ run: script.replaceAll("own.", `tools.${TOOLS}__`) });

  void it("is found with what Exo wrote in comments and replies, each once and none that was refused or taken back; a finished change is nobody's words", async () => {
    const session = await placed("looked-4");
    const me = await owner(server, context);
    const page = await clientOf(server, me, session, context, "a page");
    assert.ok((await page.act(insert("trip", plain, { "": "A trip" }), insert("food", plain, { "": "Food" }))).ok);
    const { comment, look } = await roam.get(SurfaceActs, { session }, context);
    next.push(own(`await own.reply({ thread: "ferry", text: "OWNWORDS The ferry leaves at nine." }); await own.reply({ thread: "nowhere", text: "OWNWORDS refused" }).catch(() => null); await own.comment({ ref: "nowhere", text: "OWNWORDS refused" }).catch(() => null);`), { say: "" });
    assert.deepEqual(await comment({ page: "a page", cause: "ferry", message: "m1", text: "OWNWORDS when does the ferry to \u0130stanbul leave?", on: { block: "trip", thread: "ferry" } }, context), { ok: true });
    await ended(session, "ferry");
    await ask(session, "What about food?", own(`await own.comment({ ref: "food", text: "OWNWORDS Take bread." });`), { say: "" });
    await ask(session, "And drink?", own(`const { revision } = await own.read({}); await own.change({ revision, edits: [{ ref: "trip", old: "A trip", new: "The trip" }] }); await own.comment({ ref: "trip", text: "OWNWORDS taken back" });`), { say: "" });
    const { exo } = await roam.get(SurfaceReport, { session }, context);
    await until(exo, ({ working }) => !working, context);
    const { rounds, blocks, comments } = await page.round();
    const isThere = async () => { const [said] = await saidWith(session, { words: "OWNWORDS taken back" }); return said?.some !== true && said?.found.length === 1; };
    assert.ok((await page.operate("taken", { do: "undo", rounds, refs: blocks.map(({ ref }) => ref), comments: comments.map(({ id }) => id) })).ok);
    assert.equal(await isThere(), false);
    assert.ok((await page.operate("put again", { do: "undo", operation: "taken" })).ok);
    assert.equal(await isThere(), true, "there again with the rest of what Exo did");
    assert.ok((await page.operate("taken again", { do: "undo", rounds, refs: blocks.map(({ ref }) => ref), comments: comments.map(({ id }) => id) })).ok);
    assert.ok((await page.act({ do: "remove", ref: "food" }, { do: "text", ref: "trip", old: "trip", new: "FINISHEDWORDS" })).ok);
    const { revision } = await page.read();
    assert.deepEqual(await look({ cause: "done", page: "a page", at: revision, finished: ["trip"] }, context), { ok: true });
    await ended(session, "done");

    const [said, city, finished] = await saidWith(session, { words: "ownwords" }, { words: "ownwords FERRY \u0130stanbul" }, { words: "FINISHEDWORDS" });
    assert.deepEqual(said?.found.map(({ who, words, thread, blockGone }) => [who, words, thread !== undefined, blockGone]), [
      ["Exo", "OWNWORDS Take bread.", true, true],
      ["Exo", "OWNWORDS The ferry leaves at nine.", true, undefined],
      [me.name, "OWNWORDS when does the ferry to \u0130stanbul leave?", false, undefined],
    ]);
    assert.deepEqual([city?.some, city && turns(city), finished?.found], [undefined, [[me.name, "OWNWORDS when does the ferry to \u0130stanbul leave?"]], []]);
  });

  void it("goes on over turns and comments together: each once, by time, also of one moment, and none that came in between", async () => {
    const session = await placed("looked-5");
    assert.ok((await (await clientOf(server, await owner(server, context), session, context, "a page")).act(insert("trip", plain, { "": "A trip" }))).ok);
    await ask(session, "Write them", own(`for (let n = 0; n < 40; n += 1) await own.comment({ ref: "trip", text: "BOTHWORDS comment " + n });`), { say: "" });
    const chat = sessionFile();
    // A turn at the very time of each comment.
    const { messages } = await roam.get(SurfaceThreads, { session }, context);
    for (const [n, { at }] of (await until(messages, ({ length }) => length === 40, context)).entries()) chat.add({ type: "message", message: { role: "user", content: [{ type: "text", text: `BOTHWORDS turn ${String(n)}` }], timestamp: at } });
    await bring(roam, session, { "looked-5": chat.text() });
    // Each part in a turn of its own, in which Exo writes one more before it looks.
    const parts: z.output<typeof Said>[] = [];
    for (let after: string | undefined; parts.length < 9;) {
      const told = await ask(session, `Part ${String(parts.length)}`, own(`await own.comment({ ref: "trip", text: "BOTHWORDS late" }); return JSON.stringify((await own.search(${JSON.stringify({ words: "BOTHWORDS", after })})).said);`), { say: "" });
      const part = Said.parse(JSON.parse(told.slice(told.indexOf("{"))));
      parts.push(part);
      if (part.next === null) break;
      after = part.next;
    }
    const all = parts.flatMap(({ found }) => found);
    assert.ok(parts.length > 1 && parts.every((part) => JSON.stringify(part.found).length <= SAID_LETTERS), parts.map((part) => JSON.stringify(part.found).length).join());
    assert.deepEqual(all.map(({ words }) => words), Array.from({ length: 40 }, (_, n) => [`BOTHWORDS turn ${String(39 - n)}`, `BOTHWORDS comment ${String(39 - n)}`]).flat());
  });

  void it("is not gone on with in another search, nor in another kind of read", async () => {
    const session = await placed("looked-6");
    await ask(session, "Hello?");
    await bring(roam, session, { "looked-6": longChat(280) });
    const told = await ask(session, "Go on wrongly", own(`const why = async (of) => { try { return JSON.stringify(await of()); } catch (error) { return error.message; } };
const { said: { next } } = await own.search({ words: "OLDWORDS question" });
return JSON.stringify([await why(() => own.search({ words: "OLDWORDS answer", after: next })), await why(() => own.read({ after: next })), await why(() => own.search({ words: "OLDWORDS question", after: "said" })), await why(() => own.search({ words: "OLDWORDS question", after: next }))]);`), { say: "" });
    const [other, read, torn, same] = z.array(z.string()).parse(JSON.parse(told.slice(told.indexOf("["))));
    for (const refused of [other, read, torn]) assert.match(refused ?? "", /This `after` belongs to another read\. Read again without `after`\./);
    assert.match(same ?? "", /OLDWORDS question/);
  });

  void it("is dated by the clock of the machine Pi runs on, an evening on its own day, each time with the offset of then", async () => {
    const chat = sessionFile();
    // In UTC the evening is the next day. Then an hour before and after summer time begins, and the same hour twice as it ends.
    for (const time of ["2026-07-09T00:30Z", "2026-03-08T08:30Z", "2026-03-08T09:30Z", "2026-11-01T07:30Z", "2026-11-01T08:30Z"])
      chat.add({ type: "message", message: { role: "user", content: [{ type: "text", text: `CLOCKWORDS ${time}` }], timestamp: Date.parse(time) } });
    const session = await placed("looked-3");
    await bring(roam, session, { "looked-3": chat.text() });
    const [said] = await saidWith(session, { words: "CLOCKWORDS" });
    assert.deepEqual(said?.found.map(({ words, at }) => [words.slice(11), at]).toReversed(), [
      ["2026-03-08T08:30Z", "Sun 2026-03-08 01:30 -07:00"],
      ["2026-03-08T09:30Z", "Sun 2026-03-08 03:30 -06:00"],
      ["2026-07-09T00:30Z", "Wed 2026-07-08 18:30 -06:00"],
      ["2026-11-01T07:30Z", "Sun 2026-11-01 01:30 -06:00"],
      ["2026-11-01T08:30Z", "Sun 2026-11-01 01:30 -07:00"],
    ]);
  });

  void it("is found a part at a time, the newest first, each turn once", async () => {
    const session = await placed("looked-2");
    await ask(session, "Hello?");
    await bring(roam, session, { "looked-2": longChat(280) });
    const all: number[] = [];
    let [parts, after]: [number, string | undefined] = [0, undefined];
    do {
      const [part] = await saidWith(session, { words: "OLDWORDS question marmalade", after });
      assert.ok(part);
      const { found, next: on } = part;
      all.push(...found.map(({ entry = 0 }) => entry));
      assert.equal(part.some, true, "each part says that no turn has all the words");
      [parts, after] = [parts + 1, on ?? undefined];
    } while (after !== undefined && parts < 9);
    assert.ok(parts > 2, String(parts));
    assert.deepEqual([all.length, all], [70, [...new Set(all)].toSorted((a, b) => b - a)]);
  });

  void it("that a run left just after the change, with something said in the former chat, is put right by the next; said in both, it is told", async () => {
    const session = await placed("trip-8");
    await ask(session, "NEWWORDS before");
    const { main } = await shown(session);
    const chats = { "trip-8": everyKind() };
    /** Stops at the look after the change, just before which the person says `words` in the chat of then. */
    const stopped = async (words: string) => {
      let changed = false;
      const late = watched("setMain", async () => { await ask(session, words); changed = true; });
      const from = { ...late, get: async (...asked: Parameters<Connection["get"]>) => {
        const held = await late.get(...asked);
        return "check" in held ? new Proxy({}, { has: (_none, key) => key in held, get: (_none, key) => (key === "check" && changed ? () => Promise.reject(new Error("the run was stopped")) : Reflect.get(held, key) as unknown) }) : held;
      } } as Connection;
      assert.deepEqual(kinds(await bring(from, session, chats)), ["failed"]);
      assert.equal((await shown(session)).former, main);
    };
    await stopped("NEWWORDS unheard");
    assert.deepEqual(kinds(await bring(roam, session, chats)), ["brought"]);
    assert.match(JSON.stringify(await entries(session)), /7731[^]*NEWWORDS before[^]*NEWWORDS unheard/);
    assert.deepEqual(kinds(await bring(roam, session, chats)), ["here"]);
    await backAgain(roam, await surfacesOf(roam, session));
    await stopped("NEWWORDS in the former one");
    await ask(session, "NEWWORDS in the new one");
    const [both] = await bring(roam, session, chats);
    assert.match(both?.kind === "failed" ? both.why : "", /while BB's record was added/);
  });

  void it("comes with a row that is larger than Pi Roam takes at once, and with odd letters", async () => {
    const session = await placed("trip-12");
    const [outcome] = await bring(roam, session, { "trip-12": wideChat() });
    assert.ok(outcome?.kind === "brought");
    assert.ok(outcome.checked.rows.exo > 1);
    const odd = await placed("trip-13");
    assert.deepEqual(kinds(await bring(roam, odd, { "trip-13": oddChat() })), ["brought"]);
  });

  void it("is compared word for word before it is shown", async () => {
    const session = await placed("trip-9");
    const before = await shown(session);
    const { chats: [chat] } = chatsIn(folderOf({ "trip-9": everyKind() }));
    assert.ok(chat);
    const { thread } = chat;
    const { digest, rows } = chat.read();
    // What Pi Roam says of an error may hold anything: its code alone is told.
    const [failed] = await bringChats(watched("bring", () => Promise.reject(new ChordError({ code: "invalid", reason: "args", message: "SECRETWORDS" }))), [chat], await surfacesOf(roam, session));
    assert.equal(failed?.kind === "failed" && failed.why, "Pi Roam did not do it (invalid, args)");
    const own = await roam.get(EarlierChat, { session }, context);
    const call = { who: "exo", at: 1, text: "", calls: [{ id: "c", name: "read", args: "3" as never }] } as const;
    await assert.rejects(own.bring({ thread, digest, from: 0, total: rows.length, rows: [{ ...call, calls: [...call.calls] }] }, context), (error) => isChordError(error, "invalid"));
    // As if a run had stopped after its first part.
    await own.bring({ thread, digest, from: 0, total: rows.length, rows: rows.slice(0, 5).map((row) => ({ ...row, text: row.text.replace("7731", "7732") })) }, context);
    const [outcome] = await bringChats(roam, [chat], await surfacesOf(roam, session));
    assert.match(outcome?.kind === "failed" ? outcome.why : "", /not what the file has/);
    assert.deepEqual(await shown(session), before);
    // What it left is not taken up again.
    const [anew] = await bringChats(roam, [chat], await surfacesOf(roam, session));
    assert.ok(anew?.kind === "brought");
    assert.equal(anew.spoiled, 1);
    assert.match(JSON.stringify(await entries(session)), /7731/);
  });

  void it("is begun anew once when it does not read back as the file has it, and then given up, until it is asked for anew", async () => {
    const session = await placed("trip-14");
    const before = await shown(session);
    const { chats: [chat] } = chatsIn(folderOf({ "trip-14": everyKind() }));
    assert.ok(chat);
    const { digest, rows } = chat.read();
    const { bring: part } = await roam.get(EarlierChat, { session }, context);
    // As if a run had stopped after its first part, and that had gone wrong.
    const wrong = () => part({ thread: chat.thread, digest, from: 0, total: rows.length, rows: rows.slice(0, 5).map((row) => ({ ...row, text: `${row.text} wrong` })) }, context);
    const run = async (anew = false) => {
      const [outcome] = await bringChats(roam, [chat], await surfacesOf(roam, session), anew);
      return outcome?.kind === "failed" ? outcome.why : outcome?.kind;
    };
    assert.deepEqual(await wrong(), { rows: 5, spoiled: 0 });
    assert.match(await run() ?? "", /the next run begins anew/);
    assert.deepEqual(await wrong(), { rows: 5, spoiled: 1 });
    assert.deepEqual([await run(), await run()], ["given up", "given up"]);
    assert.deepEqual([await wrong(), await shown(session)], [{ rows: 0, spoiled: 2 }, before]);
    // Nothing goes wrong this time.
    assert.equal(await run(true), "brought");
    assert.match(JSON.stringify(await entries(session)), /7731/);
  });

  for (const [what, isNew] of [["stays shown when it is at work itself just after the change", true], ["makes room again for the former chat when that one is at work just after the change", false]] as const)
    void it(what, async () => {
      const session = await placed(what.slice(0, 20));
      await ask(session, "NEWWORDS early");
      await ask(session, `NEWWORDS long ${"plan ".repeat(25_000)}`);
      const { main } = await shown(session);
      const [begun, sum] = [Promise.withResolvers<null>(), Promise.withResolvers<Answer>()];
      let summed: Promise<unknown> = Promise.resolve();
      let isChanged = false;
      const before = asides.length;
      const late = watched("setMain", () => { isChanged = true; return Promise.resolve(); });
      // Just before the look after the change a sum of that chat begins: it is at work, and no entry says so. A message that waits there looks the same.
      const works = async () => {
        if (!isChanged) return;
        isChanged = false;
        if (asides.length > before) return;
        aside = () => { begun.resolve(null); return sum.promise; };
        const chat = withTicks(await roam.get(AgentConversation, { session, conversation: isNew ? (await shown(session)).main : main }, context), "configure");
        summed = Promise.resolve(chat?.compact({}, context));
        await begun.promise;
      };
      const from = { ...late, get: async (...asked: Parameters<Connection["get"]>) => {
        const held = await late.get(...asked);
        return "check" in held ? new Proxy({}, { has: (_none, key) => key in held, get: (_none, key) => (key === "check" ? async (...args: unknown[]) => { await works(); return (Reflect.get(held, key) as (...args: unknown[]) => unknown)(...args); } : Reflect.get(held, key) as unknown) }) : held;
      } } as Connection;
      try {
        assert.deepEqual(kinds(await bring(from, session, { [what.slice(0, 20)]: everyKind() })), [isNew ? "brought" : "busy"]);
        assert.equal((await shown(session)).former, isNew ? main : null);
      } finally {
        sum.resolve({ say: "SUMMEDUP" });
        aside = () => ({ say: "SUMMEDUP" });
      }
      await summed;
      await ask(session, "NEWWORDS then");
      assert.match(JSON.stringify(await entries(session)), /NEWWORDS then/);
    });

  void it("is brought, copied and read back only by who may also choose the surface's chat", async () => {
    const session = await placed("trip-10");
    const guest = await person(server, { name: "Pat", in: [] }, context);
    const place = withTicks(await roam.get(Workspace, { workspace: session }, context), "share");
    await place?.setRole({ party: { kind: "person", person: guest.person }, role: "participant" }, context);
    const theirs = await (await server.client(guest, context)).get(EarlierChat, { session }, context);
    const { chats: [chat] } = readIn(folderOf({ "trip-10": everyKind() }));
    assert.ok(chat);
    const { thread, digest, rows } = chat;
    const { main } = await theirs.shown({}, context);
    for (const refused of [
      () => theirs.bring({ thread, digest, from: 0, total: rows.length, rows: [...rows] }, context),
      () => theirs.follow({ thread, digest }, context),
      () => theirs.check({ conversation: main, main }, context),
    ]) await assert.rejects(refused(), (error) => isChordError(error, "forbidden"));
    assert.equal((await theirs.look({}, context)).thread, thread);
  });

  void it("waits for a person's answer to Exo; a helper at work then tells the chat that is shown, and one made of it gets no old word", async () => {
    const session = await placed("trip-11");
    const chats = { "trip-11": everyKind() };
    const asked = await ask(session, "NEWWORDS ask me", { run: `return await tools.pi__things__workspace__ask({ question: "Which day?" });` }, { say: "" });
    const { request } = z.object({ request: z.string() }).parse(JSON.parse(/\{.*\}/s.exec(asked)?.[0] ?? ""));
    assert.deepEqual(kinds(await bring(roam, session, chats)), ["busy"]);
    await ask(session, "NEWWORDS never mind", { run: `return await tools.pi__things__workspace__withdraw({ request: ${JSON.stringify(request)} });` }, { say: "" });
    const spawn = (how: object) => ({ run: `return await tools.pi__subagents__tools__spawn(${JSON.stringify({ task: "HELPERTASK", ...how })});` });
    const [begun, found] = [Promise.withResolvers<null>(), Promise.withResolvers<Answer>()];
    helper = () => { begun.resolve(null); return found.promise; };
    await ask(session, "NEWWORDS send a helper", spawn({ name: "first" }), { say: "" });
    await begun.promise;
    assert.deepEqual(kinds(await bring(roam, session, chats)), ["brought"]);
    found.resolve({ say: "HELPERDONE" });
    await told.promise;
    const { former } = await shown(session);
    assert.match(JSON.stringify(await entries(session)), /HELPERDONE/);
    assert.ok(former);
    assert.doesNotMatch(JSON.stringify(await entries(session, former)), /HELPERDONE/);
    const forked = Promise.withResolvers<string>();
    helper = (request) => { forked.resolve(JSON.stringify(request)); return { say: "" }; };
    await ask(session, "NEWWORDS send one like you", spawn({ name: "second", context: "fork" }), { say: "" });
    assert.match(await forked.promise, /Older turns of this conversation[^]*NEWWORDS never mind/);
    assert.doesNotMatch(await forked.promise, OLD);
  });
});
