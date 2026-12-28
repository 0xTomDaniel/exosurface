// One surface, one tab, seen by somebody who has only one: no ordinary way round the browser takes the surface from the tab
// they are in. A page that lost it never gets it back, so a button that can still be pressed says that it did not.
// Its limit: Back loads the page anew here. A page that a browser brings back whole is not among these ways.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { openEstimate } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { ExoApp } from "../home/contract.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("a tab that is alone keeps the surface through reloads on top of each other, Back, Forward, Pi Roam's own links, sleep and a broken connection", { skip }, async () => {
  const estimate = await openEstimate();
  try {
    const { browser, origin } = estimate.page;
    browser.allowWarnings("the simple view");
    const step = <T>(what: string, work: () => Promise<T>) => limited(what, work, estimate.page, 30_000);
    const has = (after: string) => step(`the surface after ${after}`, async () => {
      await browser.wait(`person.pressable("Work it out")`);
      await sleep(700); // A claim that comes late would take it now.
      await browser.wait(`person.pressable("Work it out")`);
    });
    for (const pause of [0, 20, 50, 100, 200, 400, 800]) {
      await step("a reload", () => browser.reload());
      await sleep(pause); // The next one meets this one's opening half done.
    }
    await step("a reload", () => browser.reload());
    await has("eight reloads");

    const here = await browser.evaluate<string>("location.pathname");
    // At "/" Pi Roam draws its first app: its own, at that address, or Exo where that is left out (lean-server.ts), which leads on to
    // the person's Home, another surface. A Back sent before the page has arrived there can be lost.
    const hasArrived = `location.pathname !== ${JSON.stringify(here)} && document.readyState === "complete" && (document.querySelector("[data-exo-surface]") !== null || ![null, ${JSON.stringify(ExoApp)}].includes(new URLSearchParams(location.search).get("app")))`;
    await step("another page", async () => {
      await browser.open(`${origin}/`);
      await browser.wait(hasArrived);
    });
    await step("Back", () => browser.back());
    await has("Back");
    await step("Forward", () => browser.forward());
    await step("the page Forward goes to", () => browser.wait(hasArrived));
    await step("Back", () => browser.back());
    await has("Forward and Back");

    await browser.evaluate("window.sameDocument = true");
    await step("a link of Pi Roam's to another screen", async () => {
      const link = `[...document.querySelectorAll('a[href^="/"]')].find((one) => one.checkVisibility() && new URL(one.href).pathname !== location.pathname)`;
      await browser.wait(link);
      await browser.evaluate(`${link}.click()`);
      await browser.wait(`location.pathname !== ${JSON.stringify(here)} && person.button("Work it out") === undefined`);
    });
    await browser.evaluate("history.back()");
    await has("leaving and returning inside Pi Roam");
    assert.equal(await browser.evaluate("window.sameDocument"), true, "without loading the page anew");

    for (const state of ["frozen", "active"]) {
      await step(`the tab to be ${state}`, () => browser.call("Page.setWebLifecycleState", { state }));
      await sleep(2_000);
    }
    await has("a sleep");
    await estimate.reconnect();
    await has("a broken connection");
    assert.deepEqual(estimate.page.server.errors, []);
  } finally {
    await estimate.close();
  }
});
