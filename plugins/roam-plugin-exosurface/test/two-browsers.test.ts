// Two people in two real browsers, on Pi Roam's own editor and our store. Runs only when asked, with a Chromium:
// PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<path>. The gate has neither; `demo/live-document` is where this is proven.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { openLine } from "./browsers.ts";
import { clientOf, newSurface, personAt, startServer, WITH_PAGE } from "./support.ts";

void it("acceptance-two-type: two people type at the start and the end of one line at once; both see both words in one order", { skip: BROWSER_SKIP }, async () => {
  const server = await startServer({ facets: WITH_PAGE });
  const pages: Awaited<ReturnType<typeof openLine>>[] = [];
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const surface = await newSurface(server, ann);
    const client = await clientOf(server, ann, surface);
    assert.ok((await client.act({ do: "insert", block: { ref: "b1", type: "text", text: true, value: { as: "plain" } }, words: { "": "pack bags" }, parent: null, before: null })).ok);
    const one = await openLine(server, ann, surface);
    pages.push(one);
    const two = await openLine(server, bob, surface);
    pages.push(two);
    await Promise.all([one.shows("pack bags"), two.shows("pack bags")]);
    await one.putCursor("start");
    await two.putCursor("end");
    await Promise.all([one.type("First "), two.type(" tonight")]);
    await Promise.all([one.shows("First pack bags tonight"), two.shows("First pack bags tonight")]);
    assert.equal((await client.read()).revision, 99);
    assert.deepEqual([one.errors(), two.errors(), server.errors, server.pageErrors], [[], [], [], []]);
  } finally {
    await Promise.allSettled(pages.map((page) => page.close()));
    await server.close(context);
  }
});
