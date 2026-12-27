// One surface, one tab, through the plugin's own server.ts on Pi Roam's offline test server: once a newer page of the browser
// opened the surface, what the older one still sends is refused in the save that would keep it, and nothing of it is saved.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PluginError } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { insert, plain } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

const elsewhere = (error: unknown) => error instanceof PluginError && error.code === "elsewhere";

/** A surface with a line and a button, typed in and pressed from its older page; `takeOver` opens the newer one. */
async function olderPage() {
  const session = await newSurface(server, ann);
  const older = await clientOf(server, ann, session, context, "older");
  // Buttons are Exo's to make.
  const exo = await clientOf(server, exoOf(session), session);
  const buttons = ["go", "other"].map((ref) => insert(ref, { type: "button", text: true, value: { action: "work", sends: [], look: "primary" } }, { "": "Go" }));
  const drawn = await exo.act(insert("line", plain, { "": "." }), ...buttons);
  assert.ok(drawn.ok, JSON.stringify(drawn));
  const typist = await (await older.text("line")).typist();
  await typist.type("before ");
  const acts = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  return {
    typist,
    press: (page: string, cause: string, ref: string) => acts.press({ cause, ref, page }, context),
    saved: () => storedRows(server.dataDir, session),
    takeOver: () => clientOf(server, ann, session, context, "newer"),
  };
}

for (const [name, typed] of [["a short batch", "x"], ["a batch of 65,000 letters", "x".repeat(65_000)]] as const)
  void it(`refuses ${name} of an older page, and saves nothing of it`, async () => {
    const { typist, takeOver, saved } = await olderPage();
    const newer = await takeOver();
    const before = saved();
    await assert.rejects(typist.type(typed), elsewhere);
    assert.deepEqual(saved(), before);
    assert.equal(await (await newer.text("line")).words(), "before .");
    await (await (await newer.text("line")).typist()).type("after ");
    assert.equal(await (await newer.text("line")).words(), "after before .");
  });

void it("refuses a press of an older page and saves nothing of it; one it made before is still answered as taken", async () => {
  const { press, takeOver, saved } = await olderPage();
  assert.deepEqual(await press("older", "in time", "go"), { ok: true });
  await takeOver();
  const before = [...saved().keys()];
  await assert.rejects(press("older", "too late", "other"), elsewhere);
  assert.deepEqual([...saved().keys()], before);
  for (const page of ["older", "newer"]) assert.deepEqual(await press(page, "in time", "go"), { ok: true });
  assert.deepEqual([...saved().keys()], before);
  assert.deepEqual(await press("newer", "too late", "other"), { ok: true });
});
