import { join } from "node:path";
import type { Browser, Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { RoamWindow } from "../test/support/roam-window.ts";

/** A picture of the window, where QC keeps a demo's proof. */
export async function picture(window: RoamWindow, name: string): Promise<void> {
  const proof = process.env["QC_SCREENSHOTS"];
  if (proof === undefined || proof === "") return;
  const path = join(proof, `${name}.png`);
  await window.browser.screenshot(path);
  console.log(`    picture: ${path}`);
}

/** The whole of what `element` shows in a window of this width, in one picture at `path`; the window is as `viewport` says after it. */
export async function wholePicture(browser: Browser, element: string, path: string, viewport: Viewport): Promise<void> {
  await browser.size(viewport);
  const height = await browser.evaluate<number>(`Math.ceil(${element}.scrollHeight)`);
  await browser.size({ ...viewport, height: Math.min(6000, height + 160) });
  await browser.evaluate("new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)))");
  await browser.screenshot(path);
  await browser.size(viewport);
}
