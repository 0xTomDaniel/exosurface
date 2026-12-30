// roam-page-turns#acceptance-finished-change: what Exo is told of the surface it works on, read from the requests the scripted
// model received in a real session of Pi Roam's offline test server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { startSession } from "../demo/estimate.ts";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { type ModelRequest, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { wholeServer } from "./lean-server.ts";

void it("tells Exo, with its surface tools, to answer there, to make the small change and to leave alone what needs nothing", async () => {
  const model = await scriptedModel(({ messages }: ModelRequest) =>
    messages.at(-1)?.role === "user" ? { run: 'return await api("exosurface__surfaces__tools");' } : { say: "" });
  try {
    const server = await wholeServer({ plugins: [PLUGIN_FOLDER] });
    try {
      const tom = await owner(server, context);
      const session = await startSession(server, tom, model);
      await server.host.root(async (ctx) => {
        const control = await ctx.get(SessionControl, { session });
        await control.send({ text: "Look up your tools.", author: { kind: "person", person: tom.person, name: tom.name }, requestId: "look up", whenBusy: "followUp" }, ctx);
      }, context);
      const end = Date.now() + 60_000;
      while (model.requests.length < 2) {
        assert.ok(Date.now() < end, "the model was not asked again within 60 s");
        await sleep(20);
      }
      const last = model.requests[1]?.messages.at(-1);
      assert.equal(last?.role, "tool");
      const told = wordsOf(last);
      for (const rule of [/sees only the surface, never the Chat/, /Answer in its blocks, a comment also with reply, or with reply alone if a sentence or two says it all/, /end the turn without words/, /smallest change/i, /needs nothing, change nothing/i, /read\(\{ref\}\)/, /search\(\{words\}\)/, /insert/, /change/]) assert.match(told, rule);
      assert.doesNotMatch(told, /whole surface/i);
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
});
