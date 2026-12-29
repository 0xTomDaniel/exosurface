// roam-page-turns#acceptance-turn-context: what Exo looks up beside the section its turn starts with: one other section by its
// ref, and words anywhere. Asked for by the scripted model through Exo's own tools, and read from what they gave it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { surfacesPlugin } from "../plugin.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;
const TRIP = [
  insert("hello", plain, { "": "Lisbon in May" }),
  insert("budget", heading, { "": "Budget" }),
  insert("check", { type: "button", text: true, value: { action: "check", sends: [], look: "default" } }, { "": "Check the costs" }),
  insert("days", heading, { "": "Itinerary" }),
  insert("more", { type: "group", text: true, value: { as: "toggle", open: false } }, { "": "Day trips" }),
  insert("steps", { type: "items", text: true, value: { show: "timeline", fields: [{ id: "when", holds: "time" }] } }, { "": "", names: "", "field:when": "" }, "more"),
  insert("belem", { type: "item", text: true, value: { fields: { when: { time: "14 May" } } } }, { "": "Belem by tram" }, "steps"),
];
const LOOKS = `const own = "${TOOLS}__";
const names = Object.keys(tools).filter((name) => name.startsWith(own)).map((name) => name.slice(own.length));
const failed = async (use) => { try { return await use(); } catch (error) { return String(error.message); } };
return { looked: JSON.stringify({
  names,
  start: await tools.${TOOLS}__read({}),
  days: await tools.${TOOLS}__read({ ref: "days" }),
  found: await tools.${TOOLS}__search({ words: "14 may" }),
  gone: await failed(() => tools.${TOOLS}__read({ ref: "nowhere" })),
  blank: await failed(() => tools.${TOOLS}__search({ words: " " })),
}) };`;

/** Takes from the session's agents their role there, through Pi Roam, and waits until it is so. */
async function withoutRole(server: TestServer, session: SessionId): Promise<void> {
  const by = { kind: "plugin", plugin: surfacesPlugin.name } as const;
  await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "agent", session }, role: "none", source: by, by }, context);
  await server.host.root(async (ctx) => {
    const { answer } = await ctx.get(SessionAccess, { session, callerKey: callerKey(exoOf(session)) });
    await until(answer, (given) => given === null, within("Exo without a role", ctx));
  }, context);
}

interface Block { readonly ref: string; readonly words: Readonly<Record<string, string>> }
interface Read { readonly revision: number; readonly section: { readonly ref: string | null; readonly path: readonly string[]; readonly blocks: readonly Block[] }; readonly index?: readonly { readonly ref: string | null }[] }
interface Looked { readonly names: readonly string[]; readonly start: Read; readonly days: Read; readonly found: { readonly matches: readonly { readonly wrote?: { readonly at?: string } }[] }; readonly gone: string; readonly blank: string }

/** What a script gave back as `looked`, however Pi Roam wraps its answer. */
function lookedIn(words: string): unknown {
  const text = /"looked":\s*("(?:[^"\\]|\\.)*")/.exec(words)?.[1];
  assert.ok(text !== undefined, words);
  return JSON.parse(JSON.parse(text) as string);
}

/** What Exo's script `run` gave back in its turn for a press in Budget on the trip's surface. */
async function lookedUp(run: string): Promise<unknown> {
  const told = Promise.withResolvers<string>();
  const model = await scriptedModel(({ messages }) => {
    const last = messages.at(-1);
    if (last?.role === "user") return { run };
    told.resolve(last === undefined ? "" : wordsOf(last));
    return { say: "" };
  });
  try {
    const server = await startServer();
    try {
      const tom = await owner(server, context);
      const session = await startSession(server, tom, model);
      assert.ok((await (await clientOf(server, exoOf(session), session)).act(...TRIP)).ok);
      await clientOf(server, tom, session);
      const acts = await (await server.client(tom, context)).get(SurfaceActs, { session }, context);
      assert.deepEqual(await acts.press({ cause: "a press", ref: "check", page: "a page" }, context), { ok: true });
      const late = setTimeout(() => { told.reject(new Error("no answer to Exo's looks in 60 s")); }, 60_000);
      const looked = lookedIn(await told.promise.finally(() => { clearTimeout(late); }));
      assert.deepEqual(server.errors, []);
      return looked;
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
}

void it("Exo reads Itinerary by its ref and finds a date folded away in it, and no tool gives it the whole surface", async () => {
  const { names, start, days, found, gone, blank } = (await lookedUp(LOOKS)) as Looked;
  for (const name of ["read", "search", "insert", "change", "remove", "move", "value", "write", "reply"]) assert.ok(names.includes(name), `${name} among ${names.join(", ")}`);
  const refs = ({ section }: Read) => section.blocks.map(({ ref }) => ref);
  assert.deepEqual([start.revision, refs(start), start.index?.map(({ ref }) => ref)], [1, ["hello"], [null, "budget", "days"]]);
  assert.deepEqual([days.revision, days.section.ref, days.section.path, refs(days), days.index], [1, "days", ["Itinerary"], ["days", "more", "steps", "belem"], undefined]);
  assert.deepEqual(days.section.blocks[3], { ref: "belem", type: "item", value: { fields: { when: { time: "14 May" } } }, parent: "steps", words: { "": "Belem by tram" } });
  const at = found.matches[0]?.wrote?.at;
  assert.match(at ?? "", /^\w{3} \d{4}-\d\d-\d\d \d\d:\d\d /);
  assert.deepEqual(found, { revision: 1, next: null, matches: [{ ref: "belem", section: "days", path: ["Itinerary"], excerpt: "14 May", wrote: { who: "Exo", at } }], said: { found: [], next: null }, before: { found: [], next: null } });
  assert.match(gone, /The block nowhere is not on this surface\./);
  assert.match(blank, /Say which words to look for\./);
});

// Pi Roam gives a turn no more model requests once its agent has no role, so the scripted model cannot be told: here are the two
// calls Exo's tools make, as its worker makes them.
void it("once Exo's right to read is taken away, its next read and its next search give no content, heading or number of matches", async () => {
  const server = await startServer();
  try {
    const session = await newSurface(server, await personAt(server, "Ann"));
    assert.ok((await (await clientOf(server, exoOf(session), session)).act(...TRIP)).ok);
    const worker = await server.client(exoOf(session), context);
    const held = await worker.get(SurfaceActs, { session }, context);
    const looks = [{ ref: "days" }, {}].map((asked) => (acts: typeof held) => acts.read(asked, context));
    const searches = ["14 may", "nowhere at all"].map((words) => (acts: typeof held) => acts.search({ words }, context));
    const all: readonly ((acts: typeof held) => Promise<unknown>)[] = [...looks, ...searches];
    assert.match(JSON.stringify(await Promise.all(all.map((look) => look(held)))), /Belem.*Lisbon.*14 May/, "while it has the right");

    await withoutRole(server, session);
    // On what it held before, and on what each call of a tool gets anew.
    for (const acts of [() => Promise.resolve(held), () => worker.get(SurfaceActs, { session }, context)]) {
      const told = await Promise.all(all.map((look) => acts().then(look).then((given) => `gave ${JSON.stringify(given)}`, String)));
      assert.match(told[0] ?? "", /no access to this surface|do not have the right to read this surface/);
      assert.equal(new Set(told).size, 1, `one refusal, whatever was asked: ${told.join(" | ")}`);
    }
  } finally {
    await server.close(context);
  }
});
