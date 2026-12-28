// shared-page#acceptance-safe-update: a person reads and brings back the versions an older build of this plugin saved (saved/, taken by
// demo/surface-update), on Pi Roam's server started on that store.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { openSaved } from "../demo/saved-surface.ts";
import { done, versionsPage } from "./versions-page.ts";

let older: Awaited<ReturnType<typeof openSaved>>;
before(async () => { older = await openSaved(); });
after(async () => {
  older.answer();
  await older.close();
});

void it("acceptance-safe-update: each version an older build saved is read and brought back, and one undo leaves all as it was", async () => {
  const page = await versionsPage(older.server, older.ann, older.session, "a new page");
  const { versions } = await page.list();
  assert.ok(versions.length > 0);
  const state = async () => [await page.stands(), (await page.removed()).map(({ ref, words }) => ({ ref, words }))];
  const now = await state();
  const said = ({ ref, words, value }: { ref: string; words: object; value: unknown }) => ({ ref, words, value });
  for (const [n, { id }] of versions.entries()) {
    const { blocks } = await page.readVersion(id);
    const told = done(await page.bringBack(`back ${String(n)}`, id));
    const has = new Set(blocks.map(({ ref }) => ref));
    const added = new Set((await page.read()).blocks.filter(({ ref, keep }) => keep !== null && !has.has(ref)).map(({ ref }) => ref));
    assert.deepEqual((await page.stands()).filter(({ ref }) => !added.has(ref)).map(said), blocks.map(said));
    if (told.refs.length > 0) done(await page.operate(`undo ${String(n)}`, { do: "undo", operation: `back ${String(n)}` }));
    assert.deepEqual(await state(), now);
  }
  assert.deepEqual(older.server.errors, []);
});
