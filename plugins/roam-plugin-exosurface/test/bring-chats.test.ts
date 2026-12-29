// Ticket #680: the chat a surface had in BB stands above what was said since, as one chat, and Exo looks things up in it. Made-up chats, through the command's
// own steps, on Pi Roam's offline test server with the session's real worker; only the model is scripted, and keeps every request.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, type SessionId, ThingsList, until, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { type Answer, type ModelRequest, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { backAgain, bringChats, surfacesOf } from "../import-bb/bring.ts";
import { chatsIn } from "../import-bb/chats.ts";
import type { Connection } from "../import-bb/import.ts";
import { chatFolder, everyKind, longChat } from "./bb-chats.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, opened } from "./support.ts";
import { startRoam } from "./support/roam-window.ts";

const folders: string[] = [];
const folderOf = (chats: Readonly<Record<string, string>>) => {
  const folder = mkdtempSync(join(tmpdir(), "bb-chats-"));
  folders.push(folder);
  chatFolder(folder, chats);
  return folder;
};
after(() => { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });

void describe("What of a chat file comes", () => {
  void it("is what was said and done along the last branch, a press as its button's words; the rest is counted by kind", () => {
    const { chats: [chat], unreadable } = chatsIn(folderOf({ "trip-1": everyKind() }));
    assert.ok(chat);
    assert.deepEqual(unreadable, []);
    assert.deepEqual(chat.rows.map(({ who, text }) => [who, text]), [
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
      rows: { person: 2, exo: 4, step: 1, summary: 1 }, branches: 2, pictures: 1,
      left: { "unfinished last line": 1, "on another branch": 1, model_change: 1, "part thinking": 1, "custom_message page-edits": 1 },
    });
  });

  void it("is nothing of a chat that is torn in the middle, a file by a link or from elsewhere, or a folder that others can open", () => {
    const [head = "", first = "", second = "", ...rest] = everyKind().split("\n");
    const folder = folderOf({ torn: [head, first, second.slice(0, 40), ...rest].join("\n"), gap: [head, first, ...rest].join("\n"), linked: everyKind(), older: everyKind().replace('"version":3', '"version":2') });
    renameSync(join(folder, "chat-2.jsonl"), join(folder, "real.jsonl"));
    symlinkSync(join(folder, "real.jsonl"), join(folder, "chat-2.jsonl"));
    const { chats, unreadable, unlisted } = chatsIn(folder);
    assert.deepEqual([chats, unreadable.map(({ thread }) => thread), unlisted], [[], ["torn", "gap", "linked", "older"], 1]);
    chmodSync(folder, 0o750);
    assert.throws(() => chatsIn(folder), /not private/);
  });

  void it("is only counted with --count, in numbers without a word, a name or a path", () => {
    const folder = folderOf({ "thread-4711": everyKind(), "thread-4712": "TORNWORDS" });
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "import-bb/chats-command.ts", folder, "--count"], { cwd: join(import.meta.dirname, ".."), encoding: "utf8" });
    assert.deepEqual([status, stderr], [1, ""]);
    assert.match(stdout, /^chat 1: \d+ bytes; rows: person 2, exo 4, step 1, summary 1; left out: .*on another branch 1.*; 2 branches; 1 pictures, a line for each\n2 chats, 1 of them unreadable, \d+ bytes\n$/);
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
  /** What the model was asked beside Exo's turns: names, and sums of a chat. */
  const asides: ModelRequest[] = [];
  before(async () => {
    model = await scriptedModel(() => next.shift() ?? { say: "" }, (request) => { asides.push(request); return { say: "SUMMEDUP" }; });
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
  const OLD = /LEFTBEHIND|HIDDENWORDS|Quirinale|7731|Book it|SUMMARYWORDS|TOOLWORDS/;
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
    assert.deepEqual(first.checked, { rows: { person: 2, exo: 4, step: 1, summary: 1 }, first: Date.UTC(2020, 10, 3, 9, 2), last: Date.UTC(2020, 10, 3, 9, 12), said: was.length - 1, copied: was.length - 1, more: 0, rest: true });
    assert.deepEqual(second, { thread: "nowhere", kind: "placeless" });
    const now = await entries(session);
    assert.deepEqual(now.map(({ kind }) => kind).slice(1, 10), ["pi.harness.input", "pi.assistant", "pi.tool-result", "pi.assistant", "pi.compaction", "pi.assistant", "pi.harness.input", "pi.assistant", "exosurface.surfaces.brought-cut"]);
    assert.deepEqual(now.slice(1, 10).map(({ cuts }) => cuts).indexOf(true), 8);
    assert.deepEqual(now.slice(10), was.filter(({ kind }) => !kind.endsWith("earlier-chat")));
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
    assert.deepEqual([rows, more, said === copied], [{ person: 400, exo: 800, step: 400, summary: 0 }, 0, true]);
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
    let times = 0;
    const late = watched("setMain", async () => { if ((times += 1) === 1) await ask(session, "NEWWORDS at the last moment"); });
    assert.deepEqual(kinds(await bring(late, session, chats)), ["brought"]);
    assert.equal(times, 3); // There, back, and there again.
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
});
