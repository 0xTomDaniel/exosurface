// What a write does while Pi Roam's sessions say nothing about its caller, as when their plugin reloads. A stand-in answers
// for them here, so that it can go silent for as long as a test needs; everything else is Pi Roam's things layer and this
// plugin's own objects. Its limit: Pi Roam's real sessions plugin is not reloaded here, and every caller is in this process.
import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, constant, defineFacet, type PiRoamPrincipal, type SessionId, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument, SurfaceTextsKind, SurfaceWords } from "../document-contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import { serveSurfaces, type Surfaces } from "../surfaces.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf } from "./support.ts";

/** What the sessions let each caller do when they answer. */
const ticks = new Map<string, string[]>();
/** While they reload: whom their answer about has not come yet, and what it waits for. */
let reload: { readonly about: (key: string) => boolean; readonly ends: Promise<void> } | undefined;
const answering = defineFacet((host) => {
  host.serve(SessionAccess, ({ callerKey: key }, _principal, self) => {
    const now = reload;
    if (now?.about(key) === true) self.open(() => now.ends, () => undefined);
    // Read when it answers, not when it begins.
    return {
      answer: self.derive([constant(key)], ([who]) => {
        const given = ticks.get(who);
        return given === undefined ? null : { agentThing: "agent" as never, ticks: given };
      }),
    };
  });
});
const stopped = defineFacet(() => undefined);
const FULL = ["read", "send"];

let kind: KindServer<typeof SurfaceTextsKind>;
let surfaces: Surfaces<{ forget: () => undefined }>;
let end = (): void => undefined;
const ended = new Promise<void>((done) => { end = done; });
const roots: Promise<unknown>[] = [];
before(async () => {
  kind = await kindServer(
    { name: surfacesPlugin.name, root: fileURLToPath(new URL("./", import.meta.url)), server: defineFacet((host) => { surfaces = serveSurfaces(host, () => ({ forget: () => undefined }), () => Promise.resolve(true), {}); }) },
    SurfaceTextsKind,
    context,
    [{ name: "sessions", facet: answering }],
  );
});
after(async () => {
  end();
  await Promise.all(roots);
  await kind.close();
});
/** A new facet each time: one that Pi Roam has already is not reloaded. */
const sessionsAre = (facet: typeof stopped) => kind.world.reload("sessions", context, { ...facet });
/** Begins a reload of the sessions that has no answer yet `about` some callers, everyone when left out; `back` ends it. */
async function reloading(about: (key: string) => boolean = () => true) {
  let ends = (): void => undefined;
  reload = { about, ends: new Promise<void>((done) => { ends = done; }) };
  const done = sessionsAre(answering);
  await new Promise((begun) => setTimeout(begun, 100));
  return { back: async () => { reload = undefined; ends(); await done; } };
}

/** What `who` calls and holds, until the tests end. */
async function callsOf(who: PiRoamPrincipal) {
  return new Promise<Parameters<Parameters<typeof kind.host.root>[0]>[0]>((given) => {
    roots.push(kind.host.root(async (ctx) => { given(ctx); await ended; }, context, { principal: who }));
  });
}
async function onSurface(who: PiRoamPrincipal, session: SessionId) {
  const ctx = await callsOf(who);
  const here = { client: () => Promise.resolve({ get: (Type: never, params: never) => ctx.get(Type, params) }) } as unknown as Parameters<typeof clientOf>[0];
  return { ctx, ...(await clientOf(here, who, session, ctx, undefined, false)) };
}

let session: SessionId;
let ann: PiRoamPrincipal;
let bob: PiRoamPrincipal;
let mine: Awaited<ReturnType<typeof onSurface>>;
beforeEach(async () => {
  reload = undefined;
  await sessionsAre(answering);
  session = uuidv7() as SessionId;
  [ann, bob] = [await kind.person("Ann"), await kind.person("Bob")];
  for (const who of [ann, bob]) ticks.set(callerKey(who), FULL);
  mine = await onSurface(ann, session);
  assert.ok((await mine.act(insert("b1", plain, { "": "." }))).ok);
});
const STILL = Symbol("still waiting");
const soon = (call: Promise<unknown>) => Promise.race([call, new Promise((done) => setTimeout(done, 300, STILL))]);

void it("rule: words typed while Pi Roam's sessions reload are saved once and in order when they are back, and reach the other person with nobody typing on", async () => {
  const theirs = await onSurface(bob, session);
  const { words: log } = await theirs.ctx.get(SurfaceWords, { session, ref: "b1", slot: "", page: "a page" });
  const typist = await (await mine.text("b1")).typist();
  assert.deepEqual(await typist.type("one "), { kind: "applied" });
  await until(log, ({ rows }) => JSON.stringify(rows).includes("one "), within("the first word at Bob's", context));
  const sessions = await reloading();
  const batch = typist.batch("two ");
  const sent = typist.send(batch);
  assert.equal(await soon(sent), STILL);
  assert.equal(JSON.stringify(log.value).includes("two "), false, "nothing is saved without an answer");
  await sessions.back();
  // The one call Ann's page made: no batch is sent again, no one else types.
  await until(log, ({ rows }) => JSON.stringify(rows).includes("two "), within("the word at Bob's", context));
  assert.deepEqual(await sent, { kind: "applied" });
  assert.deepEqual(await typist.send(batch), { kind: "applied" });
  assert.deepEqual(await typist.type("three "), { kind: "applied" });
  assert.equal(await (await theirs.text("b1")).words(), "one two three .");
  assert.equal((await mine.read()).revision, 1 + 3);
});

void it("rule: typing through many reloads loses, repeats and refuses nothing", async () => {
  const typist = await (await mine.text("b1")).typist();
  const reloads = (async () => {
    for (let n = 0; n < 20; n++) {
      await sessionsAre(answering);
      await new Promise((done) => setTimeout(done, 5));
    }
    return "over";
  })();
  const keys: string[] = [];
  // Typed until the last reload is over, so every reload met a batch.
  while ((await Promise.race([reloads, Promise.resolve("on")])) === "on") {
    const key = `${String(keys.length)} `;
    keys.push(key);
    assert.deepEqual(await typist.type(key), { kind: "applied" });
    await new Promise((done) => setImmediate(done)); // As between two batches of a page: the reloads get their turn.
  }
  assert.ok(keys.length > 20, String(keys.length));
  assert.equal(await (await mine.text("b1")).words(), `${keys.join("")}.`);
  assert.equal((await mine.read()).revision, 1 + keys.length);
});

void it("rule: an operation or a finish sent while Pi Roam's sessions reload is told busy, changes nothing, and goes through when sent again", async () => {
  const edit = { do: "text", ref: "b1", old: ".", new: "!" } as const;
  const sessions = await reloading();
  for (const told of [await mine.operate("same", edit), await mine.finish("done")]) assert.deepEqual([told.ok ? "taken" : told.code, told.revision], ["busy", 1]);
  await sessions.back();
  assert.deepEqual(await mine.operate("same", edit), { ok: true, revision: 2, repeated: false });
  const finished = await mine.finish("done");
  assert.deepEqual([finished.ok, finished.revision], [true, 2]);
  assert.equal(await (await mine.text("b1")).words(), "!");
});

void it("rule: a change of Exo's sent while Pi Roam's sessions reload is told to send it again, never that it may not, and goes through then", async () => {
  const worker = { kind: "worker", session } as const;
  ticks.set(callerKey(worker), ["read", "configure"]);
  const exo = await onSurface(worker, session);
  const edit = { do: "text", ref: "b1", old: ".", new: "!" } as const;
  const sessions = await reloading();
  const told = await exo.operate("same", edit);
  assert.deepEqual(told.ok ? "taken" : [told.code, told.say], ["busy", "Pi Roam does not say now who may do this here. Nothing was changed; send it again."]);
  await sessions.back();
  assert.deepEqual(await exo.operate("same", edit), { ok: true, revision: 2, repeated: false });
});

void it("rule: while one person's words wait for an answer, the other's typing, operations and other texts go on", async () => {
  assert.ok((await mine.act(insert("b2", plain, { "": "." }))).ok);
  const theirs = await onSurface(bob, session);
  const typist = await (await mine.text("b1")).typist();
  const [same, other] = [await (await theirs.text("b1")).typist(), await (await theirs.text("b2")).typist()];
  const sessions = await reloading((key) => key === callerKey(ann));
  const sent = typist.type("Ann ");
  assert.equal(await soon(sent), STILL);
  const gone = Promise.all([same.type("Bob "), other.type("Bob "), theirs.act({ do: "keep", ref: "b2", keep: "words" })]);
  const done = await Promise.race([gone, new Promise<never>((_done, failed) => setTimeout(failed, 5_000, new Error("Bob waits for Ann's answer")))]);
  assert.deepEqual([done[0], done[1], done[2].ok], [{ kind: "applied" }, { kind: "applied" }, true]);
  assert.equal(await soon(sent), STILL);
  assert.deepEqual([await (await theirs.text("b1")).words(), await (await theirs.text("b2")).words()], ["Bob .", "Bob ."]);
  await sessions.back();
  assert.deepEqual(await sent, { kind: "applied" });
  const both = await (await theirs.text("b1")).words();
  assert.ok(both === "Ann Bob ." || both === "Bob Ann .", both);
  assert.equal((await theirs.read()).revision, 2 + 3 + 1);
});

for (const [left, given] of [["may still read", ["read"]], ["may do nothing", undefined]] as const)
  void it(`rule: access withdrawn during the reload is a no afterwards, for someone who ${left}: the words that waited end refused and nothing is saved`, async () => {
    const theirs = await onSurface(bob, session);
    const typist = await (await mine.text("b1")).typist();
    const sessions = await reloading();
    const sent = typist.type("late ");
    const ending = sent.then(() => "saved", (error: unknown) => (error as { code?: string }).code);
    assert.equal(await soon(ending), STILL);
    if (given === undefined) ticks.delete(callerKey(ann));
    else ticks.set(callerKey(ann), [...given]);
    await sessions.back();
    if (given === undefined) assert.match(String(await ending), /^(invalid|forbidden)$/);
    else await refused(sent, "invalid", "mayNotWrite");
    const told = await mine.operate("late", { do: "remove", ref: "b1" }).then((outcome) => (outcome.ok ? "taken" : outcome.code), () => "denied");
    assert.equal(told, "denied");
    assert.deepEqual([await (await theirs.text("b1")).words(), (await theirs.read()).revision], [".", 1]);
  });

void it("rule: while the sessions reload, who is in reads on, who comes new waits for a live answer, and a real no puts a reader out", async () => {
  const vic = await kind.person("Vic");
  const sessions = await reloading();
  assert.equal((await mine.read()).revision, 1);
  const outcome = (coming: Promise<unknown>) => coming.then(() => "in", (error: unknown) => String(error));
  const [bobs, vics] = [outcome(onSurface(bob, session)), outcome(onSurface(vic, session))];
  assert.deepEqual([await soon(bobs), await soon(vics)], [STILL, STILL]);
  ticks.delete(callerKey(ann));
  await sessions.back();
  assert.deepEqual(await bobs, "in");
  assert.match(await vics, /no access/);
  await assert.rejects(mine.read());
});

void it("rule: the page is told whether its reader may edit: yes, no once the right is taken, and nothing while the sessions are silent, when it reads on", async () => {
  const told = (may: boolean | null) => until(mine.live, ({ mayEdit }) => mayEdit === may, within(String(may), context));
  await told(true);
  const sessions = await reloading();
  await told(null);
  assert.equal((await mine.read()).revision, 1);
  ticks.set(callerKey(ann), ["read"]);
  await sessions.back();
  await told(false);
  ticks.set(callerKey(ann), FULL);
  await sessionsAre(answering);
  await told(true);
});

void it("rule: someone whom another open page already had an answer for, opening the surface while the sessions reload, waits for a live one", async () => {
  // As the session's own transcript holds it, with a yes from before; the surface is not open.
  const elsewhere = await callsOf(bob);
  const transcript = await elsewhere.get(SessionAccess, { session, callerKey: callerKey(bob) });
  assert.deepEqual(transcript.answer.value?.ticks, FULL);
  const sessions = await reloading();
  const coming = onSurface(bob, session);
  const text = elsewhere.get(SurfaceWords, { session, ref: "b1", slot: "", page: "a page" });
  assert.deepEqual([await soon(coming), await soon(text)], [STILL, STILL]);
  assert.deepEqual(transcript.answer.value.ticks, FULL, "the old yes is still there to be seen");
  await sessions.back();
  assert.equal((await (await coming).read()).revision, 1);
  assert.equal((await (await text).wordsOpen({}, elsewhere)).snapshot.text, ".");
});

void it("rule: a second page of someone who has the surface open is in at once while the sessions reload, writes nothing on the old yes, and a real no closes both", async () => {
  const sessions = await reloading();
  const second = await onSurface(ann, session);
  assert.equal((await second.read()).revision, 1);
  const told = await second.act({ do: "remove", ref: "b1" });
  assert.equal(told.ok ? "taken" : told.code, "busy");
  ticks.delete(callerKey(ann));
  await sessions.back();
  for (const page of [mine, second]) await assert.rejects(page.read(), /no access/);
  assert.equal((await (await onSurface(bob, session)).read()).revision, 1);
});

void it("rule: a caller that is the server itself may neither read, type, operate nor finish: it has no author", async () => {
  await kind.host.root(async (ctx) => {
    await assert.rejects(ctx.get(SurfaceDocument, { session }), /no access/);
    await assert.rejects(ctx.get(SurfaceWords, { session, ref: "b1", slot: "", page: "a page" }), /no access/);
    const told = [
      await surfaces.operate({ session, id: "server", page: "a page", seen: 1, edits: [{ do: "remove", ref: "b1" }] }, () => "yes", ctx),
      await surfaces.finish({ session, id: "server", page: "a page" }, () => "yes", ctx),
    ];
    assert.deepEqual(told.map((outcome) => (outcome.ok ? "taken" : outcome.code)), ["denied", "denied"]);
  }, context);
  assert.equal((await mine.read()).revision, 1);
});

void it("rule: silence that begins after the first check and before the last, inside the save: typing waits, an operation and a finish are told busy, nothing is saved", async () => {
  // Bob's operation keeps the store busy, so that Ann's batch passes its first check and then waits for its save.
  const other = uuidv7() as SessionId;
  const bobs = await callsOf(bob);
  let free = (): void => undefined;
  const held = new Promise<void>((done) => { free = done; });
  let holds = (): void => undefined;
  const holding = new Promise<void>((done) => { holds = done; });
  const edit = insert("b1", plain, { "": "." });
  const typist = await (await mine.text("b1")).typist();
  const blocking = surfaces.operate({ session: other, id: "long", page: "a page", seen: 0, edits: [edit] }, () => "yes", bobs, async () => { holds(); await held; });
  await holding;
  const sent = typist.type("in time ");
  assert.equal(await soon(sent), STILL);
  const sessions = await reloading();
  free();
  assert.ok((await blocking).ok);
  assert.equal(await soon(sent), STILL);
  assert.deepEqual([await (await mine.text("b1")).words(), (await mine.read()).revision], [".", 1]);
  await sessions.back();
  assert.deepEqual(await sent, { kind: "applied" });

  const before = await mine.read();
  const goesSilent = () => {
    const says = ["yes", "no answer"] as const;
    let asked = 0;
    return () => says[Math.min(asked++, 1)] ?? "no answer";
  };
  const edits = [{ do: "remove", ref: "b1" }] as const;
  const told = [
    await surfaces.operate({ session, id: "o", page: "a page", seen: 2, edits }, goesSilent(), mine.ctx),
    await surfaces.finish({ session, id: "f", page: "a page" }, goesSilent(), mine.ctx),
  ];
  assert.deepEqual(told.map((outcome) => (outcome.ok ? "taken" : outcome.code)), ["busy", "busy"]);
  assert.deepEqual(await mine.read(), before);
  assert.ok((await mine.finish("f")).ok, "the same id goes through when sent again");
  assert.deepEqual(await mine.operate("o", ...edits), { ok: true, revision: 3, repeated: false });
});

void it("rule: were the sessions gone altogether, nothing ends as denied or refused: words are kept, and opening, an operation and a finish go through when they are back", async () => {
  const typist = await (await mine.text("b1")).typist();
  const batch = typist.batch("kept ");
  const ended = (call: Promise<unknown>) => call.then(
    (outcome) => { const { ok, code } = (outcome ?? {}) as { ok?: boolean; code?: string }; return ok === false ? String(code) : "done"; },
    (error: unknown) => String((error as { code?: string }).code),
  );
  await sessionsAre(stopped);
  const calls = [typist.send(batch), onSurface(bob, session), mine.finish("f"), mine.act({ do: "keep", ref: "b1", keep: "words" })].map(ended);
  await soon(Promise.all(calls));
  await sessionsAre(answering);
  // On `invalid` and `forbidden` a page's text takes the words back (things/text-session.js, #send), and a page's act is lost.
  for (const end of await Promise.all(calls)) assert.match(end, /^(done|busy|unavailable)$/);
  assert.deepEqual(await typist.send(batch), { kind: "applied" });
  assert.equal(await (await mine.text("b1")).words(), "kept .");
  assert.ok((await mine.finish("f")).ok);
});

void it("rule: whose right to read is taken while the versions, or one of them, are made ready is told none of their words", async () => {
  for (let n = 0; n < 4; n++) {
    assert.ok((await mine.act(insert(`v${String(n)}`, plain, { "": `Secret ${String(n)}` }))).ok);
    assert.ok((await mine.finish(`f${String(n)}`)).ok);
  }
  const all = await surfaces.versions({ session }, () => "yes", mine.ctx);
  assert.ok(all.ok);
  const version = all.versions[0]?.id ?? "";
  const calls = [
    (may: () => "yes" | "no") => surfaces.versions({ session }, may, mine.ctx),
    (may: () => "yes" | "no") => surfaces.version({ session, version }, may, mine.ctx),
  ];
  for (const call of calls) {
    // Taken after so many turns of the server, one more each time, until the answer is there before that.
    const ended = { isBefore: false };
    for (let turns = 0; !ended.isBefore; turns++) {
      const right: { is: "yes" | "no" } = { is: "yes" };
      const told = call(() => right.is).then((answer) => { ended.isBefore = right.is === "yes"; return answer; });
      for (let n = 0; n < turns; n++) await new Promise((done) => setImmediate(done));
      right.is = "no";
      assert.equal((await told).ok, ended.isBefore, `after ${String(turns)} turns`);
    }
  }
});
