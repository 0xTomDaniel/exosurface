// One Pi Roam server for all the browser tests of a file: each test has a surface, people and browsers of its own on it.
import { after } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { openSurface } from "../demo/surface-page.ts";
import type { Insert } from "./every-kind.ts";
import { startServer } from "./start-server.ts";

/** Why the browser tests are skipped, or `false`. */
export const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/**
 * `openSurface` on a server that this starts, and that ends with the file. Awaited before the file's tests: the start, and
 * the first page, which makes the server build its code, are then in no test's time. `folder`: other plugins than this package's own.
 */
export async function oneServer(folder?: string) {
  if (skip !== false) return openSurface;
  const server = await startServer(folder === undefined ? {} : { folder });
  after(() => server.close(context));
  const open = (blocks: readonly Insert[], viewport?: Viewport) => openSurface(blocks, viewport, server);
  await (await open([])).close();
  return open;
}
