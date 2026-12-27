// A person's hands and eyes on what is kept on a surface, in a real browser, for the tests and the demo.
import assert from "node:assert/strict";
import { after } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, type TestServer, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { openSurface } from "../demo/surface-page.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { exoOf, startServer } from "./support.ts";

export const KEEP = "Keep (Exo can change its value, not its words)";
export const KEEP_ALL = "Keep (Exo can change values and fill empty lines)";
export const COPY = "Make a blank copy";
export const LOCK = "Lock its value too";
export const STOP = "Stop keeping";
/** The words of every line a person sees, those inside cards too. */
const LINES = `[...document.querySelectorAll(".sheet .txt")].filter((one) => one.checkVisibility()).map((one) => one.textContent)`;
const button = (name: string) => `[...document.querySelectorAll(".exo-bar button, .foot button")].find((one) => one.textContent === ${JSON.stringify(name)})`;

/** One server for all tests of a file: what it gives opens a surface there, with people and browsers of its own. Awaited as the file loads, so no test pays for the start. */
export async function onOneServer(skip: unknown): Promise<(blocks: readonly Insert[], viewport?: Viewport) => ReturnType<typeof openSurface>> {
  let server: TestServer | undefined;
  if (skip === false) {
    server = await startServer();
    after(async () => { await server?.close(context); });
    // The first page of a server takes longest.
    await (await openSurface([insert("first", plain, { "": "First" })], DESKTOP, undefined, server)).close();
  }
  return (blocks, viewport) => openSurface(blocks, viewport, undefined, server);
}

/** Exo's edits in a round of their own, later than the one its other acts are in: the page marks what the latest did. */
export async function inNextRound({ page: { server }, session }: Pick<Awaited<ReturnType<typeof openSurface>>, "page" | "session">, ...edits: Parameters<Awaited<ReturnType<typeof documentOf>>["operate"]>[0]["edits"]) {
  const { operate, live } = await documentOf(server, session);
  const told = await operate({ id: "exo-next-round", seen: live.value.revision, round: 8, cause: "asked again", edits }, context);
  assert.ok(told.ok, told.ok ? "" : told.say);
}
const documentOf = async (server: Pick<TestServer, "client">, session: Parameters<typeof exoOf>[0]) => (await server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);

/** Waits until the page says so; else tells what it says. */
const becomes = async (browser: Browser, what: string, wanted: readonly string[]) => {
  for (const end = Date.now() + 10_000; ; await new Promise((done) => setTimeout(done, 20))) {
    const now = await browser.evaluate<readonly string[]>(what);
    if (JSON.stringify(now) === JSON.stringify(wanted)) return;
    if (Date.now() > end) assert.deepEqual(now, wanted);
  }
};

export const keepingOn = (browser: Browser) => ({
  /** Waits until the block says this of its Keep; "": nothing. */
  says: (ref: string, said: string) => browser.wait(`((pin) => (pin?.checkVisibility() ? pin.textContent : "") === ${JSON.stringify(said)})(document.querySelector('[data-id="${ref}"] .pin'))`),
  /** Waits until the block has the mark of Exo's latest round. */
  marked: (ref: string) => browser.wait(`document.querySelector('.sheet [data-id="${ref}"].add .exo-did')?.checkVisibility() === true`),
  /** Waits until these blocks are the chosen ones. */
  chosen: (refs: readonly string[]) => becomes(browser, `[...document.querySelectorAll(".sheet .chosen")].map((one) => one.dataset.id)`, refs),
  /** Waits until these blocks show as kept together, in reading order. */
  together: (refs: readonly string[]) => becomes(browser, `[...document.querySelectorAll(".sheet .together")].map((one) => one.dataset.id)`, refs),
  /** Presses the handle of a block with Shift down, or taps it. */
  hold: async (ref: string, how: "shift" | "tap") => {
    const { x, y } = await handleOn(browser).middle(handleOn(browser).handle(ref));
    if (how === "tap") {
      await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, modifiers: 8 });
  },
  /** Presses an arrow with Shift down, where the focus is. */
  shiftArrow: async (key: "ArrowUp" | "ArrowDown") => {
    for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: key === "ArrowUp" ? 38 : 40, modifiers: 8 });
  },
  shows: (lines: readonly string[]) => becomes(browser, LINES, lines),
  /** Presses a button of the bar, or at the foot. */
  bar: async (name: string) => {
    await browser.wait(button(name));
    await browser.evaluate(`${button(name)}.click()`);
  },
  barHas: (name: string, is: boolean) => browser.wait(`Boolean(${button(name)}) === ${String(is)}`),
});
