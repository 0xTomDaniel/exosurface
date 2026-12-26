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
