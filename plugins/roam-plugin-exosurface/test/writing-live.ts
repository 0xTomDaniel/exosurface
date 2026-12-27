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
export const until = async (what: string, holds: () => Promise<boolean>) => {
  const end = Date.now() + 15_000;
  while (!(await holds())) {
    assert.ok(Date.now() < end, what);
    await new Promise((done) => setTimeout(done, 20));
  }
};
/** Keeps back all that the page sends, until `release`. */
export const hold = async ({ browser }: Pick<Surface, "browser">) => {
  await browser.evaluate(`(() => { const { send } = WebSocket.prototype; const kept = []; WebSocket.prototype.send = function (data) { kept.push([this, data]); }; window.release = () => { WebSocket.prototype.send = send; for (const [socket, data] of kept) send.call(socket, data); }; })()`);
  return { release: () => browser.evaluate("window.release()") };
};
export const same = (one: readonly unknown[], other: readonly unknown[]) => JSON.stringify(one) === JSON.stringify(other);
