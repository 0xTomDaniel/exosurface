// The demo behind demo/surface-turns: one person, one estimate surface and one press (`press`), or how the page runs and looks
// in Pi Roam in light and in dark (`runtime`). Each prints what it saw and checks it: any failed check exits non-zero.
import assert from "node:assert/strict";
import { openEstimate, PRESS } from "./estimate.ts";
import { limited, runDemo } from "./limits.ts";

async function press(): Promise<void> {
  const estimate = await openEstimate();
  try {
    const { as, browser } = estimate.page;
    await limited("a mark on the open page", () => browser.evaluate("void (window.sameDocument = true)"), estimate.page);
    console.log(`signed in: ${as.name} (${as.person})`);
    console.log(`surface: session ${estimate.session}`);
    console.log(`the open page shows: Total ${await estimate.shown()}`);
    const before = estimate.turns().length;
    for (const [label, text] of [["Quantity", "6"], ["Unit price", "7"], ["Private note", "keep this to myself"]] as const) {
      await estimate.fill(label, text);
      console.log(`fills ${label}: ${text}`);
    }
    await estimate.press();
    console.log("presses once: Work it out");
    await estimate.ended(2);
    const turns = estimate.turns().slice(before);
    console.log(`turns Exo received: ${String(turns.length)}`);
    for (const words of turns) console.log(words);
    assert.equal(turns.length, 1, "one press is one turn");
    const [words = ""] = turns;
    assert.ok(words.includes(`<sender kind="person" person="${as.person}"`), "the turn is the signed-in person's");
    assert.deepEqual(JSON.parse(PRESS.exec(words)?.[1] ?? "null"), {
      page: "estimate", button: "go", label: "Work it out", action: "work_out", values: { quantity: "6", price: "7" },
    });
    assert.ok(!JSON.stringify(estimate.model.requests).includes("keep this to myself"), "the third field is not sent");
    await estimate.total("42");
    const same = await limited("the mark on the open page", () => browser.evaluate("window.sameDocument"), estimate.page);
    assert.equal(same, true, "the page was not reloaded");
    console.log(`the same open page shows, without a reload: Total ${await estimate.shown()}`);
  } finally {
    await estimate.close();
  }
  console.log("ok: one press, one turn by the signed-in person, with the action and only the two offered values");
}

async function runtime(): Promise<void> {
  console.log(`node ${process.version}`);
  assert.equal(process.version, "v26.15.1");
  for (const scheme of ["light", "dark"] as const) {
    const estimate = await openEstimate(scheme);
    try {
      const { browser, origin } = estimate.page;
      const controls = await estimate.controls();
      console.log(`${scheme}: a screen reader reads: ${controls.join(", ")}`);
      for (const drawn of ['textbox "Quantity"', 'button "Work it out"']) assert.ok(controls.includes(drawn), drawn);
      const look = await estimate.look();
      console.log(`${scheme}: ${JSON.stringify(look)}`);
      assert.ok(look.seen, "the label, its field and the button are seen");
      assert.equal(look.button, "rgb(62, 95, 216)", "Exosurface's accent");
      assert.equal(look.corner, "8px", "Exosurface's corners");
      assert.ok(scheme === "light" ? look.field > look.words : look.field < look.words, `the field is ${scheme}`);
      await estimate.fill("Quantity", "3");
      await estimate.fill("Unit price", "5");
      await estimate.press();
      await estimate.total("15");
      await estimate.ended(2);
      const policy = (await limited("Pi Roam's answer", () => fetch(origin), estimate.page)).headers.get("content-security-policy") ?? "";
      const refusals = await estimate.refusals();
      console.log(`${scheme}: pressed; Total ${await estimate.shown()}`);
      console.log(`${scheme}: security policy: ${policy}`);
      console.log(`${scheme}: refusals: ${JSON.stringify(refusals)}; console: ${JSON.stringify(browser.console)}`);
      assert.match(policy, /^default-src 'none';/);
      assert.doesNotMatch(policy, /unsafe-inline|'unsafe-eval'/);
      assert.deepEqual([...refusals, ...browser.console, ...browser.errors], []);
    } finally {
      await estimate.close();
    }
  }
  console.log("ok: a labelled field and a working button in Exosurface's theme, light and dark, and nothing refused");
}

const scenario = { press, runtime }[process.argv[2] ?? ""];
if (!scenario) {
  console.error("usage: demo/surface-turns <press|runtime>");
  process.exitCode = 2;
} else if (!process.env["CHROMIUM_BIN"]) {
  console.error("surface-turns: no headless Chromium shell in PLAYWRIGHT_BROWSERS_PATH");
  process.exitCode = 77;
} else runDemo(scenario);
