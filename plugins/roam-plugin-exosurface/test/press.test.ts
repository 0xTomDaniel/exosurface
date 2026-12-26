// roam-page-turns#acceptance-press: one press is one turn of Exo's in the surface's session, by the person signed in, with the
// button's action and only the values it offers. Read from the requests the model received, and Exo's answer from the open page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Estimate, openEstimate, PRESS } from "../demo/estimate.ts";
import { SurfaceStore } from "../store.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("starts one turn of Exo's from one press, and the open page shows the new estimate", { skip }, async () => {
  const estimate: Estimate = await openEstimate();
  try {
    const { browser, server, as } = estimate.page;
    await browser.evaluate("void (window.sameDocument = true)");
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.fill("Private note", "keep this to myself");
    await estimate.press();
    await estimate.ended(2);

    const pressed = estimate.turns().filter((words) => PRESS.test(words));
    assert.equal(pressed.length, 1, "one turn");
    assert.equal(estimate.turns().length, 2, "the drawing's turn and the press's, no other");
    const [words = ""] = pressed;
    assert.match(words, new RegExp(`<sender kind="person" person="${as.person}"`));
    assert.deepEqual(JSON.parse(PRESS.exec(words)?.[1] ?? "null"), {
      page: "estimate", button: "go", label: "Work it out", action: "work_out", values: { quantity: "6", price: "7" },
    });
    const everything = JSON.stringify(estimate.model.requests);
    assert.ok(!everything.includes("keep this to myself"), "the third field is not sent");

    await estimate.total("42");
    assert.equal(await browser.evaluate("window.sameDocument"), true, "without a reload");

    // The row a press is kept in, as the store answers it.
    const { session } = estimate;
    const kept = await server.host.root(async (ctx) => {
      const store = await ctx.get(SurfaceStore, {});
      const { revision } = await store.read({ session, args: {} }, ctx);
      const action = {
        name: "work_out", surfaceId: "estimate", sourceComponentId: "go", timestamp: new Date().toISOString(),
        context: { quantity: "6", price: "7" },
      };
      return store.press({ session, person: as.person, name: as.name, press: { cause: "press-again", revision, action } }, ctx);
    }, context);
    assert.deepEqual(
      { cause: kept.cause, kind: kept.kind, ref: kept.ref, page: kept.page, person: kept.person },
      { cause: "press-again", kind: "press", ref: "go", page: "estimate", person: as.person },
    );
    assert.equal(kept.acceptedAt, undefined, "kept before it is sent");

    assert.deepEqual(browser.errors, []);
    assert.deepEqual(server.errors, []);
  } finally {
    await estimate.close();
  }
});
