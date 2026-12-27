// A page's one claim on its surface, in a real browser: a second tab takes the surface, and the first takes it back under a
// new page id, without a reload, and is told every page that lost it. On the bare page in `page/`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openLine } from "./browsers.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, newSurface, personAt, startServer, WITH_PAGE } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("a tab that lost the surface claims it anew as a new page, and types in it again", { skip }, async () => {
  const server = await startServer({ facets: WITH_PAGE });
  try {
    const ann = await personAt(server, "Ann");
    const surface = await newSurface(server, ann);
    const client = await clientOf(server, ann, surface);
    assert.ok((await client.act(insert("b1", plain, { "": "pack bags" }))).ok);
    const line = await openLine(server, ann, surface);
    try {
      const first = await line.place(true);
      assert.deepEqual(first.lost, []);
      await line.secondTab();
      const second = await line.place(true, "second");
      assert.deepEqual(second.lost, [first.page]);
      assert.equal((await line.place(false)).page, first.page);

      await line.claimAnew();
      const again = await line.place(true);
      assert.ok(![first.page, second.page].includes(again.page), "a new page id");
      assert.deepEqual(again.lost, [first.page, second.page], "both that lost it, oldest first");
      await line.place(false, "second");
      await line.shows("pack bags");
      await line.putCursor("end");
      await line.type(" tonight");
      await line.shows("pack bags tonight");
      while ((await client.read()).blocks[0]?.words[""] !== "pack bags tonight") await new Promise((done) => setTimeout(done, 20));
      assert.deepEqual([line.errors(), server.errors, server.pageErrors], [[], [], []]);
    } finally {
      await line.close();
    }
  } finally {
    await server.close(context);
  }
});
