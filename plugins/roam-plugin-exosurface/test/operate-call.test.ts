// Whoever drops an act gives its words back: the page's own delivery, letters and call for an act on the lines, on a device
// that is a map, with a server that ends the act in each way it can.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT, ChordError, PluginError, withCancel } from "@earendil-works/pi-roam/v1";
import { openDelivery, type WaitingActs } from "../deliver.ts";
import { type Kept, Letters, NOTHING } from "../editor/letters.ts";
import { type Operation, operateCall, WrittenSince } from "../operate-call.ts";

const record = <T>(first: T) => {
  let now = first;
  return {
    read: () => now,
    set: (next: T | ((before: T) => T)) => { now = typeof next === "function" ? (next as (before: T) => T)(now) : next; return true; },
    remove: () => { now = first; },
    subscribe: () => () => undefined,
  };
};
const LINE = { type: "text", text: true, value: { as: "plain" } } as const;
const insert = (ref: string, words: string) => ({ do: "insert", block: { ...LINE, ref }, words: { "": words }, parent: null, before: null });
const paste = [{ do: "text", ref: "one", old: "first", new: "first pasted" }, insert("two", "second pasted")];

/** What the device keeps for the person to copy, once the server ended an act of `edits` with `end` and "typed after" was typed in its new line; `noted`: what it kept in the moment the act left it. */
async function keptAfter(t: TestContext, edits: readonly object[], end: () => unknown, ready?: () => Promise<never>) {
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
  t.after(() => { cancel(); });
  const [device, acts] = [record<Kept>(NOTHING), record<WaitingActs>({ last: 0, acts: [], taken: {} })];
  const letters = new Letters(() => device, "page");
  const offered = () => device.read().offered.map(({ words }) => words);
  let noted: readonly string[] | undefined;
  const watched = { ...acts, set: (next: Parameters<typeof acts.set>[0]) => {
    const was = acts.read().acts.length;
    acts.set(next);
    if (acts.read().acts.length < was) noted = offered();
    return true;
  } };
  const send = (() => Promise.resolve().then(end)) as unknown as Parameters<typeof operateCall>[0];
  const delivery = openDelivery({ page: "page", older: [], recordOf: () => watched, calls: { operate: { ...operateCall(send, "page", letters, new WrittenSince()), ...(ready && { ready }) } } }, context);
  const done = delivery.deliver("operate", "act", { id: "act", seen: 1, edits } as unknown as Operation);
  letters.typedEarly("two", "act", [{ near: "", cut: "", words: "typed after" }]);
  assert.equal((await done).how, "refused");
  assert.deepEqual(acts.read().acts, []);
  return { offered: offered(), noted };
}
const thrown = (error: Error) => () => { throw error; };
const chord = (code: "aborted" | "contract_mismatch" | "forbidden" | "gone" | "not_ready" | "released" | "too_large") => thrown(new ChordError({ code, message: "no" }));

void it("a paste that is dropped gives back all its words and what was typed behind it, however the server ended it", async (t) => {
  const ends: Readonly<Record<string, () => unknown>> = {
    denied: () => ({ ok: false, code: "denied", say: "no", revision: 1 }),
    unreadable: () => ({ ok: false, code: "unreadable", say: "no", revision: 1 }),
    "a fault of the server": thrown(new PluginError("internal", "no")),
    ...Object.fromEntries((["aborted", "contract_mismatch", "forbidden", "gone", "not_ready", "released", "too_large"] as const).map((code) => [code, chord(code)])),
  };
  const words = ["first pasted\nsecond pasted", "typed after"];
  const found: Record<string, unknown> = {};
  for (const [name, end] of Object.entries(ends)) found[name] = await keptAfter(t, paste, end);
  found["never made ready"] = await keptAfter(t, paste, () => undefined, () => Promise.reject(new Error("no")));
  // Before the act leaves the device: a page that dies in between loses nothing.
  assert.deepEqual(found, Object.fromEntries(Object.keys(found).map((name) => [name, { offered: words, noted: words }])));
});

void it("a dropped act gives back the words it brought into a line, and none that the line still has", async (t) => {
  const gone = chord("gone");
  const back = async (...edits: readonly object[]) => (await keptAfter(t, edits, gone)).offered;
  const typed = "typed after";
  assert.deepEqual(await back({ do: "text", ref: "one", old: "first last", new: "first pasted last" }), ["pasted ", typed]);
  // A marker taken out, a split and a join leave every word where it was.
  assert.deepEqual(await back({ do: "text", ref: "one", old: "# first", new: "first" }, { do: "turn", ref: "one", block: LINE }), [typed]);
  assert.deepEqual(await back({ do: "split", ref: "one", at: {}, made: "two" }), [typed]);
  assert.deepEqual(await back({ do: "join", ref: "two", into: "one" }), [typed]);
});

void it("rule: since when a value was written goes to the server and never to the device, so a later page sends an ordinary change", async (t) => {
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
  t.after(() => { cancel(); });
  const [device, acts] = [record<Kept>(NOTHING), record<WaitingActs>({ last: 0, acts: [], taken: {} })];
  const letters = new Letters(() => device, "page");
  const kept: string[] = [];
  const sent: unknown[] = [];
  const watched = { ...acts, set: (next: Parameters<typeof acts.set>[0]) => { kept.push(JSON.stringify(next)); return acts.set(next); } };
  const open = (page: string, since: WrittenSince, end: () => unknown) => {
    const send = ((act: { edits: unknown }) => { sent.push(act.edits); return Promise.resolve(end()); }) as unknown as Parameters<typeof operateCall>[0];
    return openDelivery({ page, older: page === "page" ? [] : ["page"], recordOf: (one) => (one === "page" ? watched : record<WaitingActs>({ last: 0, acts: [], taken: {} })), calls: { operate: operateCall(send, page, letters, since) } }, context);
  };
  const time = { do: "value", ref: "museum", field: "value", value: "10:15" } as const;
  const tag = { do: "priority", ref: "museum", priority: "high" } as const;
  const since = new WrittenSince();
  const first = open("page", since, () => new Promise(() => undefined)); // The page is gone before the answer.
  void first.deliver("operate", "act", { id: "act", seen: 2, edits: since.kept("act", [{ ...time, seen: 1 }, { ...tag, seen: 1 }]) } as unknown as Operation);
  await new Promise(setImmediate);
  await open("later", new WrittenSince(), () => ({ ok: true })).settled("act");
  assert.deepEqual(sent, [[{ ...time, seen: 1 }, { ...tag, seen: 1 }], [time, tag]]);
  assert.ok(kept.length > 0 && kept.every((one) => !one.includes('"seen":1')), "on the device");
});
