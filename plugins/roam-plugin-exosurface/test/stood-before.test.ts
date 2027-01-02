// shared-page#acceptance-old-words and #acceptance-version-list: words that stood on the surface once and stand there no more, and the list of its versions, as Exo's own tools
// `search` and `read` answer them in real turns on Pi Roam's offline test server. Only the model is scripted.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { mainOf, startSession, TOOLS } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { surfacesPlugin } from "../plugin.ts";
import { whenOf } from "../when.ts";
import { drawing, everyKind, insert, plain, rowOf } from "./every-kind.ts";
import { damageVersions, versionRows } from "./stored.ts";
import { exoOf, personAt, startServer } from "./support.ts";
import { done, named, versionsPage } from "./versions-page.ts";

interface Hit {
  readonly ref: string; readonly slot?: string; readonly words: string; readonly first: string; readonly last: string;
  readonly wrote: { readonly who?: string; readonly at?: string; readonly by?: string }; readonly gone: { readonly how: string; readonly who?: string; readonly at?: string; readonly by?: string };
  readonly more?: number;
}
interface Stood { readonly found: readonly Hit[]; readonly next: string | null; readonly unreadable?: true }
interface Match { readonly ref: string; readonly slot?: string; readonly excerpt: string; readonly wrote?: Hit["wrote"] }
interface Searched { readonly matches: readonly Match[]; readonly next: string | null; readonly said: { readonly found: readonly object[]; readonly next: string | null }; readonly before: Stood }
interface Line { readonly version: string; readonly who?: string; readonly at?: string; readonly did?: { readonly did: string; readonly many: number; readonly words: string | null } | null; readonly for?: object | null; readonly unreadable?: true }

let model: ScriptedModel;
let server: TestServer;
let ann: PagePerson;
/** Exo's next script. */
let run: string | undefined;
let gave: string | undefined;
before(async () => {
  model = await scriptedModel(({ messages }) => {
    const last = messages.at(-1);
    if (last?.role === "tool") gave = wordsOf(last);
    const now = run;
    run = undefined;
    return now === undefined ? { say: "" } : { run: now };
  }, () => ({ say: "SUMMEDUP" }));
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(async () => { try { await server.close(context); } finally { await model.close(); } });

const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const text = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;
const call = (tool: string, asked: object) => `await tools.${TOOLS}__${tool}(${JSON.stringify(asked)})`;
const FAILED = "const failed = async (use) => { try { return await use(); } catch (error) { return { refused: String(error.message) }; } };";

/** Waits until Exo's round for the act `cause` has ended. */
async function ended(session: SessionId, cause: string): Promise<void> {
  const report = await (await server.client(ann, context)).get(SurfaceReport, { session }, context);
  await until(report.exo, ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined), within(`the end of ${cause}`, context));
  report.release();
}
/** Runs `script` as one turn of Exo's on `session`, and waits for its end. Gives what the script returned. */
async function exo<T = unknown>(session: SessionId, script: string): Promise<T> {
  const client = await server.client(ann, context);
  const { request } = await client.get(SurfaceActs, { session }, context);
  const cause = randomUUID();
  [run, gave] = [`${FAILED} const out = await (async () => { ${script} })(); return "OUT" + JSON.stringify(out ?? null) + "END";`, undefined];
  assert.deepEqual(await request({ cause, page: "a page", text: "Please do.", ref: null }, context), { ok: true });
  await ended(session, cause);
  const told = String(gave);
  const [, out] = /OUT(.*)END/s.exec(told) ?? [];
  assert.ok(out !== undefined, told);
  // Pi Roam gives the text as JSON, or as it is.
  try { return JSON.parse(out) as T; } catch { return JSON.parse(JSON.parse(`"${out}"`) as string) as T; }
}
const searches = (session: SessionId, ...words: readonly string[]) =>
  exo<Record<string, Searched>>(session, `const out = {}; for (const words of ${JSON.stringify(words)}) out[words] = await tools.${TOOLS}__search({ words }); return out;`);
async function surfaceOf(...blocks: ReturnType<typeof line>[]) {
  const session = await startSession(server, ann, model);
  const page = await versionsPage(server, ann, session);
  if (blocks.length > 0) done(await page.act(...blocks));
  return { session, page };
}
const only = ({ before: { found } }: Searched): Hit => {
  const [hit, ...more] = found;
  assert.ok(hit !== undefined && more.length === 0, JSON.stringify(found));
  return hit;
};
const compact = async (session: SessionId) => {
  // Without digits: a search for a number would find it.
  const name = randomUUID().replaceAll(/\d/g, "");
  const client = await server.client(ann, context);
  await client.root(async (ctx) => {
    const main = await mainOf(session, ctx);
    const { view } = withTicks(main, "read") ?? {};
    assert.ok(view);
    await withTicks(main, "send")?.submit({ parts: [`${name} ${"plan ".repeat(25_000)}`], whenBusy: "followUp", requestId: uuidv7() }, ctx);
    await until(view, (now) => {
      const live = (now as ConversationView | null)?.docs["pi.live"];
      return live !== undefined && live["run"] === undefined && model.requests.some(({ messages }) => messages.some((message) => wordsOf(message).includes(name)));
    }, within("the end of the turn", ctx));
    await withTicks(main, "configure")?.compact({}, ctx);
  }, context);
};
const DAY = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{4}-\d\d-\d\d \d\d:\d\d [+-]\d\d:\d\d$/;

void it("shared-page#acceptance-old-words: the old words of a line, Exo's or a person's, changed or removed since, are found with who wrote them, who took them away, when, and a version that has them; also after a compaction and a restart", async () => {
  const { session, page: first } = await surfaceOf(line("top", "Trip"));
  let page = first;
  await exo(session, `const { revision } = ${call("read", {})}; await tools.${TOOLS}__insert({ revision, blocks: [["x1", "We sail from Lisboa"], ["x2", "Tickets at the kiosk"]].map(([ref, words]) => ({ ref, type: "text", value: { as: "plain" }, words: { "": words } })) });`);
  done(await page.act(line("p1", "Budget is 900"), line("p2", "Call grandmother")));
  named(await page.finish("one"));
  await exo(session, `let { revision } = ${call("read", {})}; ({ revision } = await tools.${TOOLS}__change({ revision, edits: [{ ref: "x1", old: "Lisboa", new: "Porto" }] })); await tools.${TOOLS}__remove({ revision, refs: ["x2"] });`);
  done(await page.act(text("p1", "900", "1100"), { do: "remove", ref: "p2" }));
  named(await page.finish("two"));

  const words = { Lisboa: ["x1", "We sail from Lisboa", "Exo", "changed"], kiosk: ["x2", "Tickets at the kiosk", "Exo", "removed"], "is 900": ["p1", "Budget is 900", "Ann", "changed"], grandmother: ["p2", "Call grandmother", "Ann", "removed"] } as const;
  const look = async () => {
    const all = await searches(session, ...Object.keys(words), "Porto", "never said here");
    for (const [sought, [ref, whole, who, how]] of Object.entries(words)) {
      const told = all[sought];
      assert.ok(told);
      const hit = only(told);
      assert.deepEqual([hit.ref, hit.slot, hit.words, hit.wrote.who, hit.gone.who, hit.gone.how], [ref, "", whole, who, who, how], sought);
      for (const { at, by } of [hit.wrote, hit.gone]) assert.ok(by === undefined && DAY.test(at ?? ""), at);
      const read = await exo<{ section: { blocks: { ref: string; words: Record<string, string> }[] } }>(session, `return ${call("read", { version: hit.last, ref })};`);
      assert.equal(read.section.blocks.find((block) => block.ref === ref)?.words[""], whole);
    }
    assert.deepEqual([all["Porto"]?.matches.map(({ ref }) => ref), all["Porto"]?.before], [["x1"], all["Lisboa"]?.before], "what stands now is no such hit; what it said before is");
    assert.deepEqual(all["never said here"]?.before, { found: [], next: null });
    return all;
  };
  const told = await look();
  await compact(session);
  assert.deepEqual(await look(), told, "after a compaction");
  assert.match(JSON.stringify(model.requests.at(-1)), /SUMMEDUP/);
  server = await server.restart(context);
  page = await versionsPage(server, ann, session);
  assert.deepEqual(await look(), told, "after a restart");
});

void it("shared-page#acceptance-old-words: what did this line say before, and when did we change the time of the train? A line or a cell that stands tells what it said before, with who changed it and when, found by any of its words now; of one changed 40 times the last three, and how many more", async () => {
  const { session, page } = await surfaceOf(line("train", "Train to Porto at 08:12"), drawing("t", "table", [{ id: "how", holds: "words" }], "Ways"), rowOf("t", "t1", "Beach", {}, { "cell:how": "Paris by bus" }), line("many", "Tram 0 to Foz"));
  const first = named(await page.finish("v0"));
  const his = await versionsPage(server, await personAt(server, "Bob"), session, "his page");
  done(await his.act(text("train", "08:12", "09:40"), { ...text("t1", "bus", "boat"), slot: "cell:how" }));
  named(await his.finish("v1"));
  const now = await searches(session, "train", "Porto", "09:40", "08:12", "Paris", "boat");
  for (const [sought, ref, slot, was] of [["train", "train", "", "Train to Porto at 08:12"], ["Porto", "train", "", "Train to Porto at 08:12"], ["09:40", "train", "", "Train to Porto at 08:12"], ["08:12", "train", "", "Train to Porto at 08:12"], ["Paris", "t1", "cell:how", "Paris by bus"], ["boat", "t1", "cell:how", "Paris by bus"]] as const) {
    const told = now[sought];
    assert.ok(told);
    const hit = only(told);
    assert.deepEqual([hit.ref, hit.slot, hit.words, hit.first, hit.last, hit.wrote.who, hit.gone.how, hit.gone.who, hit.more], [ref, slot, was, first, first, "Ann", "changed", "Bob", undefined], sought);
    assert.ok(DAY.test(hit.wrote.at ?? "") && DAY.test(hit.gone.at ?? ""), sought);
    assert.deepEqual(told.matches.map((one) => one.ref), sought === "08:12" ? [] : [ref], sought);
  }
  done(await page.act(text("train", "09:40", "08:12")));
  named(await page.finish("v2"));
  assert.deepEqual((await searches(session, "Porto"))["Porto"]?.before.found.map(({ words, gone }) => [words, gone.who]), [["Train to Porto at 09:40", "Ann"]], "what came back stands now");

  for (let n = 1; n <= 40; n++) {
    done(await page.act(text("many", `Tram ${String(n - 1)}`, `Tram ${String(n)}`)));
    named(await page.finish(`tram ${String(n)}`));
  }
  const trams = async () => (await searches(session, "Foz"))["Foz"]?.before.found.map(({ words, more, gone }) => [words, more, gone.how]);
  assert.deepEqual(await trams(), [39, 38, 37].map((n) => [`Tram ${String(n)} to Foz`, 37, "changed"]));
  done(await page.act({ do: "remove", ref: "many" }));
  assert.deepEqual(await trams(), [["Tram 40 to Foz", 38, "removed"], ["Tram 39 to Foz", 38, "changed"], ["Tram 38 to Foz", 38, "changed"]]);
});

void it("shared-page#acceptance-old-words: words that stood in 40 versions are one hit, with the first and the last; what went, came back and went again is one; what was brought back is none", async () => {
  const { session, page } = await surfaceOf(line("a", "Ferry at noon"), line("b", "Count 0"));
  const names = [named(await page.finish("v0"))];
  for (let n = 1; n < 40; n++) {
    done(await page.act(text("b", `Count ${String(n - 1)}`, `Count ${String(n)}`)));
    names.push(named(await page.finish(`v${String(n)}`)));
  }
  const ferry = async () => (await searches(session, "Ferry"))["Ferry"]?.before.found.map(({ first, last }) => [first, last]);
  assert.deepEqual(await ferry(), []);
  done(await page.act({ do: "remove", ref: "a" }));
  assert.deepEqual(await ferry(), [[names[0], names[39]]], "also before a version is without it");
  named(await page.finish("gone"));
  assert.deepEqual(await ferry(), [[names[0], names[39]]]);
  done(await page.bringBack("back", names[3] ?? "", "a"));
  assert.deepEqual(await ferry(), [], "it stands again");
  const last = (await page.list()).versions[0]?.id;
  done(await page.act({ do: "remove", ref: "a" }));
  named(await page.finish("gone again"));
  assert.deepEqual(await ferry(), [[names[0], last]]);
});

void it("shared-page#acceptance-old-words: an unfinished line of a person's that first stands in the version of Exo's round is the person's, and Exo's removal of it is Exo's", async () => {
  const { session, page } = await surfaceOf(line("a", "Hotel"), line("b", "Bus"));
  named(await page.finish("one"));
  const change = (old: string, next: string) => `const { revision } = ${call("read", {})}; ${call("change", { edits: [{ ref: "b", old, new: next }] }).replace("({", "({ revision, ")};`;
  const typist = await (await page.text("a")).typist();
  await typist.type("Quirinale ");
  await exo(session, change("Bus", "Tram"));
  const { blocks } = await page.read();
  assert.equal(blocks[0]?.words[""], "Quirinale Hotel");
  await exo(session, `const { revision } = ${call("read", {})}; await tools.${TOOLS}__remove({ revision, refs: ["a"] });`);
  const { Quirinale } = await searches(session, "Quirinale");
  assert.ok(Quirinale);
  const { wrote, gone } = only(Quirinale);
  assert.deepEqual([wrote.who, wrote.at, gone.who, gone.how, gone.by], ["Ann", undefined, "Exo", "removed", undefined]);
  assert.match(wrote.by ?? "", DAY, "it stood by then: when it was typed is not kept");
  assert.match(gone.at ?? "", DAY);
});

void it("shared-page#acceptance-version-list: Exo asks for the versions, the newest first and part by part, as people have them, and reads any by its name; what is damaged is said, and the rest is answered", async () => {
  const { session, page } = await surfaceOf(line("a", "Note 0"));
  const other = await surfaceOf(line("a", "Elsewhere word"));
  named(await other.page.finish("else"));
  done(await other.page.act({ do: "remove", ref: "a" }));
  named(await other.page.finish("else gone"));
  named(await page.finish("n0"));
  for (let n = 1; n < 60; n++) {
    done(await page.act(text("a", `Note ${String(n - 1)}`, `Note ${String(n)}`)));
    named(await page.finish(`n${String(n)}`));
  }
  const all = `const all = [], sizes = []; let after; do { const part = await tools.${TOOLS}__read({ versions: true, ...(after !== undefined && { after }) }); all.push(...part.versions); sizes.push(part.versions.length); after = part.next ?? undefined; } while (after !== undefined);`;
  const list = () => exo<{ all: Line[]; sizes: number[] }>(session, `${all} return { all, sizes };`);
  const { versions } = await page.list();
  const told = await list();
  await compact(session);
  assert.deepEqual(await list(), told, "after a compaction");
  assert.ok(told.sizes.length > 1);
  assert.deepEqual(told.all.map(({ version }) => version), versions.map(({ id }) => id));
  assert.deepEqual([told.all[0]?.who, told.all[0]?.did], ["Ann", { did: "changed", many: 1, words: "Note 59" }]);
  assert.match(told.all[0]?.at ?? "", DAY);
  const refused = await exo<{ refused: string }[]>(session, `const out = []; for (const more of [{ ref: "a" }, { from: "a" }, { version: "x" }]) out.push(await failed(() => tools.${TOOLS}__read({ versions: true, ...more }))); return out;`);
  for (const one of refused) assert.match(one.refused, /`versions` goes with `day` and `after` alone/);
  const read = await exo<{ section: { blocks: { words: Record<string, string> }[] } }>(session, `${all} return await tools.${TOOLS}__read({ version: all[52].version });`);
  assert.equal(read.section.blocks[0]?.words[""], "Note 7");

  const hits = async () => (await searches(session, "Elsewhere", "Note 1"));
  const { Elsewhere, "Note 1": notes } = await hits();
  assert.deepEqual([Elsewhere?.matches, Elsewhere?.before], [[], { found: [], next: null }], "nothing of another surface");
  assert.ok(notes);
  // It said "Note 1", and "Note 10" to "Note 19".
  assert.deepEqual([notes.before.found.map(({ words, more }) => [words, more]), notes.before.unreadable], [[19, 18, 17].map((n) => [`Note ${String(n)}`, 8]), undefined]);
  const part = versionRows(server.dataDir, session).find(({ body }) => body.startsWith('"') && body.includes("Note 30"));
  assert.ok(typeof part?.name === "number");
  damageVersions(server.dataDir, session, part.name, "damaged");
  const [, second] = versions;
  damageVersions(server.dataDir, session, second?.id ?? "", "damaged");
  server = await server.restart(context);
  const { "Note 1": again } = await hits();
  assert.deepEqual(again?.before, { ...notes.before, unreadable: true });
  assert.equal((await list()).all.length, versions.length);
});

void it("shared-page#acceptance-version-list: what stood here last week? The list says each version's day, and the version of that day gives its words", async () => {
  const { session, page } = await surfaceOf(line("a", "Dinner at the harbour"), line("b", "Tickets"));
  const week = named(await page.finish("last week"));
  done(await page.act(text("a", "harbour", "market"), { do: "remove", ref: "b" }));
  named(await page.finish("today"));
  // Made a week ago, as its row says.
  const row = versionRows(server.dataDir, session).find(({ name }) => name === week);
  const ago = new Date(Date.now() - 7 * 86_400_000).toISOString();
  assert.ok(row);
  damageVersions(server.dataDir, session, week, JSON.stringify({ ...(JSON.parse(row.body) as object), time: ago }));
  server = await server.restart(context);
  const read = await exo<{ section: { blocks: { words: Record<string, string> }[] } }>(session, `const { versions } = ${call("read", { versions: true })}; const [then] = versions.filter(({ at }) => at.includes(${JSON.stringify(whenOf(Date.parse(ago)).slice(4, 14))})); return await tools.${TOOLS}__read({ version: then.version });`);
  assert.deepEqual(read.section.blocks.map(({ words }) => words[""]), ["Dinner at the harbour", "Tickets"]);
});

void it("shared-page#acceptance-version-list: what stood here last week, on a surface with many versions? The list begins at the last version of that day or before it, and goes on from there", async () => {
  const { session, page } = await surfaceOf(line("a", "Note 0"));
  const names = [named(await page.finish("n0"))];
  for (let n = 1; n < 120; n++) {
    done(await page.act(text("a", `Note ${String(n - 1)}`, `Note ${String(n)}`)));
    names.push(named(await page.finish(`n${String(n)}`)));
  }
  // Three on every second day, the last of them today, as their rows say.
  const daysAgo = (n: number) => Date.now() - (39 - Math.floor(n / 3)) * 2 * 86_400_000;
  const rows = new Map(versionRows(server.dataDir, session).map(({ name, body }) => [name, body]));
  for (const [n, name] of names.entries()) damageVersions(server.dataDir, session, name, JSON.stringify({ ...(JSON.parse(rows.get(name) ?? "") as object), time: new Date(daysAgo(n)).toISOString() }));
  server = await server.restart(context);
  const day = (ago: number) => whenOf(Date.now() - ago * 86_400_000).slice(4, 14);
  const from = (one: string, after = "") => `await tools.${TOOLS}__read({ versions: true, day: ${JSON.stringify(one)}${after} })`;
  const read = await exo<{ then: string[]; more: string[]; words: string; between: string; refused: { refused: string }[] }>(session, `const list = ${from(day(8))}, then = list.versions.map(({ version }) => version);
const old = await tools.${TOOLS}__read({ version: then[0] });
const more = (${from(day(8), ", after: list.next")}).versions.map(({ version }) => version);
const between = (${from(day(7))}).versions[0].version;
const refused = []; for (const asked of [{ versions: true, day: ${JSON.stringify(day(100))} }, { versions: true, day: "last week" }, { day: ${JSON.stringify(day(8))} }]) refused.push(await failed(() => tools.${TOOLS}__read(asked)));
return { then, more, words: old.section.blocks[0].words[""], between, refused };`);
  // Eight days ago: the 36th group of three.
  const older = names.slice(0, 108).reverse();
  assert.deepEqual([...read.then, ...read.more], older.slice(0, read.then.length + read.more.length));
  assert.ok(read.then.length > 0 && read.more.length > 0);
  assert.deepEqual([read.words, read.between], ["Note 107", names[107]]);
  assert.match(read.refused[0]?.refused ?? "", new RegExp(`no version of ${day(100)} or before.*${day(78)}`));
  assert.ok(read.refused.slice(1).every(({ refused }) => refused !== ""));
});

void it("shared-page#acceptance-old-words: of every kind of block the old words are found, by the block and the slot they stood in", async () => {
  const { session, page } = await surfaceOf(line("stays", "Stays"));
  done(await page.act(...everyKind("k"), drawing("bars", "bars", [{ id: "n", holds: "number" }], "Rainchart"), rowOf("bars", "bars-1", "Aprilbar", { n: { number: 17, unit: "mm" } }),
    drawing("tl", "timeline", [{ id: "t", holds: "time" }], "Way"), rowOf("tl", "tl-1", "Boardstep", { t: { time: "14:35" } })));
  const { blocks } = await page.read();
  named(await page.finish("one"));
  done(await page.act(...blocks.filter(({ ref, parent }) => ref !== "stays" && parent === null).map(({ ref }) => ({ do: "remove", ref }) as const)));
  named(await page.finish("two"));
  const wanted = blocks.filter(({ ref }) => ref !== "stays").flatMap(({ ref, words }) => Object.entries(words).filter(([, said]) => said.trim() !== "").map(([slot, said]) => [said, `${ref} ${slot}`] as const));
  assert.ok(wanted.length > 25);
  const all = await searches(session, ...new Set(wanted.map(([said]) => said)), "17 mm", "14:35");
  const at = (said: string) => all[said]?.before.found.map(({ ref, slot }) => `${ref} ${String(slot)}`) ?? [];
  assert.deepEqual(wanted.filter(([said, place]) => !at(said).includes(place)), []);
  assert.deepEqual([at("17 mm"), at("14:35")], [["bars-1 cell:n"], ["tl-1 cell:t"]]);
});

void it("shared-page#acceptance-old-words: what stands, what was said and what stood before share one answer, none crowds out another, and each goes on by its own next; once the right to read is gone the next part has nothing", async () => {
  const lines = (kind: string) => Array.from({ length: 70 }, (_, n) => line(`${kind}${String(n)}`, `Walnut ${kind} ${String(n)} ${"and so on ".repeat(12)}`));
  const { session, page } = await surfaceOf(...lines("now"), ...lines("old"));
  named(await page.finish("one"));
  done(await page.act(...lines("old").map(({ block: { ref } }) => ({ do: "remove", ref }) as const)));
  const { comment } = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  for (let n = 0; n < 3; n++) {
    assert.ok((await comment({ cause: `c${String(n)}`, page: "a page", message: `m${String(n)}`, text: `Walnut said ${String(n)}`, on: { block: "now0", thread: `t${String(n)}` } }, context)).ok);
    await ended(session, `c${String(n)}`);
  }
  const { first, matches, stood } = await exo<{ first: Searched & { said: { found: { words: string }[] } }; matches: string[]; stood: string[] }>(session, `const search = (after) => tools.${TOOLS}__search({ words: "Walnut", ...(after != null && { after }) });
const first = await search(), matches = first.matches.map(({ ref }) => ref), stood = first.before.found.map(({ ref }) => ref);
for (let after = first.next; after !== null;) { const part = await search(after); if (part.before.found.length + part.said.found.length > 0) throw new Error("not its own"); matches.push(...part.matches.map(({ ref }) => ref)); after = part.next; }
for (let after = first.before.next; after !== null;) { const part = await search(after); if (part.matches.length + part.said.found.length > 0) throw new Error("not its own"); stood.push(...part.before.found.map(({ ref }) => ref)); after = part.before.next; }
return { first, matches, stood };`);
  assert.ok(JSON.stringify(first).length <= 18_000, String(JSON.stringify(first).length));
  assert.ok(first.matches.length >= 5 && first.before.found.length >= 5 && first.said.found.length === 3 && first.next !== null && first.before.next !== null, JSON.stringify([first.matches.length, first.before.found.length, first.said.found.length, first.next, first.before.next, JSON.stringify(first).length]));
  const refs = (kind: string) => lines(kind).map(({ block: { ref } }) => ref).sort();
  assert.deepEqual([matches.sort(), stood.sort()], [refs("now"), refs("old")], "each once");

  const { search } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  assert.ok((await search({ words: "Walnut", after: first.before.next }, context)).before.found.length > 0);
  const by = { kind: "plugin", plugin: surfacesPlugin.name } as const;
  await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "agent", session }, role: "none", source: by, by }, context);
  await server.host.root(async (ctx) => {
    const { answer } = await ctx.get(SessionAccess, { session, callerKey: callerKey(exoOf(session)) });
    await until(answer, (given) => given === null, within("Exo without a role", ctx));
  }, context);
  await assert.rejects(search({ words: "Walnut", after: first.before.next }, context), (error) => !String(error).includes("old") && /no access to this surface|do not have the right to read/.test(String(error)));
});

void it("shared-page#acceptance-old-words: who wrote and who took away are those whose act did it: not who turned the line into another kind with its words kept, nor who changed the same cell just before or after", async () => {
  const { session, page } = await surfaceOf(line("a", "Walnut hers"), line("b", ""), drawing("t", "table", [{ id: "n", holds: "number" }], "Costs"), rowOf("t", "t1", "Ferry", { n: { number: 17, unit: "mm" } }));
  const bob = await versionsPage(server, await personAt(server, "Bob"), session);
  named(await page.finish("one"));
  const cell = (number: number) => ({ do: "value", ref: "t1", field: "cell:n", value: { number, unit: "mm" } }) as const;
  // Bob turns Ann's line, and one that is still empty; then Ann removes the one and types in the other. Exo's turning has a version of its round.
  done(await bob.act(...["a", "b"].map((ref) => ({ do: "turn", ref, block: { type: "input", text: true, value: { holds: "check", value: false } } }) as const)));
  done(await page.act({ do: "remove", ref: "a" }));
  await (await (await page.text("b")).typist()).type("Chestnut");
  done(await page.act(cell(18)));
  done(await bob.act(cell(19)));
  named(await page.finish("two"));
  done(await page.act(cell(20)));
  done(await bob.act(cell(21)));
  done(await page.act(text("b", "Chestnut", "Oak")));
  named(await page.finish("three"));
  const told = await searches(session, "Walnut", "Chestnut", "17 mm", "19 mm");
  const who = (words: string) => { const hit = told[words]?.before.found[0]; return [hit?.wrote.who, hit?.gone.how, hit?.gone.who]; };
  assert.deepEqual(["Walnut", "Chestnut", "17 mm", "19 mm"].map(who), [["Ann", "removed", "Ann"], ["Ann", "changed", "Ann"], ["Ann", "changed", "Ann"], ["Bob", "changed", "Ann"]]);
});

void it("shared-page#acceptance-old-words: a list that goes on after a new version was made gives each text once and leaves none out", async () => {
  const lines = Array.from({ length: 60 }, (_, n) => line(`old${String(n)}`, `Walnut ${String(n)} ${"and so on ".repeat(12)}`));
  const { session, page } = await surfaceOf(line("top", "Trip"), ...lines);
  named(await page.finish("one"));
  done(await page.act(...lines.map(({ block: { ref } }) => ({ do: "remove", ref }) as const)));
  const part = (after: string | null) => exo<Searched>(session, `return ${call("search", { words: "Walnut", ...(after !== null && { after }) })};`);
  const found: string[] = [];
  let parts = 0;
  for (let after: string | null = null, on = true; on; on = after !== null) {
    const { before: stood } = await part(after);
    found.push(...stood.found.map(({ ref }) => ref));
    after = stood.next;
    if (parts++ === 0) named(await page.finish("two"));
    assert.ok(parts < 60, "it does not end");
  }
  assert.ok(parts > 1);
  assert.deepEqual(found.toSorted(), lines.map(({ block: { ref } }) => ref).toSorted());
});

void it("shared-page#acceptance-old-words: of lines that each said four things, a list that goes on after they were changed and a version made gives no text twice and leaves out none of the last three", async () => {
  const pad = "and so on ".repeat(12), refs = Array.from({ length: 24 }, (_, n) => `w${String(n)}`);
  const { session, page } = await surfaceOf(...refs.map((ref) => line(ref, `Walnut ${ref} 0 ${pad}`)));
  const says = async (n: number) => { done(await page.act(...refs.map((ref) => text(ref, `${ref} ${String(n - 1)}`, `${ref} ${String(n)}`)))); named(await page.finish(`v${String(n)}`)); };
  named(await page.finish("v0"));
  for (const n of [1, 2, 3]) await says(n);
  const found: string[] = [];
  let parts = 0;
  for (let after: string | null = null, on = true; on; on = after !== null) {
    const { before: stood }: Searched = await exo<Searched>(session, `return ${call("search", { words: "Walnut", ...(after !== null && { after }) })};`);
    found.push(...stood.found.map(({ words }) => words.slice("Walnut ".length).split(" and")[0] ?? ""));
    after = stood.next;
    if (parts++ === 0) await says(4);
    assert.ok(parts < 60, "it does not end");
  }
  assert.ok(parts > 2, String(parts));
  assert.equal(new Set(found).size, found.length, "none twice");
  assert.deepEqual(refs.flatMap((ref) => [0, 1, 2].map((n) => `${ref} ${String(n)}`)).filter((one) => !found.includes(one)), [], "none left out");
});

void it("shared-page#acceptance-old-words: when did we change the time of the train? What a block's other places said before comes too: the time of a step by its words, a cell by its row's first one, a field's number by its label, a toggle's title by its summary; not what is inside it", async () => {
  const { session, page } = await surfaceOf(
    drawing("day", "timeline", [{ id: "t", holds: "time" }], "Way"), rowOf("day", "step", "Train to Porto", { t: { time: "08:12" } }),
    drawing("t", "table", [{ id: "cost", holds: "number" }, { id: "how", holds: "words" }], "Costs"), rowOf("t", "row", "Ferry", { cost: { number: 17, unit: "mm" } }, { "cell:how": "by card" }),
    insert("seats", { type: "input", text: true, value: { holds: "number", value: 2, unit: "" } }, { "": "Seats" }),
    insert("fold", { type: "group", text: true, value: { as: "toggle", open: false, summarized: true } }, { "": "Packing", summary: "Seven things" }), insert("inside", plain, { "": "Rope" }, "fold"),
  );
  named(await page.finish("one"));
  done(await page.act({ do: "value", ref: "step", field: "cell:t", value: { time: "09:40" } }, { do: "value", ref: "row", field: "cell:cost", value: { number: 18, unit: "mm" } }, { ...text("row", "card", "cash"), slot: "cell:how" },
    { do: "value", ref: "seats", field: "value", value: 3 }, { ...text("fold", "Seven", "Eight"), slot: "summary" }, text("inside", "Rope", "Tent")));
  named(await page.finish("two"));
  const all = await searches(session, "train", "Ferry", "Seats", "Packing");
  const before = (words: string) => all[words]?.before.found.map(({ ref, slot, words: said, gone }) => [ref, slot, said, gone.who]).toSorted();
  assert.deepEqual(before("train"), [["step", "cell:t", "08:12", "Ann"]]);
  assert.deepEqual(before("Ferry"), [["row", "cell:cost", "17 mm", "Ann"], ["row", "cell:how", "by card", "Ann"]]);
  assert.deepEqual(before("Seats"), [["seats", "value", "2", "Ann"]]);
  assert.deepEqual(before("Packing"), [["fold", "summary", "Seven things", "Ann"]]);
});

void it("shared-page#acceptance-old-words: a line that went is found also when another one says the same, or has its words in it, before or since; one joined to another line is not, while its words stand there; one split in the middle is, as it stands whole nowhere", async () => {
  const { session, page } = await surfaceOf(line("a", "Team standup"), line("b", "Team standup"), line("b2", "Notes of the Team standup"), line("c", ""), line("d", "Packing list"), line("e", "Plans: "), line("f", "Harbour walk"), line("g", ""));
  // Typed, as a split is at a letter someone marked.
  const typist = await (await page.text("g")).typist(), typed = typist.batch("Boat at noon");
  assert.deepEqual(await typist.send(typed), { kind: "applied" });
  const letter: [string, number] = [`${typed.client.toString(36)}.0`, "Boat ".length];
  named(await page.finish("one"));
  done(await page.act({ do: "remove", ref: "a" }, text("b2", "Notes", "Minutes")));
  const words = ["Team standup", "Packing", "Harbour", "Boat at"];
  const found = async () => { const all = await searches(session, ...words); return words.map((one) => all[one]?.before.found.map(({ ref }) => ref).filter((ref) => ref !== "b2" && ref !== "e")); };
  // What these two said themselves before is there too, as of any line that stands.
  assert.deepEqual(await found(), [["a"], [], [], []]);
  done(await page.act({ do: "join", ref: "d", into: "c" }));
  done(await page.act({ do: "join", ref: "f", into: "e" }));
  done(await page.act({ do: "split", ref: "g", at: { lineage: typed.lineage, start: letter, end: letter }, made: "g2" }));
  assert.deepEqual((await page.read()).blocks.map(({ words: its }) => its[""]), ["Team standup", "Minutes of the Team standup", "Packing list", "Plans: Harbour walk", "Boat ", "at noon"]);
  assert.deepEqual(await found(), [["a"], [], [], ["g"]], "before a version");
  named(await page.finish("two"));
  assert.deepEqual(await found(), [["a"], [], [], ["g"]], "and in one");
  // A later line has the words of one that went; a line that others were joined to is itself joined, and then changed.
  done(await page.act(line("z", "Minutes, Team standup and Boat at noon")));
  done(await page.act({ do: "join", ref: "c", into: "b2" }));
  assert.deepEqual(await found(), [["a"], [], [], ["g"]], "a line that says them since is another one");
  done(await page.act(text("b2", "Packing list", "Bags")));
  assert.deepEqual(await found(), [["a"], ["c", "d"], [], ["g"]], "changed where they went");
});

void it("shared-page#acceptance-standing-who: who wrote this, and when? Each match says who made the text as it stands, Exo or a person, also a cell, a number and what no version has yet; of what was typed since the last version the day is not said, and where two typed nobody is named", async () => {
  const { session, page } = await surfaceOf(line("hers", "Walnut cake for Sunday"), line("both", "Walnut bread"), drawing("t", "table", [{ id: "n", holds: "number" }, { id: "how", holds: "words" }], "Costs"), rowOf("t", "t1", "Ferry", { n: { number: 17, unit: "mm" } }, { "cell:how": "Walnut crate" }), line("typed", ""), line("two", ""));
  await exo(session, `const { revision } = ${call("read", {})}; await tools.${TOOLS}__insert({ revision, blocks: [["x1", "Walnut oil"], ["x2", "Walnut ice"]].map(([ref, words]) => ({ ref, type: "text", value: { as: "plain" }, words: { "": words } })) });`);
  named(await page.finish("one"));
  const his = await versionsPage(server, await personAt(server, "Bob"), session, "his page");
  done(await his.act(text("both", "bread", "rolls"), text("x2", "ice", "jam"), { do: "value", ref: "t1", field: "cell:n", value: { number: 18, unit: "mm" } }));
  named(await his.finish("two"));
  const who = async (words: string) => (await searches(session, words))[words]?.matches.map(({ ref, slot, wrote }) => [ref, slot, wrote?.who, DAY.test(wrote?.at ?? ""), wrote?.by]);
  const all = [["hers", "", "Ann", true, undefined], ["both", "", "Bob", true, undefined], ["t1", "cell:how", "Ann", true, undefined], ["x1", "", "Exo", true, undefined], ["x2", "", "Bob", true, undefined]];
  assert.deepEqual((await who("Walnut"))?.toSorted(), all.toSorted());
  assert.deepEqual(await who("18 mm"), [["t1", undefined, "Bob", true, undefined]]);

  // Since the last version: an act, one that went and came back, and typing by one and by two.
  done(await his.act(text("hers", "Sunday", "Monday")));
  done(await page.act(text("x1", "oil", "salt")));
  done(await his.act(text("x1", "salt", "oil")));
  const typing = async (by: typeof page, ref: string, words: string) => { const typist = await (await by.text(ref)).typist(); assert.deepEqual(await typist.send(typist.batch(words)), { kind: "applied" }); };
  await typing(page, "typed", "Hazelnut");
  await typing(page, "two", "Hazel");
  await typing(his, "two", "Hazelnut ");
  assert.deepEqual((await who("Walnut"))?.filter(([ref]) => ref === "hers" || ref === "x1").toSorted(), [["hers", "", "Bob", true, undefined], ["x1", "", "Bob", true, undefined]]);
  assert.deepEqual((await who("Hazel"))?.map(([ref, , name, isDay, by]) => [ref, name, isDay, by]).toSorted(), [["two", undefined, false, undefined], ["typed", "Ann", false, undefined]]);
});

void it("shared-page#acceptance-standing-who: with who and when an answer on a long surface keeps to its letters, and its parts give each match once", async () => {
  const { session, page } = await surfaceOf(...Array.from({ length: 90 }, (_, n) => line(`m${String(n)}`, `Almond ${String(n)}`)));
  named(await page.finish("one"));
  const parts = await exo<{ size: number; refs: string[]; whos: (string | undefined)[] }[]>(session, `const out = []; for (let after = null, on = true; on; on = after !== null) { const part = await tools.${TOOLS}__search({ words: "Almond", ...(after !== null && { after }) }); out.push({ size: JSON.stringify(part.matches).length, refs: part.matches.map(({ ref }) => ref), whos: part.matches.map(({ wrote }) => wrote?.who) }); after = part.next; } return out;`);
  assert.deepEqual(parts.flatMap(({ refs }) => refs), Array.from({ length: 90 }, (_, n) => `m${String(n)}`));
  assert.ok(parts.length > 1 && parts.every(({ size }) => size <= 8_000), JSON.stringify(parts.map(({ size }) => size)));
  assert.ok(parts.every(({ whos }) => whos.every((who) => who === "Ann")));
});
