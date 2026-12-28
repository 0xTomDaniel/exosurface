// A page whose link to Pi Roam breaks and comes back, on a surface where nothing more is written: it shows what it missed by itself.
import assert from "node:assert/strict";
import { it } from "node:test";
import { breakable } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();

void it("shows what was written while its link was away, though its question got lost and nothing more is written", { skip }, async () => {
  const surface = await openSurface([insert("b1", plain, { "": "pack bags" }), insert("b2", plain, { "": "leave" })]);
  try {
    const { browser, exo } = surface;
    await surface.says("b1", "pack bags");
    await breakable(browser);
    await browser.wait("lost === 0");

    // The page is told that something changed; its question for it goes nowhere, and then the link breaks.
    await browser.evaluate("lose()");
    assert.ok((await exo.act(insert("b3", plain, { "": "by train" }))).ok);
    await browser.wait("lost > 0");
    await browser.evaluate("cut()");
    await browser.evaluate("back()");
    await surface.says("b3", "by train");

    // All of it is written while there is no link.
    await browser.evaluate("cut()");
    assert.ok((await exo.act(insert("b4", plain, { "": "at nine" }), { do: "remove", ref: "b2" })).ok);
    await browser.evaluate("{ const Away = WebSocket; window.WebSocket = class extends Away { constructor() { super(); window.tried = true; } }; dispatchEvent(new Event('online')); }");
    await browser.wait("window.tried");
    assert.deepEqual((await surface.lines()).map(({ ref }) => ref), ["b1", "b2", "b3"], "no link: the page keeps what it has");
    await browser.evaluate("back()");
    // As a phone's browser says it: Pi Roam then tries at once, not only after its wait, which grows with each break.
    await browser.evaluate("dispatchEvent(new Event('online'))");
    await surface.says("b4", "at nine");
    assert.deepEqual((await surface.lines()).map(({ ref }) => ref), ["b1", "b3", "b4"]);
  } finally {
    await surface.close();
  }
});
