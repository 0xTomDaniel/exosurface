// roam-page-turns#acceptance-runtime: the page runs in Pi Roam under its own security policy, wears Exosurface's theme in
// light and in dark, and its button works.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openEstimate } from "../demo/estimate.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

for (const scheme of ["light", "dark"] as const) {
  void it(`shows a labelled field and a working button in Exosurface's theme, ${scheme}`, { skip }, async () => {
    const estimate = await openEstimate(scheme);
    try {
      const { browser, server, origin } = estimate.page;
      const wanted = ['textbox "Quantity"', 'textbox "Unit price"', 'button "Work it out"'];
      const controls = await estimate.controls(...wanted);
      for (const drawn of wanted)
        assert.ok(controls.includes(drawn), `${drawn} among ${controls.join(", ")}`);
      const look = await estimate.look();
      assert.ok(look.seen, "the label, its field and the button");
      // Exosurface's own accent and corners, on the host's light or dark.
      assert.equal(look.button, "rgb(62, 95, 216)");
      assert.equal(look.corner, "8px");
      const [paper, ink] = scheme === "light" ? [look.field, look.words] : [look.words, look.field];
      assert.ok(paper > 0.8 && ink < 0.3, `${scheme}: field ${String(look.field)}, words ${String(look.words)}`);
      assert.ok(Math.abs(look.label - look.words) < 0.1, "the label reads as the words do");

      await estimate.fill("Quantity", "3");
      await estimate.fill("Unit price", "5");
      await estimate.press();
      await estimate.total("15");
      await estimate.ended(2);

      const policy = (await fetch(origin)).headers.get("content-security-policy") ?? "";
      assert.match(policy, /^default-src 'none';/);
      assert.doesNotMatch(policy, /unsafe-inline|'unsafe-eval'/);
      assert.deepEqual(await estimate.refusals(), []);
      assert.deepEqual(browser.console, []);
      assert.deepEqual(browser.errors, []);
      assert.deepEqual(server.errors, []);
    } finally {
      await estimate.close();
    }
  });
}
