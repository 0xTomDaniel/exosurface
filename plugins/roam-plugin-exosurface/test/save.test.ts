// What one save covers and costs, on a server where a caller of the plugin's own code writes rows of its own beside it.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { Beside } from "./beside/contract.ts";
import { addPastOperations, notesOf, storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, opened, personAt, startServer, WITH_CALLER } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer({ facets: WITH_CALLER });
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

const line = (ref: string, words: string) => ({ do: "insert", block: { ref, type: "text", text: true, value: { as: "plain" } }, words: { "": words }, parent: null, before: null }) as const;
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;
const callerAs = async (who: PiRoamPrincipal, session: SessionId) => {
  const host = await server.client(who, context);
  if (who.kind === "person") await opened(host, session, "a page");
  return host.get(Beside, { session }, context);
};
type Asked = Parameters<Awaited<ReturnType<typeof callerAs>>["act"]>[0];
const asked = (id: string, note: string, then: Asked["then"], ...edits: unknown[]): Asked => ({ id, note, then, edits });

void it("rule: what a caller writes beside an operation is saved with it, and not at all when it is refused", async () => {
  const surface = await newSurface(server, ann);
  const [mine, exo] = [await callerAs(ann, surface), await callerAs(exoOf(surface), surface)];
  const codeOf = (outcome: unknown) => (outcome as { code?: string }).code ?? "taken";
  assert.equal(codeOf(await mine.act(asked("1", "taken", "save", line("b1", "one")), context)), "taken");
  assert.ok((await (await clientOf(server, ann, surface)).act({ do: "keep", ref: "b1", keep: "words" })).ok);
  assert.equal(codeOf(await exo.act(asked("2", "kept", "save", change("b1", "one", "two")), context)), "kept");
  assert.equal(codeOf(await mine.act(asked("3", "changed", "save", change("b1", "absent", "two")), context)), "changed");
  assert.deepEqual(notesOf(server.dataDir, surface), ["taken"]);
});

void it("rule: a save that fails once its words were run leaves nothing; its author's next edits are each taken once, also after a restart", async () => {
  const surface = await newSurface(server, ann);
  const client = await clientOf(server, ann, surface);
  assert.ok((await client.act(line("b1", "0"), line("b2", "0"))).ok);
  const caller = await callerAs(ann, surface);
  const saved = await client.read();
  for (const id of ["f1", "f2", "f3"]) await assert.rejects(caller.act(asked(id, "failed", "throw", change("b1", "0", "lost"), change("b2", "0", "lost")), context));
  const words = async (from: typeof client) => Promise.all(["b1", "b2"].map(async (ref) => (await from.text(ref)).words()));
  assert.deepEqual([await client.read(), await words(client), notesOf(server.dataDir, surface).includes("failed")], [saved, ["0", "0"], false]);
  // Each next edit by the same author builds on the last, so one that was skipped would refuse the one after it.
  const count = async (from: typeof client, first: number) => {
    for (let n = first; n < first + 5; n++)
      assert.ok((await from.act(change("b1", String(n), String(n + 1)), change("b2", String(n), String(n + 1)))).ok, String(n));
  };
  await count(client, 0);
  await assert.rejects(caller.act(asked("f4", "failed", "throw", change("b1", "5", "lost"), change("b2", "5", "lost")), context));
  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  await count(again, 5);
  assert.deepEqual([await words(again), (await again.read()).revision], [["10", "10"], 11]);
});

// Pi Roam makes an author known to a text once, for all their edits that wait for it, in the save of the first of them.
void it("rule: of one author's two edits in a text, the first's page closing ends that one alone", async () => {
  const [surface, other] = [await newSurface(server, ann), await newSurface(server, ann)];
  const closing = new AbortController();
  const [leaves, stays] = [await clientOf(server, ann, surface, withAbortSignal(closing.signal, context)), await clientOf(server, ann, surface)];
  assert.ok((await stays.act(line("b1", "one"))).ok);
  const beside = await callerAs(ann, other);
  // Saves run one after the other: the first holds both edits before they look, the second before the author is made known.
  const first = beside.act(asked("w1", "first", "wait", line("x1", "")), context);
  await beside.waits({ note: "first" }, context);
  const left = leaves.operate("left", change("b1", "one", "left")).then(() => "answered", () => "gone");
  const stay = async () => stays.operate("stayed", change("b1", "one", "stayed"));
  const stayed = stay();
  stayed.catch(() => undefined);
  await pause(300);
  const second = beside.act(asked("w2", "second", "wait", line("x2", "")), context);
  await pause(300);
  await beside.go({ note: "first" }, context);
  await beside.waits({ note: "second" }, context);
  await pause(300);
  closing.abort();
  await pause(300);
  await beside.go({ note: "second" }, context);
  await Promise.all([first, second]);
  assert.deepEqual([await left, await stayed], ["gone", { ok: true, revision: 2, repeated: false }]);
  assert.deepEqual([await (await stays.text("b1")).words(), (await stays.read()).revision], ["stayed", 2]);
  assert.deepEqual([await stay(), (await stays.read()).revision], [{ ok: true, revision: 2, repeated: true }, 2], "it was taken once");
});

void it("rule: a typed batch writes the same few rows on a surface of 2,000 blocks and 5,000 past operations as on a new one", async () => {
  const written = async (blocks: number, past: number) => {
    const surface = await newSurface(server, ann);
    const client = await clientOf(server, ann, surface);
    assert.ok((await client.operate("make", line("b1", "one"), ...Array.from({ length: blocks }, (_, n) => line(`x${String(n)}`, "")))).ok);
    assert.ok((await client.operate("small", change("b1", "one", "two"))).ok);
    // Copies of that small one, by hand: taking 5,000 one by one shows nothing more and takes minutes.
    if (past > 0) addPastOperations(server.dataDir, surface, "small", past);
    const typist = await (await client.text("b1")).typist();
    await typist.type("a");
    const before = storedRows(server.dataDir, surface);
    assert.ok(before.size > blocks + past);
    await typist.type("b");
    const after = storedRows(server.dataDir, surface);
    assert.ok([...before.keys()].every((key) => after.has(key)));
    return [...after].filter(([key, content]) => before.get(key) !== content).map(([key]) => key.split(" ")[0]).sort();
  };
  const few = await written(0, 0);
  // Pi Roam also rewrites the text's own snapshot, once 64 KiB of its rows wait: by the text's size, not the surface's.
  assert.deepEqual(few, ["blocks", "heads", "texts", "words-log"]);
  assert.deepEqual(await written(2_000, 5_000), few);
});
