// Preloaded (node --import) before Pi Roam's browser driver, which reads CHROMIUM_BIN as it loads: Playwright's headless
// shell, where demo/surfaces of the BB plugin finds it too, unless the caller names another Chromium.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const browsers = process.env["PLAYWRIGHT_BROWSERS_PATH"] ?? join(homedir(), ".cache", "ms-playwright");
if (!process.env["CHROMIUM_BIN"] && existsSync(browsers)) {
  const shell = readdirSync(browsers)
    .filter((name) => name.startsWith("chromium_headless_shell"))
    .sort()
    .reverse()
    .flatMap((name) => readdirSync(join(browsers, name)).map((sub) => join(browsers, name, sub, "chrome-headless-shell")))
    .find((path) => existsSync(path));
  if (shell !== undefined) process.env["CHROMIUM_BIN"] = shell;
}
// The Chrome a CI runner has, unless a folder of browsers was named.
const chrome = "/usr/bin/google-chrome";
if (!process.env["CHROMIUM_BIN"] && process.env["PLAYWRIGHT_BROWSERS_PATH"] === undefined && existsSync(chrome)) process.env["CHROMIUM_BIN"] = chrome;
// It ends with the process that starts it, also when that is killed. A process started from here has both names already.
const watched = join(import.meta.dirname, "watched-chromium");
const chromium = process.env["CHROMIUM_BIN"];
if (process.platform === "linux" && chromium && chromium !== watched) {
  process.env["WATCHED_CHROMIUM"] = chromium;
  process.env["CHROMIUM_BIN"] = watched;
}

/** For a demo that is nothing without a browser: one line and exit 1 when there is none. */
export function requireChromium(): void {
  if (process.env["CHROMIUM_BIN"]) return;
  console.error(`this demo needs a headless Chromium shell: none in ${browsers}, and CHROMIUM_BIN is not set`);
  process.exit(1);
}
