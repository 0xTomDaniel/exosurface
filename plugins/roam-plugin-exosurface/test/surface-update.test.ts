// shared-page#acceptance-safe-update: Pi Roam's server started on the store an older build of this plugin left
// (saved/, taken by demo/surface-update), then the surface as the signed-in person who wrote it reads it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { REMOVED, shownTo } from "../demo/backed-up.ts";
import { openSaved, PRESSED, SAVED_WHOLE, SETTINGS, TYPED } from "../demo/saved-surface.ts";

void it("acceptance-safe-update: a surface an older build saved shows every word, the comment, the kept and the removed lines, and its waiting press reaches Exo once", async () => {
  const older = await openSaved();
  try {
    const { open, report, typed, whole } = await shownTo(older.server, older.ann, older.session, "a new page");
    assert.deepEqual(older.lost, [], "a step of a table lost or changed what the older build saved in it");
    assert.deepEqual({ typed, ...whole }, { typed: TYPED, ...SAVED_WHOLE });
    assert.deepEqual(await older.settings(), SETTINGS, "the switch someone turned off is off, no other is, and the chosen model is the same");
    const press = () => report.value.causes.find(({ cause }) => cause === PRESSED);
    assert.deepEqual([press()?.ref, press()?.ended], ["go", undefined], "the press waits");
    older.answer();
    await until(report, () => press()?.state === "done", within("Exo to answer the press", context));
    assert.equal(await older.asked(), 1, "Exo was asked that press once");
    assert.ok((await open.act({ do: "putBack", ref: REMOVED })).ok);
    assert.ok((await open.read()).blocks.some(({ ref, words }) => ref === REMOVED && words[""] === "Buy stamps"), "the line Exo removed is back");
    assert.deepEqual(older.server.errors, []);
  } finally {
    await older.close();
  }
});
