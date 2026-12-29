// Ticket #666: the place that a surface from BB has for its chat is no word to Exo. On Pi Roam's offline test server with the session's real
// worker; only the model is scripted, and keeps every request as it came.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { opened, personAt, startServer } from "./support.ts";

void describe("The place for an earlier chat", () => {
  let model: ScriptedModel;
  let server: TestServer;
  before(async () => {
    model = await scriptedModel(() => ({ say: "Noted." }));
    server = await startServer();
  });
  after(async () => { try { await server.close(context); } finally { await model.close(); } });

  void it("starts no turn of Exo's, and is in no request to the model", async () => {
    const session = await startSession(server, await owner(server, context), model);
    const roam = await server.client(await personAt(server, "Ann"), context);
    await opened(roam, session, "a page");
    const thread = "thread-of-bb-4711";
    assert.deepEqual(await (await roam.get(EarlierChat, { session }, context)).place({ thread }, context), { thread, talked: false });
    const { request } = await roam.get(SurfaceActs, { session }, context);
    const { exo } = await roam.get(SurfaceReport, { session }, context);
    for (const text of ["What is this?", "And that?"]) {
      assert.deepEqual(await request({ cause: text, page: "a page", text, ref: null }, context), { ok: true });
      await until(exo, ({ causes }) => causes.some(({ cause, ended }) => cause === text && ended !== undefined), within("Exo's answer", context));
    }
    // A turn the place had begun would have asked before the person did.
    assert.ok(model.requests.length >= 2 && model.requests.every(({ messages }) => messages.some((one) => one.role === "user" && wordsOf(one).includes("What is this?"))));
    assert.doesNotMatch(JSON.stringify(model.requests), /4711|earlier-chat/);
  });
});
