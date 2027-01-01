// A person's sign-in runs out while they type and while a Delete of theirs is on its way, in real browsers on a surface in Pi Roam:
// signed in again, each letter they typed is on the page, saved or offered with Copy, once.
import assert from "node:assert/strict";
import { it } from "node:test";
import { WIDE } from "../demo/surface-page.ts";
import { endSignIns, keepSignIn, signInOf } from "./browsers.ts";
import { dragWordsOn } from "./drag-words-hands.ts";
import { decided, isOnce } from "./letters-once.ts";
import { oneServer, skip } from "./one-server.ts";
import { hold, line, type Surface } from "./writing-live.ts";

const openSurface = await oneServer();
const LINES = [line("a", "Pack the bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys")];

/** Pi Roam's page asks whether it is still signed in once its link is gone: that waits for `window.mayAsk()`. */
const ASKS = `(() => {
  const { fetch } = window, may = new Promise((go) => { window.mayAsk = go; });
  window.asks = false;
  window.fetch = async (...sent) => {
    if (String(sent[0]).endsWith("/signed-in")) { window.asks = true; await may; }
    return fetch(...sent);
  };
})()`;
/** Her sign-in ends; she types `more` before her page knows, and then it shows that she is signed out. */
const runsOut = async ({ page, browser, typeEach }: Surface, more: string) => {
  await browser.evaluate(ASKS);
  await endSignIns(page.server, page.as);
  await browser.wait("window.asks");
  await typeEach(more);
  await browser.evaluate("window.mayAsk()");
  await browser.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
};
const AGAIN = {
  "in the same tab": async ({ page, browser }: Surface) => {
    const address = await browser.evaluate<string>("location.href");
    await browser.open(new URL("/_pi-roam/signed-in", address).href);
    await keepSignIn(browser, await signInOf(page.server, page.as));
    await browser.open(address);
  },
  "in another tab, and this one loaded again": async ({ page, browser }: Surface) => {
    await keepSignIn(browser, await signInOf(page.server, page.as));
    await browser.reload();
  },
} as const;

for (const [where, again] of Object.entries(AGAIN)) {
  void it(`rule: the sign-in runs out while a person types in a line and in a new one, and they sign in again ${where}: every letter is in its line, once`, { skip }, async (t) => {
    const ann = await openSurface(LINES, WIDE);
    t.after(() => ann.close());
    await ann.putCaret("c");
    await hold(ann);
    await ann.typeEach(" twice");
    await ann.putCaret("b");
    await ann.press("Enter");
    await ann.typeEach("Buy ");
    await runsOut(ann, "bread");
    await again(ann);
    assert.deepEqual(await decided(ann), { lines: ["Pack the bags", "Book the train", "Buy bread", "Lock the door twice", "Leave the keys"], offered: [] });
  });
  for (const isRefused of [false, true]) void it(`rule: the sign-in runs out while a Delete from a line not saved yet is on its way, which is then ${isRefused ? "refused" : "taken"}, and they sign in again ${where}: every letter that was not deleted is there, once`, { skip }, async (t) => {
    const ann = await openSurface(LINES, WIDE);
    t.after(() => ann.close());
    await ann.putCaret("b");
    await hold(ann);
    await ann.press("Enter");
    await ann.typeEach("Buy bread");
    const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
    await dragWordsOn(ann.browser).selects([[made, 4], ["d", 5]]);
    await ann.press("Delete");
    if (isRefused) {
      const bob = await ann.another("Bob");
      await bob.putCaret("d", 3);
      await bob.typeEach("s");
      await ann.saved((now) => { assert.equal(now.get("d")?.words[""], "Leasve the keys"); });
    }
    await runsOut(ann, "ZZ");
    await again(ann);
    const now = await decided(ann);
    isOnce(isRefused ? ["Buy", "bread", "ZZ"] : ["Buy", "ZZ"], now);
    if (isRefused) assert.ok(now.lines.includes("Buy bread"), JSON.stringify(now));
    else assert.deepEqual(now, { lines: ["Pack the bags", "Book the train", "Buy ZZ the keys"], offered: [] });
  });
}
