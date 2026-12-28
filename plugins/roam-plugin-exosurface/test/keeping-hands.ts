// A person's hands and eyes on what is kept on a surface, in a real browser, for the tests and the demo.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Browser, TestServer } from "@earendil-works/pi-roam/v1/testing";
import type { openSurface } from "../demo/surface-page.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { handleOn } from "./moving-hands.ts";
import { exoOf } from "./support.ts";

export const KEEP = "Keep (Exo can change its value, not its words)";
export const KEEP_ALL = "Keep (Exo can change values and fill empty lines)";
export const COPY = "Make a blank copy";
export const LOCK = "Lock its value too";
export const STOP = "Stop keeping";
/** The words of every line a person sees, those inside cards too. */
const LINES = `[...document.querySelectorAll(".sheet .txt")].filter((one) => one.checkVisibility()).map((one) => one.textContent)`;
const button = (name: string) => `[...document.querySelectorAll(".exo-bar button, .foot button")].find((one) => one.textContent === ${JSON.stringify(name)})`;

/** The button of a narrow bar that holds the others. */
export const DOTS = `document.querySelector('.exo-bar button[aria-label^="More"]')`;
/** Presses it if it is there and open so, as a finger does: the cursor stays in its line. */
const pressDots = (open: "true" | "false") => `((dots) => { if (dots?.ariaExpanded === "${open}") for (const press of [new PointerEvent("pointerdown", { bubbles: true }), new PointerEvent("pointerup", { bubbles: true }), new MouseEvent("click", { bubbles: true, detail: 1 })]) dots.dispatchEvent(press); })(${DOTS})`;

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
  /** Presses a button of the bar, or at the foot; on a narrow page it may wait under the three dots. */
  bar: async (name: string) => {
    await browser.wait(`${button(name)} || ${DOTS}`);
    await browser.evaluate(`void (${button(name)} || ${pressDots("false")})`);
    await browser.wait(button(name));
    await browser.evaluate(`${button(name)}.click()`);
  },
  /** Waits until the bar has the button or not, under the three dots too. */
  barHas: async (name: string, is: boolean) => {
    await browser.evaluate(pressDots("false"));
    await browser.wait(`Boolean(${button(name)}) === ${String(is)}`);
    await browser.evaluate(pressDots("true"));
  },
});
