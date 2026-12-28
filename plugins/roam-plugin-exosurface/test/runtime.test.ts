// roam-page-turns#acceptance-runtime: the page runs in Pi Roam under its own security policy, wears Exosurface's theme in
// light and in dark, and its button works: what a person types and presses there is one turn of Exo's, whose estimate the
// open page shows. What that turn carries is in press.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { type Estimate, openEstimate, pressLater } from "../demo/estimate.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/** One surface for both: the page is opened anew in dark. */
let estimate: Estimate;
/** What the tests here have typed so far, one after the other. */
let [quantity, price] = ["", ""];
before(async () => {
  if (!skip) estimate = await openEstimate("light");
});
after(() => skip || estimate.close());

for (const scheme of ["light", "dark"] as const) {
  void it(`shows a labelled field and a working button in Exosurface's theme, ${scheme}`, { skip }, async () => {
    const { browser, server, origin } = estimate.page;
    if (scheme === "dark") {
      const { index, urls } = await browser.history();
      assert.deepEqual([browser.console, browser.errors], [[], []], "the light page");
      const said = await browser.leave(); // It warns as it is left, and says no more.
      assert.deepEqual([browser.errors, browser.console.length], [said, said.length]);
      browser.console.length = browser.errors.length = 0;
      await browser.colorScheme(scheme);
      await browser.open(urls[index] ?? "");
    }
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

    const turns = estimate.turns().length;
    await browser.evaluate("void (window.sameDocument = true)");
    await estimate.fill("Quantity", "3");
    await estimate.fill("Unit price", "5");
    [quantity, price] = [`${quantity}3`, `${price}5`];
    assert.deepEqual([await estimate.field("Quantity"), await estimate.field("Unit price")], [quantity, price]);
    await estimate.press();
    await estimate.total(String(Number(quantity) * Number(price)));
    await estimate.ended(turns + 1);
    assert.equal(await browser.evaluate("window.sameDocument"), true, "without a reload");
    const saved = new Map((await estimate.saved()).map(({ ref, words }) => [ref, words["value"]]));
    assert.deepEqual([saved.get("quantity"), saved.get("price")], [quantity, price], "as typed");
    quantity += "1";
    await pressLater(estimate, "1", String(Number(quantity) * Number(price)));
    assert.equal(estimate.turns().length, turns + 2, "one turn for the press, one for the press after it");

    const policy = (await fetch(origin)).headers.get("content-security-policy") ?? "";
    assert.match(policy, /^default-src 'none';/);
    assert.doesNotMatch(policy, /unsafe-inline|'unsafe-eval'/);
    assert.deepEqual(await estimate.refusals(), []);
    assert.deepEqual(browser.console, []);
    assert.deepEqual(browser.errors, []);
    assert.deepEqual(server.errors, []);
  });
}
