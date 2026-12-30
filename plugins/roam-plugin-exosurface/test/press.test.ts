// roam-page-turns#acceptance-press: one press is one turn of Exo's in the surface's session, by the person signed in, with the
// button's action and only the values it offers. Read from the requests the model received and from the saved surface. That a
// person's typing and pressing on the open page comes to this is in runtime.test.ts.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { actIn, BLOCKS, PRESS, startSession, turnsOf, exo as estimates } from "../demo/estimate.ts";
import { follow } from "../demo/report-follower.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

void it("roam-page-turns#acceptance-answer: starts one turn of Exo's from one press, and the surface has the new estimate", async () => {
  const model = await scriptedModel(estimates);
  const server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const session = await startSession(server, ann, model);
    const drawing = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
    await drawing.insert({ id: randomUUID(), round: 0, asked: { revision: 0, blocks: [...BLOCKS] } }, context);
    const hers = await clientOf(server, ann, session);
    const type = async (ref: string, words: string) => { await (await (await hers.text(ref, "value")).typist()).type(words); };
    const words = async () => Object.fromEntries((await hers.read()).blocks.map((block) => [block.ref, block.words]));
    const report = await follow(server, ann, session);
    const { press } = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
    const pressed = async () => {
      const cause = randomUUID();
      assert.deepEqual(await press({ cause, page: "a page", ref: "go" }, context), { ok: true });
      await report.hears("the end of the press", ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined));
    };

    await type("quantity", "6");
    await type("price", "7");
    await type("note", "not for this button");
    await pressed();
    const [asked = "", ...more] = turnsOf(model);
    assert.deepEqual(more, []);
    assert.match(asked, new RegExp(`<sender kind="person" person="${ann.person}"`));
    assert.deepEqual(JSON.parse(PRESS.exec(asked)?.[1] ?? "null"), {
      button: "go", label: "Work it out", action: "work_out", values: { quantity: "6", price: "7" },
    });
    assert.ok(!actIn(asked).includes("not for this button"), "the third field is not sent as the press");
    const saved = await words();
    assert.deepEqual([saved["quantity"]?.["value"], saved["price"]?.["value"], saved["total"]?.[""]], ["6", "7", "Total: 42"], "as saved");

    await type("quantity", "8"); // In front of the 6.
    await pressed();
    assert.equal((await words())["total"]?.[""], "Total: 602");
    assert.equal(turnsOf(model).length, 2, "the press's turn and the later press's, no other");
    assert.deepEqual(server.errors, []);
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});
