// A surface's own chat, in Pi Roam's own view of it, in a real headless Chromium signed in as the owner: what the demos of the chats from
// BB scroll through (earlier-chat.ts, big-chats.ts).
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, plugin, type SessionId, until, Workspace } from "@earendil-works/pi-roam/v1";
import { Browser, targetPath, type Viewport, within } from "@earendil-works/pi-roam/v1/testing";
import { MyHome } from "../home/contract.ts";
import type { Connection } from "../import-bb/import.ts";
import { closing, limited } from "./limits.ts";

const CHAT = plugin("pi.transcript").view("session");
/** What Pi Roam scrolls the chat in. */
const LIST = `[...document.querySelectorAll("*")].find((one) => /plain_list_scroller/.test(String(one.className)))`;

export const took = async <T>(work: () => Promise<T>): Promise<[T, string]> => {
  const from = performance.now();
  return [await work(), `${String(Math.round(performance.now() - from))} ms`];
};

/** Opens `session`'s chat at its newest turn. `opened`: how long that took, from its address to a message on the screen. */
export async function chatPage(machine: { readonly link: () => Promise<string | undefined> }, host: Connection, session: SessionId, viewport: Viewport, pictures: string) {
  const link = await machine.link();
  if (link === undefined) throw new Error("Pi Roam gave no link to sign in with");
  const browser = await Browser.start();
  const close = closing("Pi Roam's page", () => browser.close());
  const wait = (what: string, script: string) => limited(what, () => browser.wait(script), { browser }, 60_000);
  await browser.size(viewport);
  await browser.open(link);
  await wait("the owner to be signed in", `!location.pathname.includes("sign-in")`);
  const { info } = await host.get(Workspace, { workspace: PI_WORKSPACE }, context);
  const pi = await until(info, (known) => known.present, within("Pi's own workspace", context));
  const place = await until((await host.get(MyHome, {}, context)).place, (known) => known !== null, within("the person's place", context));
  if (!pi.present || place === null) throw new Error("the person has no place");
  const [, opened] = await took(async () => {
    await browser.open(new URL(link).origin + targetPath([pi.workspace, place, session], { kind: "workspace", workspace: session }, { kind: "view", view: CHAT }));
    await wait("the chat", `document.querySelector("[data-transcript-user]")`);
  });
  const { x, y } = await browser.evaluate<{ x: number; y: number }>(`(() => { const box = ${LIST}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const wheel = async (deltaY: number) => { await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY }); await pause(40); };
  const topOf = (words: string) => browser.evaluate<number | null>(`[...document.querySelectorAll("[data-transcript-user]")].find((one) => one.innerText.includes(${JSON.stringify(words)}))?.getBoundingClientRect().top ?? null`);
  /** What the page holds once what it let go of is collected: rows drawn, how many of those are our notes, everything in its document, and its scripts' memory. */
  const weight = async () => {
    await browser.call("HeapProfiler.collectGarbage", {});
    // Not performance.memory: that is rounded, and stays what it was for minutes.
    const { usedSize: heap } = await browser.call("Runtime.getHeapUsage", {}) as { usedSize: number };
    const drawn = await browser.evaluate<{ rows: number; notes: number; nodes: number }>(`({ rows: document.querySelectorAll("[data-row-key]").length, notes: document.querySelectorAll('[data-transcript-entry$="brought-note"]').length, nodes: document.querySelectorAll("*").length })`);
    return { ...drawn, heap };
  };
  return {
    browser, close, opened, pause, x, y, wheel, topOf,
    shot: async (what: string) => { const path = join(pictures, `${what}.png`); await browser.screenshot(path); console.log(`  picture: ${path}`); },
    weight,
    /** Scrolls up to the turn that says `words`, and past it to the very start. False when it is not there after `ms`, or when `each` says no: it is asked at every `step` rows more, with how far up that is and after how long. */
    upTo: async (words: string, ms = 100_000, step = Infinity, each: (first: string, after: number) => Promise<boolean> = () => Promise.resolve(true)): Promise<boolean> => {
      let [spent, told] = [0, 0];
      while ((await topOf(words)) === null) {
        const from = performance.now();
        for (let n = 0; n < 10; n += 1) await wheel(-6_000);
        const { drawn, first } = await browser.evaluate<{ drawn: number; first: string }>(`({ drawn: document.querySelectorAll("[data-row-key]").length, first: document.querySelector("[data-transcript-user] time")?.dateTime ?? "" })`);
        spent += performance.now() - from;
        if (spent > ms) return false;
        if (drawn < told + step) continue;
        told = drawn;
        if (!(await each(first, spent))) return false;
      }
      for (let n = 0; n < 5; n += 1) await wheel(-6_000);
      return true;
    },
    /** Back to the newest turn, by Pi Roam's own button, and at rest there. */
    toEnd: async () => {
      await browser.evaluate(`document.querySelector('[aria-label="Scroll to the end"]')?.click()`);
      await pause(5_000);
    },
    seen: () => browser.evaluate<{ first: string; wide: boolean; text: string }>(`({ first: document.querySelector("[data-transcript-user] time")?.dateTime ?? "", wide: document.documentElement.scrollWidth > innerWidth, text: ${LIST}.innerText })`),
  };
}
