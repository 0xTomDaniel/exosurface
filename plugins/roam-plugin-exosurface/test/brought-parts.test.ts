// Ticket #680: a chat from BB comes in many parts, and a part does not read all those before it again. In the session's worker, here in the
// test's process, where what it reads of the transcript is counted; what a person gets of it: bring-chats.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, type TestHarness, testHarness, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationId, Tx } from "@earendil-works/pi-roam/v1/worker";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { EarlierChatOnWorker, type Row } from "../earlier-chat/contract.ts";
import { digestOf, entryOf } from "../earlier-chat/rows.ts";
import { wholeServer } from "./lean-server.ts";

let server: TestServer;
let worker: TestHarness;
before(async () => {
  server = await wholeServer({ plugins: [PLUGIN_FOLDER, TEST_MODEL_PROVIDER] });
  worker = await testHarness(server, { plugins: [PLUGIN_FOLDER] }, context);
});
after(async () => { try { await worker.close(context); } finally { await server.close(context); } });

const BY = { kind: "person", person: "made-up" as never, name: "Ann" } as const;
/** The worker is asked by its server alone. */
const AS_SERVER = { principal: { kind: "server" } } as const;
/** The rows of a made-up chat, and what brings a part of them. */
const chatOf = (thread: string, many: number) => {
  const rows = Array.from({ length: many }, (_none, at): Row => ({ who: "person", at: at + 1, text: `${thread} ${String(at)}` }));
  const whole = { thread, digest: digestOf(rows), total: rows.length, by: { person: BY.person, name: BY.name } };
  const bring = (from: number, to: number) => worker.host.root(async (ctx) => (await ctx.get(EarlierChatOnWorker, { session: worker.session })).bring({ ...whole, from, rows: rows.slice(from, to) }, ctx), context, AS_SERVER);
  return { rows, bring };
};
/** How many entries `work` read, of all conversations: whoever reads, by the one class that all of the process's transactions are. */
const readBy = async (work: () => Promise<unknown>): Promise<number> => {
  const { durable } = await worker.harness(context);
  const { its, scan } = await durable.commit((tx) => {
    const its = Object.getPrototypeOf(tx) as Pick<Tx, "scanEntries">;
    return Promise.resolve({ its, scan: Reflect.get(its, "scanEntries") as (...asked: unknown[]) => ReturnType<Tx["scanEntries"]> });
  }, context);
  let read = 0;
  Object.assign(its, { async scanEntries(...asked: unknown[]) {
    const page = await Reflect.apply(scan, this, asked);
    read += page.items.length;
    return page;
  } });
  try { await work(); } finally { Object.assign(its, { scanEntries: scan }); }
  return read;
};

void it("reads a few entries for each part, not all that came before; and sees what another run added between two", async () => {
  const thread = "trip";
  await worker.host.root(async (ctx) => (await ctx.get(EarlierChatOnWorker, { session: worker.session })).place({ thread }, ctx), context, AS_SERVER);
  const { rows, bring } = chatOf(thread, 400);
  const read = await readBy(async () => { for (let from = 0; from < 380; from += 10) assert.equal((await bring(from, from + 10)).rows, from + 10); });
  // Each reads the place and the newest entry; with all before it, that would be more than 7,000.
  assert.ok(read > 0 && read < 400, String(read));

  const { durable } = await worker.harness(context);
  await durable.commit(async (tx) => {
    let its: ConversationId | undefined;
    for (const { id } of (await tx.scanConversations({}, 100)).items) if ((await tx.scanEntries({ conversationId: id, order: "ascending" }, 2)).items.length === 2) its = id;
    assert.ok(its !== undefined);
    for (const row of rows.slice(380, 383)) await tx.appendEntry(its, entryOf(row, BY));
  }, context);
  assert.equal((await bring(380, 390)).rows, 383);
  assert.equal((await bring(383, 400)).rows, 400);
  assert.deepEqual(await bring(400, 400), { rows: 400, spoiled: 0 });
});
