// What the tests of writing in real browsers share: writing-lines, writing-together, writing-paste and writing-kept.
import assert from "node:assert/strict";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

export const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
export const line = (ref: string, words: string) => insert(ref, plain, { "": words });
export type Surface = Awaited<ReturnType<typeof openSurface>>;
export const drawn = async (one: Pick<Surface, "lines">) => (await one.lines()).map(({ words }) => words);
/** The lines a person sees: not the one that only holds their cursor. */
export const seen = ({ browser }: Pick<Surface, "browser">) => browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".sheet .b")].filter((line) => line.checkVisibility({ checkOpacity: true })).map((line) => line.querySelector(".txt").textContent)`);
export const saved = async (surface: Surface) => (await surface.exo.read()).blocks.map(({ words }) => words[""]);
/** `story`: what else a failure says. */
export const until = async (what: string, holds: () => Promise<boolean>, story?: () => Promise<string>) => {
  const end = Date.now() + 15_000;
  while (!(await holds())) {
    if (Date.now() >= end) assert.fail(story ? `${what}: ${await story()}` : what);
    await new Promise((done) => setTimeout(done, 20));
  }
};
/** Keeps back all that the page sends, until `release`; `release(but)` goes on keeping what has these words in it, until the next. */
export const hold = async ({ browser }: Pick<Surface, "browser">) => {
  await browser.evaluate(`(() => {
    const { send } = WebSocket.prototype, kept = [];
    let but = "";
    WebSocket.prototype.send = function (data) {
      if ((typeof data === "string" ? data : new TextDecoder().decode(data)).includes(but)) kept.push([this, data]);
      else send.call(this, data);
    };
    window.release = (next) => {
      if (next === undefined) WebSocket.prototype.send = send;
      else but = next;
      for (const [socket, data] of kept.splice(0)) socket.send(data);
    };
  })()`);
  return { release: (but?: string) => browser.evaluate(`window.release(${but === undefined ? "" : JSON.stringify(but)})`) };
};
/** What this device offers the person of their words, each as it was typed or pasted. */
export const offeredBy = ({ browser }: Pick<Surface, "browser">) =>
  browser.evaluate<readonly string[]>(`Object.entries(localStorage).filter(([key]) => key.includes("exosurface.surfaces.letters:")).flatMap(([, kept]) => JSON.parse(kept).value.offered.map(({ words }) => words))`);
/** Notes from now on what becomes of the page's connection and its surface, and each error or refusal the server tells, for a failure to say. */
export const watched = async ({ browser }: Pick<Surface, "browser">) => {
  await browser.evaluate(`(() => {
    const start = performance.now(), told = [], links = new Set(), { send } = WebSocket.prototype;
    const tell = (what) => { told.push(Math.round(performance.now() - start) + " ms " + what); };
    WebSocket.prototype.send = function (data) {
      if (!links.has(this)) {
        links.add(this);
        this.addEventListener("close", ({ code }) => { tell("connection closed, " + code); });
        this.addEventListener("message", ({ data }) => { for (const [said] of (typeof data === "string" ? data : new TextDecoder().decode(data)).matchAll(/"code":"\\w+".{0,120}/g)) tell("server: " + said); });
      }
      return send.call(this, data);
    };
    const sheet = () => document.querySelector(".sheet");
    let last = sheet();
    new MutationObserver(() => { if (sheet() !== last) tell((last = sheet()) ? "the surface came" : "the surface went"); }).observe(document.body, { childList: true, subtree: true });
    window.story = () => JSON.stringify({
      told, links: [...links].map(({ readyState }) => ["connecting", "open", "closing", "closed"][readyState]), status: document.querySelector(".foot")?.innerText,
      kept: Object.entries(localStorage).filter(([key]) => /surfaces\\.(letters|waiting-acts):/.test(key)).map(([key, kept]) => key.slice(-60) + " = " + (kept.length > 1500 ? kept.slice(0, 700) + " ... " + kept.slice(-700) : kept)),
    }, null, 1);
  })()`);
  return () => browser.evaluate<string>("window.story()");
};
export const same = (one: readonly unknown[], other: readonly unknown[]) => JSON.stringify(one) === JSON.stringify(other);
