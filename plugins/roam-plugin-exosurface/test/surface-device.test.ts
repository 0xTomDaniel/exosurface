// shared-page#acceptance-safe-device: what a page of an older build kept on a person's device (saved/device-BUILD.json, written by
// that build), then the page of the build of now in a real browser that holds it, on Pi Roam's server with the store of that moment.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { PRESS } from "../demo/estimate.ts";
import { BUILDS, LEFT, openDevice } from "../demo/saved-device.ts";
import { skip } from "./one-server.ts";

for (const build of skip === false ? BUILDS : []) {
  // Not in a hook, whose time is the first test's: the server's start and its first page are slow. It has a limit of its own.
  const older = await openDevice(build);
  after(() => older.close());

  void it(`acceptance-safe-device: the page reads every store the build ${build} left on the device, and the server takes each kind of act in it`, async () => {
    assert.deepEqual(older.unread, [], "a form of these stores changed, and what is on people's devices is lost: README.md, \"Before you publish\"");
    assert.deepEqual(await older.refused(), [], "these acts are not taken any more as they are kept on people's devices: README.md, \"Before you publish\"");
  });

  void it(`acceptance-safe-device: letters, a press, comments and questions the build ${build} left are where the person left them or with Exo, once, also after a reload`, async () => {
    for (const again of [false, true]) {
      if (again) await older.reload();
      assert.deepEqual([await older.commenting("castle"), await older.commenting("dinner")], [LEFT.commentBegun, LEFT.questionBegun]);
      assert.deepEqual(await older.offered(), [LEFT.offered], "the words Pi Roam had left out can be copied");
      // What was asked about the whole surface stands on it, as its last line.
      const lines = [LEFT.typed, LEFT.newLine, "Lunch at one", "Tea at five", "Dinner at eight", "The castle opens at ten", LEFT.questionOnAll];
      assert.deepEqual(await older.lines(), { shown: lines, saved: lines });
      const asked = await older.asked();
      assert.equal(asked.filter((words) => PRESS.test(words)).length, 1, "Exo got the press once");
      for (const words of [LEFT.comment, LEFT.question, LEFT.questionOnAll]) assert.equal(asked.filter((one) => one.includes(words)).length, 1, `Exo got "${words}" once`);
    }
    assert.deepEqual(older.errors(), []);
  });
}
// Last: once the first test ends with no other begun, the file is over.
void it("acceptance-safe-device: a device of an older build is kept", () => { assert.ok(BUILDS.length > 0, "test/saved has no device-BUILD.json"); });
if (skip !== false) void it("acceptance-safe-device: what an older build left on the device", { skip });
