// The folder the tests and the demos hand to Pi Roam to load the plugin from: the one place that names it.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const PLUGIN_FOLDER = fileURLToPath(new URL("../../", import.meta.url));

// Pi Roam builds the plugin but not the bundle it imports: a missing or an old one ends here, with the command that makes it.
execFileSync(process.execPath, [fileURLToPath(new URL("../../roam-page-code/build.ts", import.meta.url)), "--check"], { stdio: "inherit" });
