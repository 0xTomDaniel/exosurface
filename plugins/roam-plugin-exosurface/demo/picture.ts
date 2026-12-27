import { join } from "node:path";
import type { RoamWindow } from "../test/support/roam-window.ts";

/** A picture of the window, where QC keeps a demo's proof. */
export async function picture(window: RoamWindow, name: string): Promise<void> {
  const proof = process.env["QC_SCREENSHOTS"];
  if (proof === undefined || proof === "") return;
  const path = join(proof, `${name}.png`);
  await window.browser.screenshot(path);
  console.log(`    picture: ${path}`);
}
