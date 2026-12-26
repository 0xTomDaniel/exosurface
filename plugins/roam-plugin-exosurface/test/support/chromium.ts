// Preloaded (`--import`) before Pi Roam's testing code, which reads CHROMIUM_BIN as it loads. When that is not set: the
// newest headless Chromium shell of the folder PLAYWRIGHT_BROWSERS_PATH names, as demo/surfaces finds its own; without
// that, of Playwright's folder on this machine, else the Chrome a CI runner has. Never a skip: none ends the run.
import { existsSync, globSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

if (process.env["CHROMIUM_BIN"] === undefined) {
  const given = process.env["PLAYWRIGHT_BROWSERS_PATH"];
  const folder = given ?? join(homedir(), ".cache", "ms-playwright");
  const shells = globSync(join(folder, "chromium_headless_shell-*", "*", "chrome-headless-shell")).sort().reverse();
  const found = [...shells, ...(given === undefined ? ["/usr/bin/google-chrome"] : [])].find((path) => existsSync(path));
  if (found === undefined) {
    console.error(`Exo's browser runs need a headless Chromium shell: none in ${folder}, and CHROMIUM_BIN is not set`);
    process.exit(1);
  }
  process.env["CHROMIUM_BIN"] = found;
}
