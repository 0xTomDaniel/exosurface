// Runs every browser test in turn (they share ports). CHROMIUM_BIN is a Chromium-based browser.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (!process.env.CHROMIUM_BIN) throw new Error("Set CHROMIUM_BIN to a Chromium-based browser.");
const here = fileURLToPath(new URL(".", import.meta.url));
let failed = 0;
for (const file of readdirSync(here).filter((name) => /^drive-\d+\.mjs$/.test(name)).sort()) {
	const run = spawnSync(process.execPath, [file], { cwd: here, encoding: "utf8" });
	const passed = (run.stdout.match(/^ok /gm) ?? []).length;
	console.log(`${run.status === 0 ? "ok  " : "FAIL"} ${file}  ${passed} checks`);
	if (run.status !== 0) {
		failed++;
		console.log(run.stdout.replace(/^ok .*\n/gm, ""), run.stderr);
	}
}
process.exit(failed ? 1 : 0);
