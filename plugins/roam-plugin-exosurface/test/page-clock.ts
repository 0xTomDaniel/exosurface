// The clock of an open page, moved on by a test: what the page would do in the next seconds it does now, each thing at its own
// time and in its order, so that a test of what a page does after a pause does not sit the pause out.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

/** Before the page's first script. `Date.now` and `setTimeout` are the page's own, but for the time passed over. */
const clock = (isStill: boolean) => `{
  const began = Date.now(), now = ${isStill ? "() => began" : "Date.now.bind(Date)"}, set = setTimeout.bind(window), clear = clearTimeout.bind(window);
  const due = new Map();
  let ahead = 0;
  Date.now = () => now() + ahead;
  window.setTimeout = (does, ms = 0, ...given) => {
    const id = set(() => { due.delete(id); does(...given); }, ms);
    due.set(id, { at: Date.now() + (Number(ms) || 0), fire: () => { clear(id); due.delete(id); does(...given); } });
    return id;
  };
  window.clearTimeout = (id) => { due.delete(id); clear(id); };
  window.pass = async (ms) => {
    const end = ahead + ms;
    for (;;) {
      const [next] = [...due.values()].sort((one, other) => one.at - other.at);
      if (next === undefined || next.at > now() + end) break;
      ahead = Math.max(ahead, next.at - now());
      next.fire();
      // What it set going in the page comes before the next.
      await new Promise((done) => { set(done); });
    }
    ahead = end;
  };
}`;

/** Loads the page anew with such a clock. `pass` moves it on by `ms`, with all that falls due meanwhile. `isStill`: only that moves it, however long the test takes. */
export async function pageClock(browser: Browser, isStill = false) {
  await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: clock(isStill) });
  await browser.reload();
  return { pass: (ms: number) => browser.evaluate(`window.pass(${String(ms)})`) };
}
